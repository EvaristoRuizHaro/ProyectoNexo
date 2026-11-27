// Las conversaciones se guardan en el navegador (localStorage). Cada una es un cielo con sus
// constelaciones; al recargar se vuelve a la última que estaba abierta.
// Si nunca se ha guardado nada, se empieza con un cielo de ejemplo con preguntas del Tema 2.
import { azar, hash, nombrar, siguienteEstrella, zona } from "./constelacion.js";

const CLAVE = "nexo-conversaciones-v1";
const CLAVE_ANTIGUA = "nexo-sesion-v1"; // versión con una sola sesión: se migra
const TERMINADAS = new Set(["completa", "interrumpida", "error", "bloqueada"]);

const id = () => `cv${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function nuevaConversacion(constelaciones = [], titulo = null) {
  const ahora = Date.now();
  return { id: id(), titulo, creada: ahora, actualizada: ahora, constelaciones };
}

// Solo se guardan las constelaciones terminadas, sin marcas de la sesión en curso.
export const paraGuardar = (constelaciones) =>
  constelaciones.filter((c) => TERMINADAS.has(c.estado)).map(({ restaurada, ...c }) => c);

// Al abrir una conversación guardada no se repiten animaciones como los cometas.
export const paraAbrir = (conversacion) => conversacion.constelaciones.map((c) => ({ ...c, restaurada: true }));

// { activa: id, lista: [conversación, …] }
export function cargarConversaciones() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE));
    if (guardado?.lista?.length) {
      const activa = guardado.lista.some((c) => c.id === guardado.activa) ? guardado.activa : guardado.lista[0].id;
      return conPreparadas({ activa, lista: guardado.lista });
    }
  } catch { /* datos dañados: se empieza de nuevo */ }

  let primera;
  try {
    const antigua = JSON.parse(localStorage.getItem(CLAVE_ANTIGUA));
    if (Array.isArray(antigua)) primera = nuevaConversacion(antigua);
  } catch { /* nada que migrar */ }
  primera ??= nuevaConversacion(cieloDeEjemplo(), "Cielo de ejemplo");
  return conPreparadas({ activa: primera.id, lista: [primera] });
}

// Las conversaciones preparadas se añaden una sola vez: si luego borras alguna, no vuelve.
const CLAVE_PREPARADAS = "nexo-preparadas-v1";
function conPreparadas(estado) {
  try {
    if (localStorage.getItem(CLAVE_PREPARADAS)) return estado;
    localStorage.setItem(CLAVE_PREPARADAS, "1");
  } catch { return estado; }
  const ahora = Date.now();
  const nuevas = PREPARADAS
    .filter(({ id }) => !estado.lista.some((c) => c.id === id))
    .map(({ id, titulo, preguntas }, k) => ({
      id, titulo, creada: ahora - (k + 1) * 3_600_000, actualizada: ahora - (k + 1) * 3_600_000,
      constelaciones: preguntas.map((par, n) => constelacionDeEjemplo(par, n, id)),
    }));
  return { ...estado, lista: [...estado.lista, ...nuevas] };
}

// Si NEXO está abierto en varias pestañas, cada una se entera de lo que guardan las demás.
export function escucharOtrasPestanas(alCambiar) {
  const f = (e) => {
    if (e.key !== CLAVE || !e.newValue) return;
    try { alCambiar(JSON.parse(e.newValue)); } catch { /* ignorado */ }
  };
  window.addEventListener("storage", f);
  return () => window.removeEventListener("storage", f);
}

// Ajustes del telescopio (cielo, modelo, cometas, max_tokens…): también sobreviven a F5.
const CLAVE_AJUSTES = "nexo-ajustes-v1";
export function leerAjustes() {
  try { return JSON.parse(localStorage.getItem(CLAVE_AJUSTES)) ?? {}; } catch { return {}; }
}
export function guardarAjustes(ajustes) {
  try { localStorage.setItem(CLAVE_AJUSTES, JSON.stringify(ajustes)); } catch { /* sin espacio */ }
}

export function guardarConversaciones(estado) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(estado));
    localStorage.removeItem(CLAVE_ANTIGUA);
  } catch { /* sin espacio: no pasa nada */ }
}

// Nombre para mostrar: el que le pusiste o, si no, la primera pregunta.
export function tituloDe(conversacion) {
  if (conversacion.titulo) return conversacion.titulo;
  const primera = conversacion.constelaciones.find((c) => !c.ejemplo);
  if (primera) return primera.pregunta.length > 48 ? `${primera.pregunta.slice(0, 47)}…` : primera.pregunta;
  return conversacion.constelaciones.length ? "Cielo de ejemplo" : "Conversación nueva";
}

// Respuestas escritas a mano con el mismo estilo que pide el sistema (2-3 frases, sin Markdown).
// No pasan por la API ni se apuntan en uso.csv.
const EJEMPLOS = [
  ["¿Qué es un modelo de lenguaje grande?",
    "Un modelo de lenguaje grande es una red neuronal entrenada con enormes cantidades de texto para predecir el siguiente token de una secuencia. Repitiendo esa predicción puede redactar, resumir, traducir o responder preguntas. Su tamaño, con miles de millones de parámetros, es lo que le da esa capacidad."],
  ["¿Qué es un token en un LLM?",
    "Un token es la unidad mínima de texto con la que trabaja un modelo de lenguaje: una palabra, un trozo de palabra o un signo. El modelo lee y genera el texto token a token, y el coste y los límites de la API, como max_tokens, también se cuentan en tokens."],
  ["¿Qué es una red neuronal?",
    "Una red neuronal es un modelo formado por capas de neuronas artificiales conectadas, cada una con pesos que se ajustan durante el entrenamiento. Aprende patrones a partir de ejemplos y es la base de los modelos de lenguaje actuales."],
  ["¿Qué es una alucinación en un modelo de IA?",
    "Una alucinación es una respuesta que el modelo de lenguaje da con total seguridad pero que es falsa o inventada. Ocurre porque el modelo predice el texto más probable sin comprobar los hechos, así que conviene revisar lo que dice."],
  ["¿Qué es un sistema experto?",
    "Un sistema experto es un programa que imita el razonamiento de un especialista con una base de conocimiento y reglas del tipo «si pasa esto, entonces aquello». No aprende por sí mismo: cada regla la escribe una persona, como en el ModeloReglas de este proyecto."],
];

// Trocea la respuesta como lo haría el streaming (de 2 a 5 palabras) y dibuja su constelación.
function constelacionDeEjemplo([pregunta, respuesta], n, prefijo = "ejemplo") {
  const id = `${prefijo}-${n + 1}`;
  const r = azar(hash(pregunta + id));
  const centro = zona(n);
  const geo = { centro, r, angulo: r() * Math.PI * 2, estrellas: [{ ...centro, radio: 3.6 }] };
  const palabras = respuesta.split(/(?<=\s)/);
  const estrellas = [{ ...centro, radio: 3.6 }];
  let t = 600;
  for (let i = 0; i < palabras.length;) {
    const cuantas = 2 + Math.floor(r() * 4);
    const texto = palabras.slice(i, i + cuantas).join("");
    i += cuantas;
    t += 40 + r() * 90;
    estrellas.push({ ...siguienteEstrella(geo, texto.length), texto, t: Math.round(t) });
  }
  return {
    id, numero: n + 1, pregunta, nombre: nombrar(pregunta), modelo: "claude-haiku-5-5",
    estado: "completa", ...(prefijo === "ejemplo" ? { ejemplo: true } : { preparada: true }),
    estrellas, reintentos: [], texto: respuesta,
  };
}

export function cieloDeEjemplo() {
  return EJEMPLOS.map((par, n) => constelacionDeEjemplo(par, n));
}

// Tres conversaciones ya hechas, escritas a mano con el estilo de NEXO. A diferencia del cielo
// de ejemplo, sí forman parte del historial: si sigues preguntando, Claude las tiene en cuenta.
const PREPARADAS = [
  {
    id: "cv-preparada-fundamentos", titulo: "Fundamentos de la IA",
    preguntas: [
      ["¿Qué diferencia hay entre la inteligencia artificial y el aprendizaje automático?",
        "La inteligencia artificial es el campo general que busca que las máquinas hagan tareas que requieren inteligencia. El aprendizaje automático es una de sus ramas: en lugar de programar las reglas a mano, el sistema las aprende a partir de datos. Toda técnica de aprendizaje automático es IA, pero no toda IA aprende de datos."],
      ["¿Y qué es el aprendizaje supervisado?",
        "Es aprender a partir de ejemplos ya etiquetados, por ejemplo correos marcados como spam o no spam. El modelo compara sus predicciones con las etiquetas correctas y ajusta sus parámetros para equivocarse menos. Cuando termina, puede clasificar ejemplos nuevos que nunca ha visto."],
      ["¿En qué se diferencia de un sistema experto?",
        "Un sistema experto no aprende de datos: sus reglas si-entonces las escriben especialistas humanos y un motor de inferencia las aplica. Es transparente y fácil de explicar, pero solo sabe lo que se le ha escrito. El aprendizaje supervisado descubre las reglas por sí mismo, aunque cueste más explicar por qué decide algo."],
      ["¿Dónde encaja entonces un agente inteligente?",
        "Un agente inteligente es cualquier sistema que percibe su entorno, decide y actúa para cumplir un objetivo. Por dentro puede usar reglas, como un sistema experto, o un modelo aprendido. Un robot aspirador o un asistente que reserva citas son agentes inteligentes."],
    ],
  },
  {
    id: "cv-preparada-llm", titulo: "Cómo funciona un LLM",
    preguntas: [
      ["¿Qué es un token en un LLM?",
        "Un token es el trozo mínimo de texto con el que trabaja un modelo de lenguaje: una palabra corta, parte de una palabra larga o un signo. La palabra inteligencia, por ejemplo, puede dividirse en varios tokens. Los modelos leen, generan y cobran por tokens, no por palabras."],
      ["¿Qué es la ventana de contexto?",
        "Es la cantidad máxima de tokens que el modelo puede tener en cuenta a la vez: tu pregunta, el historial de la conversación y su propia respuesta. Lo que queda fuera de la ventana, el modelo simplemente no lo ve. Por eso en conversaciones muy largas puede olvidar lo que se dijo al principio."],
      ["¿Para qué sirve el parámetro max_tokens?",
        "Marca cuántos tokens puede generar como máximo en la respuesta. Si la respuesta no cabe, el modelo se detiene y la API lo indica con stop_reason igual a max_tokens. Sirve para controlar el coste y la longitud, pero un valor demasiado bajo deja las respuestas cortadas."],
      ["¿Por qué a veces un LLM se inventa cosas?",
        "Porque genera el texto más probable según lo que aprendió, no consulta una base de datos de hechos. Si no tiene la información, puede producir una respuesta que suena convincente pero es falsa: eso se llama alucinación. Se reduce dándole fuentes fiables en el contexto y pidiéndole que diga cuándo no lo sabe."],
    ],
  },
  {
    id: "cv-preparada-empresa", titulo: "La IA en la empresa",
    preguntas: [
      ["¿Cómo mejora la IA la eficiencia operativa de una empresa?",
        "Automatiza tareas repetitivas como clasificar correos, extraer datos de facturas o responder preguntas frecuentes. Así reduce errores y deja a las personas el trabajo que requiere criterio. También acelera las decisiones al resumir información que antes llevaba horas revisar."],
      ["¿Qué riesgos tiene usar un LLM con clientes?",
        "Puede dar información incorrecta con mucha seguridad, filtrar datos si no se controla qué le llega y reproducir sesgos de sus datos de entrenamiento. Además su coste crece con cada token. Por eso conviene validar las peticiones, revisar lo que responde en los casos delicados y registrar el uso."],
      ["¿Cómo controlo lo que me cuesta?",
        "Registrando los tokens de cada llamada, como hace este proyecto en uso.csv, y calculando el coste con la tarifa del modelo. Ayuda limitar max_tokens, usar un modelo más pequeño y barato para las tareas sencillas y reservar el grande para lo difícil. Medir con los tokens reales de la API evita sorpresas en la factura."],
      ["¿Y cuándo me basta con un modelo de reglas?",
        "Cuando las preguntas son pocas, previsibles y las respuestas no cambian, como el horario de una tienda o los pasos para devolver un pedido. Las reglas son instantáneas, gratis y nunca se inventan nada. En cuanto las preguntas se vuelven variadas o hay que entender matices, hace falta un LLM."],
    ],
  },
];
