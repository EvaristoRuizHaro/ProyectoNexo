"""Tests sin red ni clave real: python -m unittest test_modelo.py"""

import csv
import json
import tempfile
import unittest
from pathlib import Path

import httpx
from tenacity import wait_none

from dominio.modelos import (
    CABECERA_CSV,
    COSTE_POR_1K_SALIDA,
    MAX_INTENTOS,
    ModeloLLM,
    ModeloReglas,
    PeticionInvalida,
    validar,
)

MENSAJE_OK = [{"role": "user", "content": "Hola"}]


def leer_csv(ruta: Path) -> list[list[str]]:
    with ruta.open(newline="", encoding="utf-8") as f:
        return list(csv.reader(f))


def respuesta_sse(texto: str, output_tokens: int) -> str:
    """Cuerpo SSE como el que envía la API de Claude."""
    eventos = [
        ("message_start", {"type": "message_start", "message": {
            "model": "claude-opus-5-5", "usage": {"input_tokens": 12, "output_tokens": 1}}}),
        ("content_block_start", {"type": "content_block_start", "index": 0,
                                 "content_block": {"type": "thinking", "thinking": ""}}),
        ("content_block_delta", {"type": "content_block_delta", "index": 0,
                                 "delta": {"type": "thinking_delta", "thinking": "no se imprime"}}),
        ("ping", {"type": "ping"}),
    ]
    for trozo in texto.split(" "):
        eventos.append(("content_block_delta", {"type": "content_block_delta", "index": 1,
                        "delta": {"type": "text_delta", "text": trozo + " "}}))
    eventos += [
        ("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn"},
                           "usage": {"output_tokens": output_tokens}}),
        ("message_stop", {"type": "message_stop"}),
    ]
    return "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in eventos)


class BaseConCSV(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.ruta_csv = Path(self._dir.name) / "uso.csv"
        # Sin esperas entre reintentos para que los tests sean rápidos.
        self._wait_original = ModeloLLM._enviar.retry.wait
        ModeloLLM._enviar.retry.wait = wait_none()

    def tearDown(self):
        ModeloLLM._enviar.retry.wait = self._wait_original
        self._dir.cleanup()

    def crear_modelo(self, handler):
        return ModeloLLM(
            api_key="clave-falsa",
            ruta_csv=self.ruta_csv,
            mostrar=False,
            transport=httpx.MockTransport(handler),
        )


# (a) Validación ---------------------------------------------------------------

class TestValidacion(unittest.TestCase):
    def test_mensaje_vacio_lanza_excepcion(self):
        with self.assertRaises(PeticionInvalida):
            validar([], 100, 0.5)

    def test_contenido_vacio_lanza_excepcion(self):
        with self.assertRaises(PeticionInvalida):
            validar([{"role": "user", "content": "   "}], 100, 0.5)

    def test_max_tokens_cero(self):
        with self.assertRaises(PeticionInvalida):
            validar(MENSAJE_OK, 0, 0.5)

    def test_temperature_fuera_de_rango(self):
        for t in (3, -0.1):
            with self.subTest(temperature=t), self.assertRaises(PeticionInvalida):
                validar(MENSAJE_OK, 100, t)

    def test_primer_mensaje_assistant(self):
        with self.assertRaises(PeticionInvalida):
            validar([{"role": "assistant", "content": "Hola"},
                     {"role": "user", "content": "¿Qué tal?"}], 100, 0.5)

    def test_rol_no_valido(self):
        with self.assertRaises(PeticionInvalida):
            validar([{"role": "system", "content": "Eres..."}], 100, 0.5)

    def test_roles_deben_alternarse(self):
        with self.assertRaises(PeticionInvalida):
            validar([{"role": "user", "content": "a"}, {"role": "user", "content": "b"}], 100, 0.5)

    def test_peticion_correcta(self):
        validar([{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"},
                 {"role": "user", "content": "c"}], 1024, 0)

    def test_no_se_envia_nada_si_es_invalida(self):
        llamadas = []
        modelo = ModeloLLM(api_key="x", mostrar=False,
                           transport=httpx.MockTransport(lambda r: llamadas.append(r)))
        with self.assertRaises(PeticionInvalida):
            modelo.preguntar([])
        self.assertEqual(llamadas, [])


# (b) Registro en CSV ----------------------------------------------------------

class TestRegistroCSV(BaseConCSV):
    def test_registrar_escribe_cabecera_y_una_fila(self):
        modelo = self.crear_modelo(lambda r: httpx.Response(200))
        coste = modelo._registrar("¿Qué es un token?", 250)

        filas = leer_csv(self.ruta_csv)
        self.assertEqual(filas[0], CABECERA_CSV)
        self.assertEqual(len(filas), 2)
        self.assertEqual(filas[1][1], "¿Qué es un token?")
        self.assertEqual(filas[1][2], "250")
        self.assertAlmostEqual(float(filas[1][3]), 250 * COSTE_POR_1K_SALIDA / 1000)
        self.assertAlmostEqual(coste, 0.002)

    def test_segunda_llamada_no_repite_cabecera(self):
        modelo = self.crear_modelo(lambda r: httpx.Response(200))
        modelo._registrar("uno", 10)
        modelo._registrar("dos", 20)
        filas = leer_csv(self.ruta_csv)
        self.assertEqual(len(filas), 3)
        self.assertEqual([f[1] for f in filas[1:]], ["uno", "dos"])

    def test_preguntar_lee_stream_y_registra_ultima_pregunta(self):
        def handler(request):
            cuerpo = json.loads(request.content)
            self.assertNotIn("temperature", cuerpo)  # se valida pero no se envía
            self.assertTrue(cuerpo["stream"])
            return httpx.Response(200, text=respuesta_sse("Un token es una unidad", 42),
                                  headers={"content-type": "text/event-stream"})

        modelo = self.crear_modelo(handler)
        historial = [
            {"role": "user", "content": "Hola"},
            {"role": "assistant", "content": "¡Hola! ¿En qué te ayudo?"},
            {"role": "user", "content": "¿Qué es un token?"},
        ]
        texto = modelo.preguntar(historial)

        self.assertEqual(texto.strip(), "Un token es una unidad")
        self.assertNotIn("no se imprime", texto)
        self.assertEqual(modelo.ultimo_uso["output_tokens"], 42)
        self.assertEqual(modelo.ultimo_uso["input_tokens"], 12)
        fila = leer_csv(self.ruta_csv)[1]
        self.assertEqual(fila[1], "¿Qué es un token?")  # el último mensaje user
        self.assertEqual(fila[2], "42")


# (c) Reintentos ---------------------------------------------------------------

class TestReintentos(BaseConCSV):
    def contar_intentos(self, codigo):
        intentos = []

        def handler(request):
            intentos.append(request)
            return httpx.Response(codigo, json={"type": "error", "error": {"message": "simulado"}})

        modelo = self.crear_modelo(handler)
        with self.assertRaises(httpx.HTTPStatusError) as ctx:
            modelo.preguntar(MENSAJE_OK)
        self.assertEqual(ctx.exception.response.status_code, codigo)
        return len(intentos)

    def test_429_se_reintenta_5_veces(self):
        self.assertEqual(MAX_INTENTOS, 5)
        self.assertEqual(self.contar_intentos(429), 5)

    def test_529_sobrecarga_se_reintenta(self):
        self.assertEqual(self.contar_intentos(529), 5)

    def test_400_no_se_reintenta(self):
        self.assertEqual(self.contar_intentos(400), 1)

    def test_401_no_se_reintenta(self):
        self.assertEqual(self.contar_intentos(401), 1)

    def test_recupera_tras_un_429(self):
        intentos = []

        def handler(request):
            intentos.append(request)
            if len(intentos) == 1:
                return httpx.Response(429)
            return httpx.Response(200, text=respuesta_sse("Ya funciona", 3))

        texto = self.crear_modelo(handler).preguntar(MENSAJE_OK)
        self.assertEqual(texto.strip(), "Ya funciona")
        self.assertEqual(len(intentos), 2)
        self.assertEqual(len(leer_csv(self.ruta_csv)), 2)  # solo se registra el éxito


    def test_modo_caos_y_observador(self):
        """El transporte de caos de la interfaz web inyecta 429 y el observador los ve."""
        from dominio.transportes import TransporteCaos

        eventos = []
        base = httpx.MockTransport(lambda r: httpx.Response(200, text=respuesta_sse("Hola", 2)))
        modelo = ModeloLLM(api_key="x", ruta_csv=self.ruta_csv, mostrar=False,
                           transport=TransporteCaos(base, 3),
                           observador=lambda tipo, datos: eventos.append(tipo))
        self.assertEqual(modelo.preguntar(MENSAJE_OK).strip(), "Hola")
        self.assertEqual(eventos.count("reintento"), 3)
        self.assertIn("trozo", eventos)


# Modelo de reglas -------------------------------------------------------------

class TestModeloReglas(unittest.TestCase):
    def test_regla_conocida_sin_tildes_ni_mayusculas(self):
        r = ModeloReglas.preguntar([{"role": "user", "content": "¿QUÉ ES EL APRENDIZAJE AUTOMÁTICO?"}])
        self.assertIn("aprendizaje automático", r)

    def test_respuesta_por_defecto(self):
        r = ModeloReglas.preguntar([{"role": "user", "content": "¿Para qué sirve softmax?"}])
        self.assertEqual(r, ModeloReglas.RESPUESTA_POR_DEFECTO)


if __name__ == "__main__":
    unittest.main()
