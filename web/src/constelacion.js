// Geometría de las constelaciones: cada fragmento del stream es una estrella.

export const ANCHO = 1200;
export const ALTO = 800;
const RADIO = 120; // cada constelación crece dentro de este círculo

// Zonas del cielo donde nacen las constelaciones, en orden.
const ZONAS = [
  [600, 380], [280, 230], [920, 220], [300, 580], [900, 590],
  // Las siguientes, primero en los huecos que dejan las cinco primeras.
  [1060, 410], [140, 400], [600, 140], [600, 660],
  [150, 120], [1050, 120], [150, 690], [1050, 690],
];

export function zona(n) {
  const [x, y] = ZONAS[n % ZONAS.length];
  const vuelta = Math.floor(n / ZONAS.length);
  return { x: x + vuelta * 37, y: y + vuelta * 23 };
}

// Generador pseudoaleatorio con semilla (mulberry32): misma pregunta, misma forma.
export function azar(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(texto) {
  let h = 2166136261;
  for (const c of texto) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}

// Coloca la siguiente estrella: un paseo que gira poco a poco y a veces se ramifica.
export function siguienteEstrella(geo, largo) {
  const { estrellas, centro, r } = geo;
  let desde = estrellas.length - 1;
  if (estrellas.length > 3 && r() < 0.17) desde = Math.floor(r() * estrellas.length);
  const origen = estrellas[desde];

  geo.angulo += (r() - 0.5) * 2.1;
  const paso = 17 + r() * 20;
  let x = origen.x + Math.cos(geo.angulo) * paso;
  let y = origen.y + Math.sin(geo.angulo) * paso;

  // Si se sale del círculo, gira hacia el centro.
  if (Math.hypot(x - centro.x, y - centro.y) > RADIO) {
    geo.angulo = Math.atan2(centro.y - origen.y, centro.x - origen.x) + (r() - 0.5);
    x = origen.x + Math.cos(geo.angulo) * paso;
    y = origen.y + Math.sin(geo.angulo) * paso;
  }
  const estrella = { x, y, radio: 1.1 + Math.min(2.6, largo / 7), desde };
  estrellas.push(estrella);
  return estrella;
}

// Qué parte de la respuesta ocupa cada estrella: [inicio, fin) en el texto completo.
export function tramos(fragmentos) {
  let inicio = 0;
  return fragmentos.map((e) => [inicio, (inicio += e.texto.length)]);
}

// Cómo va la lectura en voz alta respecto a una estrella:
// «palabra» = la que suena ahora, «diciendo» = está en la frase actual, «leida» = ya sonó.
export function claseLectura([a, b], lectura) {
  if (!lectura) return "";
  if (a <= lectura.pos && lectura.pos < b) return "palabra diciendo";
  const clases = [];
  if (b <= lectura.pos) clases.push("leida");
  if (a < lectura.hasta && b > lectura.desde) clases.push("diciendo");
  return clases.join(" ");
}

const VACIAS = new Set(
  "qué que es son un una unos unas el la los las lo de del en y o a al hay entre cómo como para sirve se por con su sus mi tu me te le les cuál cual cuáles quién quién dónde donde cuándo cuando significa explica dime".split(" "),
);

// Nombre de la constelación a partir de la pregunta: «SISTEMA EXPERTO».
export function nombrar(pregunta) {
  const palabras = pregunta
    .replace(/[¿?¡!.,;:()«»"]/g, " ")
    .split(/\s+/)
    .filter((p) => p && !VACIAS.has(p.toLowerCase()));
  return (palabras.slice(0, 3).join(" ") || "SIN NOMBRE").toUpperCase();
}

// Numeración romana para el catálogo: Nº IV.
export function romano(n) {
  const t = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let s = "";
  for (const [v, l] of t) while (n >= v) { s += l; n -= v; }
  return s;
}
