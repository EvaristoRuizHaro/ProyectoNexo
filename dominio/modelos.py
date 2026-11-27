"""Modelos de respuesta: un LLM real (API de Claude) y un modelo de reglas fijas.

Ambos exponen la misma interfaz, ``preguntar(mensajes, ...) -> str``, para
poder llamarlos en el mismo bucle y comparar sus respuestas.
"""

from __future__ import annotations

import csv
import json
import os
import sys
import unicodedata
from datetime import datetime
from pathlib import Path

import httpx
from dotenv import load_dotenv
from tenacity import (
    retry,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential,
)

# --------------------------------------------------------------------------
# Configuración
# --------------------------------------------------------------------------

MODELO_POR_DEFECTO = "claude-opus-5-5"
MODELO_BARATO = "claude-haiku-5-5"

URL_API = "https://api.anthropic.com/v1/messages"
VERSION_API = "2023-06-01"

# Reintento con otro modelo si el principal rechaza la petición (stop_reason
# "refusal"). Haiku 5.5 no tiene esta opción en el servidor.
BETA_FALLBACK = "server-side-fallback-2026-07-01"
MODELOS_CON_FALLBACK = {"claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}

# Fórmula de coste de la guía: euros por cada 1000 tokens de salida.
COSTE_POR_1K_SALIDA = 0.008

# 429 = demasiadas peticiones, 5xx = fallo del servidor, 529 = API sobrecargada.
CODIGOS_REINTENTABLES = {429, 500, 502, 503, 504, 529}
MAX_INTENTOS = 5

ROLES_VALIDOS = {"user", "assistant"}
CABECERA_CSV = ["timestamp", "question", "output_tokens", "cost"]


# --------------------------------------------------------------------------
# Validación
# --------------------------------------------------------------------------


class PeticionInvalida(ValueError):
    """La petición no cumple las reglas y no se envía a la API."""


def validar(mensajes, max_tokens, temperature) -> None:
    """Comprueba la petición antes de enviarla. Lanza PeticionInvalida si falla.

    Reglas:
    - Hay al menos un mensaje y todos tienen rol (user/assistant) y texto.
    - El primer mensaje es ``user`` y los roles se alternan.
    - ``max_tokens`` es un entero mayor que 0.
    - ``0 <= temperature <= 2``.

    El mensaje de sistema no va en ``mensajes``: se pasa aparte (``system``).
    """
    if not isinstance(mensajes, list) or not mensajes:
        raise PeticionInvalida("La conversación está vacía: hace falta al menos un mensaje.")

    rol_anterior = None
    for i, m in enumerate(mensajes):
        if not isinstance(m, dict):
            raise PeticionInvalida(f"El mensaje {i} no es un diccionario.")
        rol = m.get("role")
        if rol not in ROLES_VALIDOS:
            raise PeticionInvalida(
                f"Rol no válido en el mensaje {i}: {rol!r}. Usa 'user' o 'assistant' "
                "(el mensaje de sistema va en el parámetro 'system')."
            )
        contenido = m.get("content")
        if not isinstance(contenido, str) or not contenido.strip():
            raise PeticionInvalida(f"El mensaje {i} está vacío.")
        if rol == rol_anterior:
            raise PeticionInvalida(f"Los roles deben alternarse: el mensaje {i} repite {rol!r}.")
        rol_anterior = rol

    if mensajes[0]["role"] != "user":
        raise PeticionInvalida("El primer mensaje de la conversación tiene que ser 'user'.")

    if isinstance(max_tokens, bool) or not isinstance(max_tokens, int) or max_tokens <= 0:
        raise PeticionInvalida(f"max_tokens debe ser un entero mayor que 0 (recibido {max_tokens!r}).")

    if isinstance(temperature, bool) or not isinstance(temperature, (int, float)):
        raise PeticionInvalida(f"temperature debe ser un número (recibido {temperature!r}).")
    if not 0 <= temperature <= 2:
        raise PeticionInvalida(f"temperature debe estar entre 0 y 2 (recibido {temperature}).")


def ultima_pregunta(mensajes) -> str:
    """Texto del último mensaje del usuario (la pregunta actual)."""
    for m in reversed(mensajes):
        if m.get("role") == "user":
            return m.get("content", "")
    return ""


def calcular_coste(output_tokens: int) -> float:
    """Coste en euros según la fórmula de la guía."""
    return output_tokens * COSTE_POR_1K_SALIDA / 1000


# --------------------------------------------------------------------------
# Reintentos
# --------------------------------------------------------------------------


def es_reintentable(exc: BaseException) -> bool:
    """Solo se reintenta lo que puede arreglarse esperando: 429, 5xx y fallos de red.

    400, 401, 403 o 404 son errores del cliente: repetir no sirve.
    """
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in CODIGOS_REINTENTABLES
    return isinstance(exc, httpx.TransportError)


def _avisar_reintento(estado) -> None:
    exc = estado.outcome.exception()
    if isinstance(exc, httpx.HTTPStatusError):
        motivo = f"HTTP {exc.response.status_code}"
    else:
        motivo = type(exc).__name__
    espera = estado.next_action.sleep if estado.next_action else 0
    print(
        f"[aviso] Intento {estado.attempt_number}/{MAX_INTENTOS} fallido ({motivo}). "
        f"Reintentando en {espera:.1f} s...",
        file=sys.stderr,
    )
    modelo = estado.args[0] if estado.args else None
    if getattr(modelo, "observador", None):
        modelo.observador("reintento", {
            "intento": estado.attempt_number, "motivo": motivo, "espera": espera,
        })


# --------------------------------------------------------------------------
# Modelo LLM (API de Claude)
# --------------------------------------------------------------------------


class ModeloLLM:
    """Cliente de la API de Claude con validación, reintentos, streaming y registro."""

    def __init__(
        self,
        modelo: str = MODELO_POR_DEFECTO,
        ruta_csv: str | os.PathLike = "uso.csv",
        api_key: str | None = None,
        system: str | None = None,
        effort: str | None = "low",
        usar_fallback: bool = True,
        mostrar: bool = True,
        transport: httpx.BaseTransport | None = None,
        observador=None,
    ):
        load_dotenv()
        clave = api_key or os.getenv("LLM_API_KEY")
        if not clave or clave == "pon-tu-clave-aqui":
            raise RuntimeError(
                "Falta la clave de la API. Copia .env.example a .env y pon tu clave en LLM_API_KEY."
            )
        self._clave = clave
        self.modelo = modelo
        self.ruta_csv = Path(ruta_csv)
        self.system = system
        self.effort = effort
        self.usar_fallback = usar_fallback and modelo in MODELOS_CON_FALLBACK
        self.mostrar = mostrar
        # Función opcional observador(tipo, datos) para seguir la llamada en
        # directo (la usa la interfaz web): "sse", "trozo" y "reintento".
        self.observador = observador
        self.ultimo_uso: dict = {}
        self._cliente = httpx.Client(
            timeout=httpx.Timeout(120.0, connect=10.0),
            transport=transport,
        )

    # -- API pública -------------------------------------------------------

    def preguntar(self, mensajes, max_tokens: int = 1024, temperature: float = 0.7) -> str:
        """Envía la conversación, imprime la respuesta en streaming y la devuelve completa.

        ``temperature`` se valida (0-2) pero no se envía: los modelos actuales de
        Claude no aceptan ese parámetro y responderían con un error 400.
        """
        validar(mensajes, max_tokens, temperature)

        payload = {
            "model": self.modelo,
            "max_tokens": max_tokens,
            "messages": mensajes,
            "stream": True,
        }
        if self.system:
            payload["system"] = self.system
        if self.effort:
            payload["output_config"] = {"effort": self.effort}

        cabeceras = {
            "x-api-key": self._clave,
            "anthropic-version": VERSION_API,
            "content-type": "application/json",
        }
        if self.usar_fallback:
            cabeceras["anthropic-beta"] = BETA_FALLBACK
            payload["fallbacks"] = "default"

        respuesta = self._enviar(payload, cabeceras)
        try:
            texto, uso = self._leer_stream(respuesta)
        finally:
            respuesta.close()

        if uso["stop_reason"] == "refusal":
            aviso = "[aviso] El modelo ha rechazado responder a esta petición."
            print(aviso)
            texto = texto or aviso
        elif uso["stop_reason"] == "max_tokens":
            print("\n[aviso] Respuesta cortada: se alcanzó max_tokens.", file=sys.stderr)

        uso["cost"] = self._registrar(ultima_pregunta(mensajes), uso["output_tokens"])
        self.ultimo_uso = uso
        return texto

    def cerrar(self) -> None:
        self._cliente.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.cerrar()

    # -- Internos ----------------------------------------------------------

    @retry(
        retry=retry_if_exception(es_reintentable),
        wait=wait_exponential(multiplier=1, min=1, max=30),
        stop=stop_after_attempt(MAX_INTENTOS),
        before_sleep=_avisar_reintento,
        reraise=True,
    )
    def _enviar(self, payload: dict, cabeceras: dict) -> httpx.Response:
        """Abre la conexión en modo streaming y comprueba el código de estado.

        El reintento cubre solo esta parte (antes de imprimir nada). Devuelve la
        respuesta abierta; quien la llama debe cerrarla.
        """
        peticion = self._cliente.build_request("POST", URL_API, json=payload, headers=cabeceras)
        respuesta = self._cliente.send(peticion, stream=True)
        if respuesta.is_error:
            respuesta.read()  # con streaming hay que leer el cuerpo para ver el error
            respuesta.close()
            raise httpx.HTTPStatusError(
                f"Error {respuesta.status_code} de la API: {respuesta.text}",
                request=peticion,
                response=respuesta,
            )
        return respuesta

    def _leer_stream(self, respuesta: httpx.Response) -> tuple[str, dict]:
        """Procesa los eventos SSE: imprime cada trozo de texto en cuanto llega."""
        partes: list[str] = []
        uso = {"input_tokens": 0, "output_tokens": 0, "stop_reason": None, "modelo": self.modelo}

        for linea in respuesta.iter_lines():
            # Solo interesan las líneas "data: {...}"; "event: ..." y vacías se ignoran.
            if not linea.startswith("data:"):
                continue
            evento = json.loads(linea[len("data:"):].strip())
            tipo = evento.get("type")
            if self.observador:
                self.observador("sse", {"type": tipo})

            if tipo == "message_start":
                mensaje = evento.get("message", {})
                uso["input_tokens"] = mensaje.get("usage", {}).get("input_tokens", 0)
                uso["modelo"] = mensaje.get("model", self.modelo)
            elif tipo == "content_block_delta":
                delta = evento.get("delta", {})
                if delta.get("type") == "text_delta":  # se ignoran los de razonamiento
                    trozo = delta.get("text", "")
                    partes.append(trozo)
                    if self.mostrar:
                        print(trozo, end="", flush=True)
                    if self.observador:
                        self.observador("trozo", {"texto": trozo})
            elif tipo == "message_delta":
                # output_tokens es acumulado: el último valor es el total exacto.
                uso["output_tokens"] = evento.get("usage", {}).get("output_tokens", uso["output_tokens"])
                uso["stop_reason"] = evento.get("delta", {}).get("stop_reason") or uso["stop_reason"]
            elif tipo == "error":
                error = evento.get("error", {})
                raise RuntimeError(
                    f"Error a mitad del stream ({error.get('type')}): {error.get('message')}"
                )
            elif tipo == "message_stop":
                break

        if self.mostrar:
            print()
        return "".join(partes), uso

    def _registrar(self, pregunta: str, output_tokens: int) -> float:
        """Añade una fila a uso.csv (crea la cabecera si el archivo no existe)."""
        coste = calcular_coste(output_tokens)
        nuevo = not self.ruta_csv.exists() or self.ruta_csv.stat().st_size == 0
        with self.ruta_csv.open("a", newline="", encoding="utf-8") as f:
            escritor = csv.writer(f)
            if nuevo:
                escritor.writerow(CABECERA_CSV)
            escritor.writerow([
                datetime.now().isoformat(timespec="seconds"),
                pregunta,
                output_tokens,
                f"{coste:.6f}",
            ])
        return coste


# --------------------------------------------------------------------------
# Modelo de reglas
# --------------------------------------------------------------------------


def _normalizar(texto: str) -> str:
    """Minúsculas y sin tildes, para comparar palabras clave."""
    sin_tildes = unicodedata.normalize("NFD", texto.lower())
    return "".join(c for c in sin_tildes if unicodedata.category(c) != "Mn")


class ModeloReglas:
    """Modelo estático: responde con textos fijos según palabras clave.

    Sin estado ni red. Misma interfaz que ModeloLLM para compararlos.
    """

    RESPUESTA_POR_DEFECTO = "No tengo una regla para esa pregunta."

    # (palabras clave, respuesta). Gana la primera regla con alguna coincidencia,
    # así que las más específicas van primero.
    REGLAS: list[tuple[tuple[str, ...], str]] = [
        (
            ("sistema experto",),
            "Un sistema experto es un programa que imita el razonamiento de un "
            "especialista humano usando una base de conocimiento (reglas si-entonces) "
            "y un motor de inferencia.",
        ),
        (
            ("red neuronal", "redes neuronales"),
            "Una red neuronal es un modelo formado por capas de neuronas artificiales "
            "conectadas con pesos que se ajustan durante el entrenamiento.",
        ),
        (
            ("aprendizaje automatico", "machine learning"),
            "El aprendizaje automático es la rama de la IA en la que los sistemas "
            "aprenden patrones a partir de datos en lugar de programarse con reglas fijas.",
        ),
        (
            ("agente inteligente",),
            "Un agente inteligente percibe su entorno mediante sensores y actúa sobre él "
            "mediante actuadores para alcanzar sus objetivos.",
        ),
        (
            ("eficiencia operativa",),
            "La IA mejora la eficiencia operativa al automatizar tareas repetitivas, "
            "reducir errores y acelerar la toma de decisiones.",
        ),
        (
            ("token",),
            "Un token es la unidad mínima de texto que procesa un LLM: una palabra, "
            "parte de una palabra o un signo.",
        ),
        (
            ("llm", "modelo de lenguaje"),
            "Un LLM (modelo grande de lenguaje) es una red neuronal entrenada con "
            "enormes cantidades de texto para predecir el siguiente token.",
        ),
    ]

    @classmethod
    def buscar(cls, pregunta: str) -> tuple[str | None, str]:
        """Devuelve (palabra clave que ha coincidido o None, respuesta)."""
        texto = _normalizar(pregunta)
        for claves, respuesta in cls.REGLAS:
            for clave in claves:
                if clave in texto:
                    return clave, respuesta
        return None, cls.RESPUESTA_POR_DEFECTO

    @classmethod
    def preguntar(cls, mensajes, max_tokens: int = 1024, temperature: float = 0.7) -> str:
        validar(mensajes, max_tokens, temperature)
        return cls.buscar(ultima_pregunta(mensajes))[1]
