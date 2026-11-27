"""Las 10 preguntas de la comparación (conceptos del Tema 2).

Las 3 últimas no las cubre ModeloReglas a propósito, para que la comparación
muestre su respuesta por defecto.
"""

PREGUNTAS = [
    "¿Qué es un sistema experto?",
    "¿Qué es una red neuronal?",
    "¿Qué diferencia hay entre la inteligencia artificial y el aprendizaje automático?",
    "¿Qué es un agente inteligente?",
    "¿Cómo mejora la IA la eficiencia operativa de una empresa?",
    "¿Qué es un token en un LLM?",
    "¿Qué es un modelo de lenguaje grande?",
    # Sin regla en ModeloReglas:
    "¿Para qué sirve la función softmax?",
    "¿Qué diferencia hay entre el muestreo top-k y el top-p?",
    "¿Qué es una alucinación en un modelo de IA?",
]

# Instrucción común para el LLM: respuestas cortas y comparables con las reglas.
SISTEMA = (
    "Eres un profesor de inteligencia artificial. Responde en español, "
    "en 2 o 3 frases como máximo y sin formato Markdown."
)
