"""Hace las 10 preguntas a ModeloLLM y a ModeloReglas y compara las respuestas.

Uso:
    python comparar.py                       # modelo por defecto (Opus 5.5)
    python comparar.py --modelo claude-haiku-5-5
    python comparar.py --silencioso          # sin imprimir el streaming

Guarda las respuestas en dos listas (respuestas_llm, respuestas_reglas), imprime
una tabla con tiempos y tokens, y la deja también en comparacion.csv.
"""

import argparse
import csv
import sys
import time
from pathlib import Path

import httpx

from dominio.modelos import (
    MODELO_POR_DEFECTO,
    ModeloLLM,
    ModeloReglas,
    calcular_coste,
)
from dominio.preguntas import PREGUNTAS, SISTEMA

RUTA_COMPARACION = Path("comparacion.csv")


def recortar(texto: str, ancho: int) -> str:
    texto = " ".join(texto.split())
    return texto if len(texto) <= ancho else texto[: ancho - 1] + "…"


def coste_total_csv(ruta: Path) -> tuple[int, float]:
    """Suma output_tokens y cost de todo uso.csv."""
    tokens, coste = 0, 0.0
    with ruta.open(newline="", encoding="utf-8") as f:
        for fila in csv.DictReader(f):
            tokens += int(fila["output_tokens"])
            coste += float(fila["cost"])
    return tokens, coste


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--modelo", default=MODELO_POR_DEFECTO)
    parser.add_argument("--max-tokens", type=int, default=1024)
    parser.add_argument("--silencioso", action="store_true", help="no imprimir el streaming")
    args = parser.parse_args()

    respuestas_llm: list[str] = []
    respuestas_reglas: list[str] = []
    tiempos_llm: list[float] = []
    tiempos_reglas: list[float] = []
    tokens_llm: list[int] = []

    with ModeloLLM(modelo=args.modelo, system=SISTEMA, mostrar=not args.silencioso) as llm:
        for i, pregunta in enumerate(PREGUNTAS, start=1):
            mensajes = [{"role": "user", "content": pregunta}]
            print(f"\n=== {i}/{len(PREGUNTAS)}: {pregunta}")

            inicio = time.perf_counter()
            respuestas_llm.append(llm.preguntar(mensajes, max_tokens=args.max_tokens))
            tiempos_llm.append(time.perf_counter() - inicio)
            tokens_llm.append(llm.ultimo_uso["output_tokens"])

            inicio = time.perf_counter()
            respuestas_reglas.append(ModeloReglas.preguntar(mensajes))
            tiempos_reglas.append(time.perf_counter() - inicio)

        ruta_uso = llm.ruta_csv

    # ---- Tabla -----------------------------------------------------------
    print("\n\nCOMPARACIÓN (modelo LLM:", args.modelo + ")\n")
    cab = f"{'#':>2}  {'Pregunta':<34}  {'LLM':<40}  {'Reglas':<34}  {'t LLM':>7}  {'t Reglas':>9}  {'tok':>5}"
    print(cab)
    print("-" * len(cab))
    for i, p in enumerate(PREGUNTAS):
        print(
            f"{i + 1:>2}  {recortar(p, 34):<34}  {recortar(respuestas_llm[i], 40):<40}  "
            f"{recortar(respuestas_reglas[i], 34):<34}  {tiempos_llm[i]:>6.2f}s  "
            f"{tiempos_reglas[i] * 1000:>7.3f}ms  {tokens_llm[i]:>5}"
        )

    sin_regla = sum(r == ModeloReglas.RESPUESTA_POR_DEFECTO for r in respuestas_reglas)
    total_tokens = sum(tokens_llm)
    print("\nResumen")
    print(f"  Tiempo medio LLM:    {sum(tiempos_llm) / len(tiempos_llm):.2f} s")
    print(f"  Tiempo medio reglas: {sum(tiempos_reglas) / len(tiempos_reglas) * 1000:.3f} ms")
    print(f"  Tokens de salida LLM: {total_tokens} (media {total_tokens / len(tokens_llm):.0f})")
    print(f"  Coste de esta ejecución: {calcular_coste(total_tokens):.6f} €")
    print(f"  Preguntas sin regla: {sin_regla}/{len(PREGUNTAS)}")

    # Comprobación de la guía: el coste total de uso.csv cuadra con la fórmula.
    tokens_csv, coste_csv = coste_total_csv(ruta_uso)
    cuadra = abs(coste_csv - calcular_coste(tokens_csv)) < 1e-5
    print(
        f"  uso.csv acumulado: {tokens_csv} tokens, {coste_csv:.6f} € "
        f"→ {'coincide' if cuadra else 'NO coincide'} con la fórmula "
        f"({calcular_coste(tokens_csv):.6f} €)"
    )

    # ---- Guardar ---------------------------------------------------------
    with RUTA_COMPARACION.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["pregunta", "respuesta_llm", "respuesta_reglas", "tiempo_llm_s",
                    "tiempo_reglas_ms", "output_tokens"])
        for i, p in enumerate(PREGUNTAS):
            w.writerow([p, respuestas_llm[i], respuestas_reglas[i], f"{tiempos_llm[i]:.3f}",
                        f"{tiempos_reglas[i] * 1000:.4f}", tokens_llm[i]])
    print(f"\nTabla completa guardada en {RUTA_COMPARACION}")


if __name__ == "__main__":
    try:
        main()
    except httpx.HTTPStatusError as e:
        sys.exit(f"[error] La API respondió {e.response.status_code}: {e.response.text}")
    except RuntimeError as e:
        sys.exit(f"[error] {e}")
