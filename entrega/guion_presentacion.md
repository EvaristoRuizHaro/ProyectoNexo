# Guion de la presentación: Cliente LLM con la API de Claude

**Duración:** unos 10 minutos. **Antes de empezar**, ten dos terminales abiertas con el `.venv` activado y el repositorio de GitHub abierto en el navegador.

## 1. Presentación (30 s)

> "Mi proyecto es un cliente en Python que llama a un modelo de lenguaje, la API de Claude, usando `httpx`. El objetivo del Tema 2 era hacerlo de forma segura y robusta: validar la petición antes de enviarla, reintentar cuando falla, mostrar la respuesta en streaming y registrar tokens y coste. Al final lo comparo con un modelo de reglas fijo."

## 2. Arquitectura (1 min) · *muestra la carpeta en GitHub*

> "Todo el núcleo está en `dominio/modelos.py`. Ahí hay cuatro piezas: la excepción `PeticionInvalida`, la función `validar()`, la clase `ModeloLLM` y la clase `ModeloReglas`. Las dos clases tienen la misma interfaz, `preguntar(mensajes)`, así que puedo llamarlas en el mismo bucle y comparar.
> `main.py` hace una pregunta, `comparar.py` hace las diez y los tests están en `test_modelo.py`."

## 3. Seguridad de la clave (45 s) · *muestra `.gitignore` y `.env.example` en GitHub*

> "La clave nunca está en el código. Va en un archivo `.env` con `LLM_API_KEY=…`, que se lee con `python-dotenv` y `load_dotenv()`. El `.env` está en `.gitignore`: en el repositorio solo veis `.env.example`, que es una plantilla. Además, si la clave falta, `ModeloLLM()` lanza un error claro en vez de fallar más tarde."

## 4. Validación (1 min) · *abre `validar()` en `modelos.py`*

> "Antes de enviar nada se comprueba que hay al menos un mensaje, que los roles son `user` o `assistant`, que el primero es `user` y que se alternan, que `max_tokens` es mayor que 0 y que `temperature` está entre 0 y 2. Si algo falla se lanza `PeticionInvalida` y **no sale ninguna petición hacia la API**, y hay un test que lo comprueba.
> En Claude el mensaje de sistema no va dentro de `messages`, va en un campo aparte, `system`. Por eso exijo que el primer mensaje sea `user`."

## 5. Reintentos (1 min) · *muestra el decorador `@retry`*

> "Uso `tenacity` con `wait_exponential` y `stop_after_attempt(5)`: espera 1 s, 2 s, 4 s… hasta cinco intentos. Respecto al ejemplo de la guía he hecho un cambio importante: solo se reintentan los errores que se arreglan esperando, es decir, 429, los 5xx y los fallos de red. Un 400 o un 401 son errores míos, y repetirlos no sirve de nada, así que se intentan una sola vez."

## 6. Demo en directo: streaming y registro (1 min 30 s) · *terminal*

```
python main.py
```

> "Fijaos en que el texto aparece **trozo a trozo** según llega. Se abre la respuesta en modo stream y se leen los eventos SSE línea a línea. Al final muestra los tokens de entrada, los de salida y el coste, y lo ha apuntado en `uso.csv`."

*Abre `uso.csv`:*

> "Cada llamada añade una fila con `timestamp,question,output_tokens,cost`. Los tokens no son una estimación: son el número exacto que devuelve la API en el evento `message_delta`."

## 7. Comparación con el modelo de reglas (1 min 30 s)

```
python comparar.py --modelo claude-haiku-5-5 --silencioso
```

> "`ModeloReglas` responde con textos fijos según palabras clave. El script hace las 10 preguntas a los dos modelos, guarda las respuestas en dos listas, `respuestas_llm` y `respuestas_reglas`, y saca una tabla con tiempos y tokens, que también guarda en `comparacion.csv`. Al final comprueba que **el coste total de `uso.csv` coincide con la fórmula de la guía**: tokens × 0,008 / 1000."

## 8. Conclusiones (2 min) · *abre `entrega/conclusiones.pdf`*

1. **Precisión:** "El LLM respondió bien las 10 preguntas. El de reglas, 6, más una incompleta, y en 3 dio la respuesta por defecto. Eso sí, las reglas nunca se inventan nada."
2. **Velocidad:** "Las reglas tardan 0,034 ms y el LLM 1,02 s, unas 30 000 veces más. El streaming disimula esa espera."
3. **Tokens:** "Fueron 1435 tokens de salida, 0,0115 €. Además, descubrí que con los 150 `max_tokens` de la guía Opus corta la respuesta, porque su razonamiento cuenta dentro del límite. Por eso uso 1024."
4. **Facilidad de uso:** "Para el usuario el LLM es mucho más cómodo. Para el programador es más trabajo: clave, saldo, SSE y errores."
5. **Robustez:** "El LLM depende de un servicio externo y por eso existen la validación y los reintentos. Durante las pruebas la API me devolvió un 400 por falta de saldo y el programa, correctamente, no lo repitió."

## 9. Tests (45 s) · *terminal*

```
python -m unittest test_modelo.py -v
```

> "Son 20 tests que no necesitan red ni clave, porque la API se simula con `httpx.MockTransport`. Comprueban lo que pide la guía: (a) que un mensaje vacío lanza la excepción, (b) que se escribe en el CSV con el coste correcto y (c) que un 429 simulado se intenta exactamente 5 veces, mientras que un 400 se intenta solo una."

## 10. Extra: interfaz NEXO (opcional, 1 min)

```
python servidor.py   → http://localhost:8000
```

> "Como extra hice una interfaz web que usa exactamente el mismo `ModeloLLM`. Cada fragmento del streaming se dibuja como una estrella de una constelación. En el modo caos inyecto errores 429 y se ven los reintentos como cometas."

## 11. Cierre (15 s)

> "En resumen: la clave está protegida, la petición se valida, los reintentos son selectivos, el streaming es real, el registro de coste se comprueba contra la fórmula y hay tests que lo demuestran. Todo está en GitHub con un README que explica cómo ejecutarlo. ¿Preguntas?"

## Si preguntan por `temperature`

Se valida (0–2) pero no se envía: los modelos actuales de Claude responden con un error 400 si llega ese parámetro. El resto de cambios respecto al ejemplo de la guía están en la sección "Cambios respecto al ejemplo de la guía" del README.
