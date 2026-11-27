"""Transportes httpx para la interfaz web: caos (429 inyectados) y simulación.

Se enchufan en ModeloLLM(transport=...), así que el código de validación,
reintentos, streaming y registro que se ejecuta es exactamente el mismo.
"""

from __future__ import annotations

import json
import random
import time

import httpx

from dominio.modelos import ModeloReglas  # contenido de relleno


class TransporteCaos(httpx.BaseTransport):
    """Responde 429 a las primeras ``fallos`` peticiones y luego deja pasar."""

    def __init__(self, interno: httpx.BaseTransport, fallos: int):
        self.interno = interno
        self.pendientes = max(0, fallos)

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        if self.pendientes > 0:
            self.pendientes -= 1
            return httpx.Response(
                429,
                json={"type": "error", "error": {
                    "type": "rate_limit_error",
                    "message": "429 inyectado por el modo caos",
                }},
                request=request,
            )
        return self.interno.handle_request(request)

    def close(self) -> None:
        self.interno.close()


class TransporteSimulado(httpx.BaseTransport):
    """Imita la API de Claude (eventos SSE con pausas reales) sin red ni coste."""

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        cuerpo = json.loads(request.content)
        pregunta = cuerpo["messages"][-1]["content"]
        clave, respuesta = ModeloReglas.buscar(pregunta)
        if clave is None:
            respuesta = ("Es una pregunta interesante; en modo simulado no hay un modelo "
                         "real detrás, así que esta respuesta es de relleno.")
        texto = "[Simulación] " + respuesta
        palabras = texto.split(" ")
        # ~1,4 tokens por palabra; si no cabe en max_tokens, se corta como en la API.
        cabe = max(0, int(cuerpo["max_tokens"] / 1.4))
        cortada = len(palabras) > cabe
        palabras = palabras[:cabe]
        salida = min(cuerpo["max_tokens"], max(1, round(len(palabras) * 1.4)))
        motivo = "max_tokens" if cortada else "end_turn"

        def eventos():
            def ev(nombre, datos):
                return f"event: {nombre}\ndata: {json.dumps(datos, ensure_ascii=False)}\n\n".encode()

            yield ev("message_start", {"type": "message_start", "message": {
                "model": cuerpo["model"] + " (simulado)",
                "usage": {"input_tokens": len(pregunta.split()) + 20, "output_tokens": 1}}})
            yield ev("content_block_start", {"type": "content_block_start", "index": 0,
                                             "content_block": {"type": "thinking", "thinking": ""}})
            time.sleep(random.uniform(0.5, 0.9))  # "pensando"
            yield ev("content_block_stop", {"type": "content_block_stop", "index": 0})
            yield ev("content_block_start", {"type": "content_block_start", "index": 1,
                                             "content_block": {"type": "text", "text": ""}})
            for i, p in enumerate(palabras):
                trozo = p if i == 0 else " " + p
                yield ev("content_block_delta", {"type": "content_block_delta", "index": 1,
                                                 "delta": {"type": "text_delta", "text": trozo}})
                time.sleep(random.uniform(0.02, 0.09))
            yield ev("content_block_stop", {"type": "content_block_stop", "index": 1})
            yield ev("message_delta", {"type": "message_delta",
                                       "delta": {"stop_reason": motivo},
                                       "usage": {"output_tokens": salida}})
            yield ev("message_stop", {"type": "message_stop"})

        return httpx.Response(200, headers={"content-type": "text/event-stream"},
                              content=eventos(), request=request)
