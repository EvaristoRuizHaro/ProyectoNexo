# Guion de la presentación: NEXO, cliente LLM con la API de Claude

**Duración:** 10 minutos como máximo: unos 5 min de diapositivas, 4 min de demo y 45 s de cierre.
**Diapositivas:** `entrega/NEXO_presentacion.pptx` (8 diapositivas; este mismo texto está en las notas del orador).

| Tiempo | Diapositiva | Qué pasa |
|---|---|---|
| 0:00 – 0:30 | 1 · Portada | Qué es el proyecto |
| 0:30 – 1:30 | 2 · El encargo | Los cinco pilares y la arquitectura |
| 1:30 – 2:30 | 3 · Robustez | Reintentos selectivos, clave y validación |
| 2:30 – 3:30 | 4 · Resultados | LLM frente a reglas |
| 3:30 – 4:15 | 5 · NEXO | De la consola al cielo |
| 4:15 – 5:00 | 6 · Voz y memoria | Conversar, interrumpir, mapa de ideas |
| 5:00 – 9:00 | 7 · Demo | Terminal → NEXO → voz → mapa y memoria |
| 9:00 – 9:45 | 8 · Conclusiones | Cierre y preguntas |

Quedan 15 s de margen. Si vas justo de tiempo, recorta el paso opcional de la demo (validación).

---

## Antes de empezar (5 min antes)

- [ ] **Servidor en marcha:** en una terminal, `.venv\Scripts\activate` y `python servidor.py`.
- [ ] **Otra terminal** con el `.venv` activado y `$env:PYTHONUTF8='1'` (si no, salen tildes raras).
- [ ] **Edge** abierto en `http://localhost:8000`. No uses Brave: no reconoce la voz.
- [ ] **Micrófono sin silenciar en Windows.** Pruébalo pulsando el micrófono de NEXO: al hablar debe levantarse polvo dorado.
- [ ] **Cielo limpio:** Conversaciones (arriba a la derecha) → *＋ Nueva con el cielo de ejemplo*. Así empiezas con las 5 constelaciones del Tema 2 y sus hilos, y tus pruebas anteriores quedan guardadas aparte.
- [ ] Telescopio → Cielo **Real**, Cometas **0**.
- [ ] Altavoces a volumen medio. Si puedes, usa auriculares con micrófono: la interrupción por voz funciona siempre.
- [ ] El PowerPoint abierto en modo presentador.

---

## 1. Portada (30 s)

> "Mi proyecto es un cliente en Python que habla con un modelo de lenguaje, la API de Claude, usando `httpx`. El Tema 2 pedía hacerlo de forma segura y robusta: validar, reintentar, streaming y registrar el coste, y compararlo con un modelo de reglas. Además lo he convertido en NEXO, una interfaz donde cada respuesta se dibuja como una constelación y con la que se puede conversar por voz."

## 2. El encargo (1 min)

> "Son cinco pilares. Todo el núcleo está en `dominio/modelos.py`: la excepción `PeticionInvalida`, la función `validar()`, `ModeloLLM` y `ModeloReglas`. Las dos clases tienen la misma interfaz, `preguntar(mensajes)`, así que las comparo en el mismo bucle. Encima: `main.py` hace una pregunta, `comparar.py` las diez, `servidor.py` sirve la interfaz NEXO y `test_modelo.py` tiene 20 tests que no necesitan red ni clave."

## 3. Robustez (1 min)

> "El cambio más importante respecto al ejemplo de la guía: solo se reintentan los errores que se arreglan esperando, es decir, 429, 5xx y fallos de red. Un 400 o un 401 son errores míos y repetirlos no sirve de nada. `tenacity` espera 1, 2, 4 y 8 segundos, y al quinto intento lanza la excepción.
> La clave nunca está en el código: va en `.env`, que está en `.gitignore`. Y `validar()` comprueba roles, `max_tokens` y `temperature`: si algo falla, no sale ninguna petición, y hay un test que lo demuestra."

## 4. Resultados (1 min)

> "El LLM respondió bien las 10 preguntas; las reglas, 6, y en 3 dieron la respuesta por defecto porque no tenían regla. Las reglas son unas 30 000 veces más rápidas, pero el streaming hace que el segundo del LLM no se note. Las 10 preguntas costaron 0,0115 €, y el script comprueba que el total de `uso.csv` coincide con la fórmula de la guía.
> Un detalle que aprendí: con los 150 `max_tokens` de la guía, Opus corta la respuesta porque su razonamiento cuenta dentro del límite. Por eso uso 1024."

## 5. NEXO (45 s)

> "Como extra hice NEXO, una interfaz web que usa exactamente el mismo `ModeloLLM`. Cada fragmento del streaming es una estrella. Los reintentos de `tenacity` se ven como cometas. Si `validar()` rechaza la petición, la estrella no llega a nacer. Y `uso.csv` es el catálogo estelar, con la comprobación de la fórmula."

## 6. Voz y memoria (45 s)

> "Y lo último: se puede conversar por voz. El navegador reconoce lo que digo y me lee la respuesta; mientras habla, las estrellas se encienden al ritmo de las palabras. Puedo interrumpirle: distingue mi voz del eco de sus propias palabras, se calla, y en el historial solo queda lo que llegó a decir. Las respuestas que tratan lo mismo se unen con hilos, como un mapa conceptual, y la sesión se guarda al recargar. Al hablar usa Haiku, que responde en un segundo. Vamos a verlo."

---

## 7. Demo en directo (4 min)

### Paso 1 · Terminal (45 s)

```
python main.py "¿Qué es el aprendizaje por refuerzo?"
Get-Content uso.csv -Tail 2
```

> "Fijaos en que el texto aparece trozo a trozo según llega: se leen los eventos SSE línea a línea. Al final salen los tokens de entrada, los de salida y el coste, y en `uso.csv` hay una fila nueva con los tokens exactos que devuelve la API."

### Paso 2 · NEXO con cometas (1 min) · *Edge*

1. Telescopio → **Cometas 2**. Cierra el panel.
2. Escribe *"¿Qué diferencia hay entre el muestreo top-k y el top-p?"* y pulsa **Lanzar**.

> "He inyectado dos errores 429. Cada cometa es un reintento de `tenacity`: espera 1 s y luego 2 s. Al tercer intento entra la respuesta y cada fragmento enciende una estrella. Abajo a la derecha, el catálogo comprueba que el CSV cuadra con la fórmula."

3. Vuelve a poner **Cometas 0**.

*(Opcional, 15 s: en el Telescopio pon `max_tokens` a 0. Los puntos junto a la caja se ponen en rojo y, si lanzas, la estrella no nace: `validar()` la ha parado sin llamar a la API. Vuelve a ponerlo en 1024.)*

### Paso 3 · Conversación por voz (1 min 30 s)

1. Pulsa el **micrófono**. Al hablar se levanta polvo dorado.
2. Di: *"Hola NEXO, explícame qué es un token como si tuviera diez años."*

> "Mientras habla, mirad la constelación: la palabra que dice brilla y lo que ya ha dicho se queda dorado."

3. Cuando conteste, pregúntale algo que dé una respuesta larga, por ejemplo: *"¿Y por qué los modelos cuentan tokens y no palabras?"*
4. **Interrúmpele** a mitad: *"Espera, ponme un ejemplo con una palabra concreta."*

> "Se ha callado al momento. En la carta, lo que no llegó a decir sale en gris: no entra en el historial, así que responde a lo que le acabo de pedir."

5. Di **"adiós"** para terminar.

### Paso 4 · Mapa de ideas y memoria (45 s)

1. Pulsa la constelación del token en el catálogo: se iluminan sus **hilos**, con la palabra que las une, y en la carta aparecen como botones.

> "Los hilos se calculan en el navegador comparando el vocabulario de las respuestas, con TF-IDF y similitud del coseno. No llaman a la API."

2. Pulsa **F5**.

> "Y al recargar, todo sigue ahí: la sesión se guarda en el navegador."

---

## 8. Conclusiones (45 s)

> "Me llevo tres cosas. La primera, robustez antes que magia: validar bien y reintentar solo lo que tiene arreglo es la mitad del trabajo con un LLM. La segunda, medir de verdad: tokens exactos de la API y no palabras contadas; así descubrí que 150 `max_tokens` cortaban a Opus. Y la tercera, que la interfaz cambia la experiencia: con streaming y voz, un segundo de espera deja de notarse y se convierte en una conversación. Todo está en GitHub con un README que explica cómo ejecutarlo. ¿Preguntas?"

---

## Demo automática (todos los casos, sin gastar)

`web/demo.mjs` abre Edge y recorre, con rótulos explicativos sobre el cielo, todo lo que puede pasar, en el cielo simulado (0 €):

1. Bienvenida (pasa a cielo simulado)
2. Mapa de ideas: hilos entre constelaciones
3. Respuesta normal: estrellas, lectura en voz alta, tokens y coste
4. Dos errores 429: cometas y reintento con éxito
5. Cinco errores 429: se agotan los intentos y la estrella colapsa
6. `max_tokens = 0`: `validar()` la para y la estrella no nace
7. `max_tokens = 24`: respuesta cortada y constelación abierta
8. Recarga: la sesión se guarda
9. Pasa a la API real y te deja el micrófono para la conversación en directo

```
python servidor.py              (en una terminal)
cd web
npm run demo -- --pasos         avanza con Enter: tú controlas el ritmo
npm run demo                    avanza sola (unos 3 min con la voz)
```

**Cómo usarla en la presentación:** sustituye los pasos 2 y 4 de la demo en vivo con `--pasos`: pulsas Enter, comentas lo que se ve y sigues. Al terminar, el navegador queda abierto y en modo real, listo para el paso 3 (voz). También sirve como **plan B completo** si falla la red: todo es simulado.

## Plan B

| Si falla… | Haz esto |
|---|---|
| **Internet o la API** (sin saldo, error 400…) | Telescopio → Cielo **Simulado**. Estrellas, cometas y validación funcionan igual y cuestan 0 €. Aprovecha: *"y aquí se ve por qué un 400 no se reintenta"*. |
| **El micrófono** (no reconoce nada) | Mira que Windows no lo tenga silenciado. Si no hay tiempo, escribe las preguntas: la lectura en voz alta sigue funcionando. |
| **Se interrumpe solo** por el eco de los altavoces | Baja el volumen o usa auriculares. Para cortarle a mano, pulsa el micrófono. |
| **Vas mal de tiempo** | Sáltate el paso opcional y el paso 1 de la demo: `main.py` ya está explicado en la diapositiva 2. |

## Si preguntan…

- **¿Por qué `temperature` no se envía?** Se valida (de 0 a 2), pero los modelos actuales de Claude responden con un error 400 si llega ese parámetro.
- **¿La voz cuesta dinero?** No. El reconocimiento y la lectura los hace el navegador; solo cuesta cada respuesta de Claude, como siempre.
- **¿Cómo sabe que le interrumpes y no es su eco?** Compara lo que oye con lo que está diciendo: si oye al menos dos palabras que no están en su respuesta, o una orden como «espera», es el usuario.
- **¿Por qué Haiku al conversar?** Opus razona antes de contestar y tarda más; en una conversación esa pausa se nota. Haiku responde en torno a un segundo y es más barato.
- **¿Qué son las constelaciones de ejemplo?** Respuestas escritas de antemano para que el cielo no empiece vacío. No pasan por la API ni cuentan en el coste, y no se envían en el historial.
