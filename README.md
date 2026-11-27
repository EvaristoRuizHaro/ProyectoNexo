# Cliente LLM con la API de Claude

Proyecto del **Módulo 5071 Modelos de IA, Tema 2** (Especialización en IA y Big Data).
Alumno: Evaristo Ruiz Haro.

Un cliente en Python que llama a un LLM (la API de Claude) con `httpx` y:

- **valida** la petición antes de enviarla;
- **reintenta** con `tenacity` solo ante errores 429, 5xx y fallos de red;
- muestra la respuesta **en streaming**, trozo a trozo;
- **registra** cada llamada en `uso.csv` (`timestamp,question,output_tokens,cost`);
- se compara con un **modelo de reglas** fijo (`ModeloReglas`) en 10 preguntas.

## Estructura

```
├── .env.example          # plantilla de la clave (sí se sube)
├── .env                  # clave real (NO se sube, está en .gitignore)
├── requirements.txt      # python-dotenv, httpx, tenacity
├── dominio/
│   ├── modelos.py        # PeticionInvalida, validar(), ModeloLLM, ModeloReglas
│   └── preguntas.py      # las 10 preguntas y el mensaje de sistema
│   └── transportes.py    # transportes httpx: modo caos (429) y simulación
├── main.py               # demo: una pregunta en streaming
├── comparar.py           # 10 preguntas a los dos modelos → listas + tabla + tiempos
├── servidor.py           # servidor de la interfaz web (solo biblioteca estándar)
├── web/                  # interfaz NEXO en React (Vite): el observatorio; web/dist ya compilado
└── test_modelo.py        # tests sin red ni clave
```

## Instalación

Requiere Python 3.10 o superior.

```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# Linux / macOS
source .venv/bin/activate

pip install -r requirements.txt
```

Crea el `.env` a partir de la plantilla y pon tu clave de la API de Claude
(se obtiene en <https://platform.claude.com>):

```bash
cp .env.example .env        # en Windows: copy .env.example .env
```

```
LLM_API_KEY=tu-clave
```

El `.env` está en `.gitignore`: la clave nunca se sube al repositorio.

## Ejecución

### Una pregunta en streaming

```bash
python main.py
python main.py "¿Qué es el aprendizaje por refuerzo?"
```

Desde código:

```python
from dominio.modelos import ModeloLLM

modelo = ModeloLLM()
texto = modelo.preguntar([{"role": "user", "content": "¿Qué es un LLM?"}])
print(modelo.ultimo_uso)   # tokens de entrada/salida, stop_reason y coste
```

### Comparar los dos modelos

```bash
python comparar.py                              # Claude Opus 5.5 (por defecto)
python comparar.py --modelo claude-haiku-5-5    # modelo barato
python comparar.py --silencioso                 # sin imprimir el streaming
```

Guarda las respuestas en las listas `respuestas_llm` y `respuestas_reglas`,
imprime una tabla con tiempos y tokens, comprueba que el coste total de
`uso.csv` coincide con la fórmula y deja la tabla completa en `comparacion.csv`.

### Tests

```bash
python -m unittest test_modelo.py -v
```

No necesitan red ni clave: la API se simula con `httpx.MockTransport`. Comprueban:

- **(a)** que un mensaje vacío lanza `PeticionInvalida` (y también `max_tokens=0`,
  `temperature=3`, primer mensaje `assistant`, rol no válido, roles sin alternar);
- **(b)** que se escribe la cabecera y una fila en el CSV, con el coste según la fórmula;
- **(c)** que ante un 429 simulado hay **5 intentos** y al final se lanza la excepción
  (y que un 400 o un 401 se intentan **una sola vez**).

Además, simulan un stream SSE completo para comprobar que se ignoran los deltas de
razonamiento y que se registra la última pregunta del usuario.

## Interfaz web: NEXO, observatorio de respuestas

Además de la consola, el proyecto incluye **NEXO**, una interfaz en React que
convierte cada llamada a Claude en una **constelación**. Usa exactamente el mismo
`ModeloLLM` (validación, reintentos, streaming y registro en `uso.csv`),
conectado mediante un parámetro `observador`.

```bash
python servidor.py        # abre http://localhost:8000
```

La interfaz ya está compilada en `web/dist`, así que solo hace falta Python.
Sin clave en `.env` funciona con un **cielo simulado** (respuestas de relleno con
pausas reales, 0 €, registradas aparte en `uso_simulado.csv`).

Cada concepto del cliente tiene su equivalente en el cielo:

| En el cliente | En el cielo |
|---|---|
| Enviar una pregunta | Se planta una **estrella semilla** que late mientras el modelo piensa. |
| Fragmento recibido por streaming | Se enciende una **estrella** y se une a las anteriores; su tamaño depende del largo del fragmento. Al terminar, la constelación recibe su **nombre** (sacado de la pregunta) y su leyenda: estrellas, tokens y coste. |
| Error 429 + reintento de `tenacity` | Un **cometa** cruza el cielo y se estrella junto a la semilla mientras dura la espera (1 s, 2 s, 4 s…). Se inyectan desde el *telescopio* (modo caos). |
| Se agotan los 5 intentos | La semilla **colapsa** en rojo. |
| `validar()` rechaza la petición | La estrella **no llega a nacer**: parpadea en rojo y se apaga. No sale nada hacia la API ni se escribe en el CSV. Los cuatro puntos junto al cuadro de texto son las cuatro reglas de `validar()`. |
| `stop_reason = max_tokens` | La última arista queda discontinua: constelación **abierta**. |
| `uso.csv` | El **catálogo estelar**: índice de constelaciones, totales y la comprobación de la guía (`tokens × 0,008 / 1000` coincide con el CSV). |

La **carta celeste** (a la derecha) muestra el texto de la constelación elegida.
Al pasar el ratón por una estrella se ilumina el fragmento de texto que le
corresponde, y al revés: así se ve cómo llegó la respuesta, trozo a trozo. En
el *telescopio* se eligen el modelo, el esfuerzo de razonamiento, `max_tokens`,
`temperature` y el número de cometas.

Para modificar la interfaz (requiere Node 18+):

```bash
cd web
npm install
npm run dev               # http://localhost:5173 (con python servidor.py en marcha)
npm run build             # regenera web/dist
```

## Ejemplo de salida

Salidas reales de la API (27/11/2026).

`python main.py` (Claude Opus 5.5; el texto aparece en consola a medida que llega):

```
Pregunta: Explica en dos frases qué es un LLM.

Un LLM (modelo de lenguaje de gran tamaño) es un sistema de inteligencia artificial basado en redes
neuronales, normalmente con arquitectura Transformer, entrenado con enormes cantidades de texto para
aprender los patrones del lenguaje. Funciona prediciendo la siguiente palabra (o token) de una
secuencia, lo que le permite generar texto, responder preguntas, traducir o resumir con gran fluidez.

[claude-opus-5-5] tokens de entrada: 72 · tokens de salida: 155 · coste: 0.001240 € (registrado en uso.csv)
```

`python comparar.py --modelo claude-haiku-5-5` (final de la salida):

```
 #  Pregunta                            LLM                                       Reglas                                t LLM   t Reglas    tok
-----------------------------------------------------------------------------------------------------------------------------------------------
 1  ¿Qué es un sistema experto?         Un sistema experto es un programa de in…  Un sistema experto es un programa…    1.05s    0.038ms    135
 2  ¿Qué es una red neuronal?           Una red neuronal es un modelo de inteli…  Una red neuronal es un modelo for…    1.06s    0.027ms    182
 …
 8  ¿Para qué sirve la función softma…  La función softmax convierte un vector …  No tengo una regla para esa pregu…    0.83s    0.033ms    109
 9  ¿Qué diferencia hay entre el mues…  El muestreo top-k limita la elección de…  No tengo una regla para esa pregu…    1.13s    0.039ms    161
10  ¿Qué es una alucinación en un mod…  Una alucinación en un modelo de IA es u…  No tengo una regla para esa pregu…    0.90s    0.034ms    124

Resumen
  Tiempo medio LLM:    1.02 s
  Tiempo medio reglas: 0.034 ms
  Tokens de salida LLM: 1435 (media 144)
  Coste de esta ejecución: 0.011480 €
  Preguntas sin regla: 3/10
  uso.csv acumulado: 1590 tokens, 0.012720 € → coincide con la fórmula (0.012720 €)
```

`uso.csv` (primeras filas):

```
timestamp,question,output_tokens,cost
2026-11-27T12:00:32,Explica en dos frases qué es un LLM.,155,0.001240
2026-11-27T12:00:38,¿Qué es un sistema experto?,135,0.001080
2026-11-27T12:00:39,¿Qué es una red neuronal?,182,0.001456
```

## Decisiones técnicas

### Petición a la API

```
POST https://api.anthropic.com/v1/messages
x-api-key: <LLM_API_KEY>
anthropic-version: 2023-06-01
```

```json
{
  "model": "claude-opus-5-5",
  "max_tokens": 1024,
  "system": "Eres un profesor de inteligencia artificial...",
  "messages": [{"role": "user", "content": "..."}],
  "output_config": {"effort": "low"},
  "stream": true
}
```

- **Mensaje de sistema:** en la API de Claude va en el campo `system`, no dentro de
  `messages`. Por eso `validar()` exige que el primer mensaje sea `user` y que los
  roles `user`/`assistant` se alternen.
- **temperature:** `validar()` comprueba que esté entre 0 y 2, como pide la guía,
  pero **no se envía**: los modelos actuales de Claude (Opus 5.5, Haiku 5.5) no
  aceptan ese parámetro y responden con un error 400.
- **max_tokens = 1024:** Opus 5.5 razona antes de responder y ese razonamiento
  cuenta dentro de `max_tokens`. Con 150 (el valor de la guía) la respuesta puede
  salir cortada. Se usa `effort: "low"` para preguntas cortas. Si aun así se
  alcanza el límite, se muestra un aviso.
- **Rechazos:** si `stop_reason` es `"refusal"` se muestra un aviso. Con Opus 5.5
  se activa además el reintento con otro modelo en el servidor
  (`anthropic-beta: server-side-fallback-2026-07-01` + `"fallbacks": "default"`).
  Se desactiva con `ModeloLLM(usar_fallback=False)`; Haiku 5.5 no lo admite.
- **Modelo:** constante `MODELO_POR_DEFECTO = "claude-opus-5-5"` en
  `dominio/modelos.py`; la alternativa barata es `MODELO_BARATO = "claude-haiku-5-5"`.

### Streaming

Se usa `client.send(..., stream=True)` y se recorre `iter_lines()`. De cada línea
`data: {...}` se quita el prefijo y se hace `json.loads`; las líneas `event:` y las
vacías se ignoran. Eventos usados:

| Evento | Uso |
|---|---|
| `message_start` | tokens de entrada |
| `content_block_delta` con `text_delta` | texto que se imprime al momento |
| `message_delta` | tokens de salida exactos y `stop_reason` |
| `message_stop` | fin |
| `error` | error a mitad del stream → excepción |

### Reintentos

`@retry` de `tenacity` con `wait_exponential(min=1, max=30)` y
`stop_after_attempt(5)`, usando `retry_if_exception(es_reintentable)`:

- se reintenta ante **429, 500, 502, 503, 504, 529** y `httpx.TransportError`;
- **no** se reintenta ante 400, 401, 403 o 404 (errores del cliente).

El reintento cubre la apertura de la conexión y la comprobación del código de
estado, antes de empezar a imprimir. Cada reintento se avisa por consola.

### Coste

Fórmula de la guía, en la constante `COSTE_POR_1K_SALIDA = 0.008`:

```
coste (€) = output_tokens × 0,008 / 1000
```

Como referencia, los precios reales de la API son:

| Modelo | Entrada (por millón de tokens) | Salida (por millón de tokens) |
|---|---|---|
| Claude Opus 5.5 | 4 $ | 20 $ |
| Claude Haiku 5.5 | 0,10 $ | 0,50 $ |

## Cambios respecto al ejemplo de la guía

1. **Streaming real:** el ejemplo usaba `httpx.post` con `"stream": true` en el
   cuerpo, que descarga la respuesta entera de golpe. Aquí se abre la respuesta en
   modo stream y se recorre línea a línea.
2. **Formato SSE:** el ejemplo hacía `json.loads` de cada línea sin quitar el
   prefijo `data: ` y sin descartar las líneas `event:`, así que fallaba.
3. **Formato de Claude:** el ejemplo leía `choices[0].delta.content` (formato de
   OpenAI). Con Claude el texto llega en `content_block_delta` → `delta.text`, y no
   hay `[DONE]`.
4. **Tokens exactos:** el ejemplo contaba palabras con `len(txt.split())`. Aquí se
   usa `usage.output_tokens` del evento `message_delta`, que es el número exacto.
5. **Reintentos selectivos:** el ejemplo reintentaba cualquier `HTTPStatusError`,
   incluidos 400 y 401, que nunca se arreglan repitiendo. Ahora solo 429, 5xx y
   fallos de red.
6. **Pregunta registrada:** el ejemplo guardaba `mensajes[0]["content"]`, que no es
   la pregunta actual si hay historial. Ahora se guarda el último mensaje `user`.
7. **Clave comprobada al crear el modelo:** el ejemplo leía la clave al importar el
   módulo y no avisaba si faltaba. Ahora `ModeloLLM()` lanza un error claro.
8. **`preguntar()` devuelve el texto:** en el ejemplo no devolvía nada; ahora
   devuelve la respuesta completa para guardarla en listas y compararla.
