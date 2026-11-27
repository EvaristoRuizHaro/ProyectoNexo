// Mapa de ideas: une con un hilo las constelaciones que hablan de lo mismo.
// Se calcula en el navegador (TF-IDF + similitud del coseno), sin llamar a la API.

const VACIAS = new Set(`
a al algo algun alguna alguno ante antes asi aun cada como con contra cual cuales cuando de del desde donde
dos e el ella ellas ello ellos en entre era es esa ese eso esta este esto estos estas fue ha han hace hacen
hacer hay la las le les lo los mas me mi mientras muy mucho mucha muchos muchas ni no nos o otra otro otros
para pero poco por porque puede pueden que quien se sea segun ser si sin sino sobre son su sus tambien tan
tanto te tiene tienen todo toda todos todas tu un una uno unos unas y ya yo cosa cosas forma manera vez
decir dice dime explica significa sirve diferencia hay entre usar uso gracias asi ademas tipo ejemplo
`.split(/\s+/).filter(Boolean));

const normal = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Raíz tosca pero suficiente en español: «neuronales» y «neuronal» → «neuron».
const raiz = (p) => (p.length > 6 ? p.slice(0, 6) : p.replace(/(es|s)$/, ""));

function terminos(texto) {
  const cuenta = new Map();
  const forma = new Map(); // la palabra tal cual, para el rótulo del hilo
  for (const original of texto.match(/[\p{L}\p{N}_]+/gu) ?? []) {
    const p = normal(original);
    if (p.length < 4 || VACIAS.has(p) || /^\d+$/.test(p)) continue;
    const r = raiz(p);
    cuenta.set(r, (cuenta.get(r) ?? 0) + 1);
    if (!forma.has(r) || original.length < forma.get(r).length) forma.set(r, original.toLowerCase());
  }
  return { cuenta, forma };
}

// Devuelve [{ a, b, fuerza, palabra }]: cada constelación se une como mucho con sus 2 más parecidas.
export function conexiones(constelaciones, { umbral = 0.07, porConstelacion = 3 } = {}) {
  const docs = constelaciones.map((c) => terminos(`${c.pregunta} ${c.pregunta} ${c.texto}`)); // la pregunta pesa doble
  const df = new Map();
  for (const d of docs) for (const r of d.cuenta.keys()) df.set(r, (df.get(r) ?? 0) + 1);
  const n = docs.length;
  const vectores = docs.map((d) => {
    const v = new Map();
    let norma = 0;
    for (const [r, f] of d.cuenta) {
      const peso = (1 + Math.log(f)) * Math.log(1 + n / df.get(r));
      v.set(r, peso);
      norma += peso * peso;
    }
    return { v, norma: Math.sqrt(norma) || 1 };
  });

  const pares = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let producto = 0;
      let mejor = null;
      for (const [r, p] of vectores[i].v) {
        const q = vectores[j].v.get(r);
        if (!q) continue;
        producto += p * q;
        if (!mejor || Math.min(p, q) > mejor.peso) mejor = { r, peso: Math.min(p, q) };
      }
      const fuerza = producto / (vectores[i].norma * vectores[j].norma);
      if (fuerza >= umbral && mejor) pares.push({ i, j, fuerza, palabra: docs[i].forma.get(mejor.r) });
    }
  }

  // Solo los hilos más fuertes de cada constelación, para que el cielo no se enrede.
  pares.sort((x, y) => y.fuerza - x.fuerza);
  const usados = new Array(n).fill(0);
  const elegidos = [];
  for (const p of pares) {
    if (usados[p.i] >= porConstelacion || usados[p.j] >= porConstelacion) continue;
    usados[p.i]++;
    usados[p.j]++;
    elegidos.push({ a: constelaciones[p.i].id, b: constelaciones[p.j].id, fuerza: p.fuerza, palabra: p.palabra });
  }
  return elegidos;
}
