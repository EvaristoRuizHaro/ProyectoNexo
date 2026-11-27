"""Servidor de la interfaz web NEXO (solo biblioteca estándar).

Uso:
    python servidor.py            # http://localhost:8000
    python servidor.py --puerto 9000

Rutas:
    GET  /api/estado          modelos, preguntas de ejemplo y si hay clave
    POST /api/chat            valida y envía la conversación; responde en streaming (SSE)
    GET  /api/uso?simulado=1  últimas filas y totales de uso.csv (o uso_simulado.csv)
    GET  /*                   la interfaz compilada (web/dist)
"""

from __future__ import annotations

import argparse
import csv
import json
import mimetypes
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
from dotenv import load_dotenv

from dominio.modelos import (
    COSTE_POR_1K_SALIDA,
    MAX_INTENTOS,
    MODELO_BARATO,
    MODELO_POR_DEFECTO,
    ModeloLLM,
    ModeloReglas,
    PeticionInvalida,
    calcular_coste,
    validar,
)
from dominio.preguntas import PREGUNTAS, SISTEMA, SISTEMA_CONVERSACION
from dominio.transportes import TransporteCaos, TransporteSimulado

RAIZ = Path(__file__).parent
DIST = RAIZ / "web" / "dist"
RUTA_USO = RAIZ / "uso.csv"
RUTA_USO_SIMULADO = RAIZ / "uso_simulado.csv"  # la simulación no ensucia uso.csv
MODELO_REGLAS = "reglas"  # ModeloReglas: sin API, sin tokens, sin coste
MODELOS = [MODELO_POR_DEFECTO, MODELO_BARATO, MODELO_REGLAS]
ESFUERZOS = ["low", "medium", "high"]


def hay_clave() -> bool:
    load_dotenv(RAIZ / ".env")
    clave = os.getenv("LLM_API_KEY")
    return bool(clave) and clave != "pon-tu-clave-aqui"


def resumen_uso(ruta: Path, ultimas: int = 8) -> dict:
    """Últimas filas del CSV y totales, con la comprobación de la fórmula del coste."""
    filas = []
    if ruta.exists():
        with ruta.open(newline="", encoding="utf-8") as f:
            filas = list(csv.DictReader(f))
    tokens = sum(int(f["output_tokens"]) for f in filas)
    coste = sum(float(f["cost"]) for f in filas)
    return {
        "archivo": ruta.name,
        "filas": filas[-ultimas:][::-1],
        "llamadas": len(filas),
        "tokens": tokens,
        "coste": coste,
        "coste_formula": calcular_coste(tokens),
        "coste_por_1k": COSTE_POR_1K_SALIDA,
    }


class Manejador(BaseHTTPRequestHandler):
    server_version = "NEXO/2.0"

    # -- utilidades ---------------------------------------------------------

    def _json(self, datos, codigo=200):
        cuerpo = json.dumps(datos, ensure_ascii=False).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def _leer_json(self) -> dict:
        largo = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(largo) or b"{}")

    def log_message(self, formato, *args):  # menos ruido en consola
        if not self.path.startswith("/assets"):
            super().log_message(formato, *args)

    # -- GET ----------------------------------------------------------------

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/estado":
            return self._json({
                "modelos": MODELOS,
                "esfuerzos": ESFUERZOS,
                "preguntas": PREGUNTAS,
                "clave": hay_clave(),
                "max_intentos": MAX_INTENTOS,
            })
        if url.path == "/api/uso":
            simulado = parse_qs(url.query).get("simulado", ["0"])[0] == "1"
            return self._json(resumen_uso(RUTA_USO_SIMULADO if simulado else RUTA_USO))
        return self._estatico(url.path)

    def _estatico(self, ruta_url: str):
        ruta = ruta_url.lstrip("/") or "index.html"
        archivo = (DIST / ruta).resolve()
        if not str(archivo).startswith(str(DIST.resolve())) or not archivo.is_file():
            archivo = DIST / "index.html"
        if not archivo.is_file():
            return self._json({"error": "Falta compilar la interfaz: cd web && npm run build"}, 404)
        datos = archivo.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(archivo.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(datos)))
        self.end_headers()
        self.wfile.write(datos)

    # -- POST ---------------------------------------------------------------

    def do_POST(self):
        if self.path == "/api/chat":
            return self._chat()
        self._json({"error": "ruta no encontrada"}, 404)

    def _chat(self):
        datos = self._leer_json()
        mensajes = [
            {"role": m.get("role"), "content": m.get("content")}
            for m in datos.get("mensajes", []) if isinstance(m, dict)
        ]
        max_tokens = datos.get("max_tokens", 1024)
        temperature = datos.get("temperature", 0.7)
        modelo = datos.get("modelo") if datos.get("modelo") in MODELOS else MODELO_POR_DEFECTO
        effort = datos.get("effort") if datos.get("effort") in ESFUERZOS else "low"
        caos = max(0, min(MAX_INTENTOS, int(datos.get("caos", 0))))
        simulado = bool(datos.get("simulado")) or not hay_clave()
        sistema = SISTEMA_CONVERSACION if datos.get("conversacion") else SISTEMA

        # La misma validación que la consola: si falla, no sale nada hacia la API.
        try:
            validar(mensajes, max_tokens, temperature)
        except PeticionInvalida as e:
            return self._json({"bloqueada": True, "error": str(e)}, 400)

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        t0 = time.perf_counter()
        reintentos = 0

        def enviar(tipo: str, extra: dict | None = None):
            evento = {"tipo": tipo, "t": round((time.perf_counter() - t0) * 1000, 1), **(extra or {})}
            self.wfile.write(f"data: {json.dumps(evento, ensure_ascii=False)}\n\n".encode())
            self.wfile.flush()

        def observador(tipo, info):
            nonlocal reintentos
            if tipo == "reintento":
                reintentos += 1
            enviar(tipo, info)

        if modelo == MODELO_REGLAS:
            return self._reglas(mensajes, max_tokens, temperature, enviar, t0)

        enviar("inicio", {"modelo": modelo, "simulado": simulado, "caos": caos, "effort": effort})
        base =TransporteSimulado() if simulado else httpx.HTTPTransport()
        transporte = TransporteCaos(base, caos) if caos else base
        try:
            with ModeloLLM(
                modelo=modelo,
                api_key="simulado" if simulado else None,
                ruta_csv=RUTA_USO_SIMULADO if simulado else RUTA_USO,
                system=sistema,
                effort=effort,
                mostrar=False,
                transport=transporte,
                observador=observador,
            ) as llm:
                llm.preguntar(mensajes, max_tokens=max_tokens, temperature=temperature)
                uso = llm.ultimo_uso
            enviar("fin", {"uso": uso, "total": (time.perf_counter() - t0) * 1000})
        except (BrokenPipeError, ConnectionResetError):
            return  # el navegador cerró la conexión
        except httpx.HTTPStatusError as e:
            intentos = reintentos + 1
            self._error(enviar, f"Sin respuesta tras {intentos} "
                                f"{'intento' if intentos == 1 else 'intentos'}: "
                                f"HTTP {e.response.status_code}. {e.response.text[:200]}")
        except Exception as e:  # noqa: BLE001 - se muestra en la interfaz
            self._error(enviar, f"{type(e).__name__}: {e}")

    @staticmethod
    def _reglas(mensajes, max_tokens, temperature, enviar, t0):
        """Responde con ModeloReglas: al instante, sin red, sin tokens y sin escribir en el CSV.

        Se envía en trozos con el mismo formato que el LLM para que se dibuje igual.
        """
        try:
            enviar("inicio", {"modelo": MODELO_REGLAS, "simulado": False, "caos": 0, "effort": None})
            respuesta = ModeloReglas.preguntar(mensajes, max_tokens=max_tokens, temperature=temperature)
            for i, palabra in enumerate(respuesta.split(" ")):
                enviar("trozo", {"texto": palabra if i == 0 else " " + palabra})
            uso = {"input_tokens": 0, "output_tokens": 0, "stop_reason": "end_turn",
                   "modelo": MODELO_REGLAS, "cost": 0.0}
            enviar("fin", {"uso": uso, "total": (time.perf_counter() - t0) * 1000})
        except (BrokenPipeError, ConnectionResetError):
            pass

    @staticmethod
    def _error(enviar, mensaje: str):
        try:
            enviar("error", {"mensaje": mensaje})
        except (BrokenPipeError, ConnectionResetError):
            pass


def main() -> None:
    parser = argparse.ArgumentParser(description="Servidor de la interfaz NEXO")
    parser.add_argument("--puerto", type=int, default=8000)
    args = parser.parse_args()

    servidor = ThreadingHTTPServer(("127.0.0.1", args.puerto), Manejador)
    modo = "real + simulado" if hay_clave() else "solo simulado (no hay LLM_API_KEY en .env)"
    print(f"NEXO en http://localhost:{args.puerto}  ·  modo: {modo}")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nHasta luego.")


if __name__ == "__main__":
    main()
