"""Demo: una pregunta al LLM con la respuesta en streaming.

Uso:
    python main.py
    python main.py "¿Qué es el aprendizaje por refuerzo?"
"""

import sys

import httpx

from dominio.modelos import ModeloLLM
from dominio.preguntas import SISTEMA


def main() -> None:
    pregunta = " ".join(sys.argv[1:]) or "Explica en dos frases qué es un LLM."
    print(f"Pregunta: {pregunta}\n")

    with ModeloLLM(system=SISTEMA) as modelo:
        modelo.preguntar([{"role": "user", "content": pregunta}])
        uso = modelo.ultimo_uso

    print(
        f"\n[{uso['modelo']}] tokens de entrada: {uso['input_tokens']} · "
        f"tokens de salida: {uso['output_tokens']} · coste: {uso['cost']:.6f} € "
        f"(registrado en {modelo.ruta_csv})"
    )


if __name__ == "__main__":
    try:
        main()
    except httpx.HTTPStatusError as e:
        sys.exit(f"[error] La API respondió {e.response.status_code}: {e.response.text}")
    except RuntimeError as e:
        sys.exit(f"[error] {e}")
