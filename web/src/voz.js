// Voz en el navegador: escuchar (SpeechRecognition) y leer en alto (speechSynthesis).
// No pasa nada por la API de Claude: el reconocimiento y la síntesis los hace el navegador.

const Reconocimiento = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const puedeEscuchar = Boolean(Reconocimiento);
export const puedeHablar = typeof window !== "undefined" && "speechSynthesis" in window;

// Quita lo que no se debe pronunciar (restos de Markdown, enlaces, guiones bajos).
export function limpiarParaVoz(texto) {
  return texto
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*#>]/g, "")
    .replace(/_/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Lee la respuesta mientras llega: cada frase completa se pronuncia en cuanto aparece.
// `alLeer({ desde, hasta, pos })` avisa de qué parte de la respuesta se está diciendo
// (posiciones en el texto original); `alLeer(null)` cuando se calla.
export class Narrador {
  constructor() {
    this.alLeer = null;
    this.leido = 0; // caracteres de la respuesta que ya se han mandado a decir
    this.bufer = "";
    this.voz = null;
    this.generacion = 0;
    this.vivas = new Set(); // Chrome pierde el onend si la frase se libera de memoria
    this.esperas = [];
    if (!puedeHablar) return;
    this.elegirVoz();
    speechSynthesis.addEventListener("voiceschanged", () => this.elegirVoz());
  }

  elegirVoz() {
    const puntos = (v) => (v.lang === "es-ES" ? 2 : 0) + (/natural|online|google/i.test(v.name) ? 3 : 0);
    const voces = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("es"));
    this.voz = voces.sort((a, b) => puntos(b) - puntos(a))[0] ?? null;
  }

  // Añade un trozo del streaming y pronuncia las frases que ya estén completas.
  trozo(texto) {
    this.bufer += texto;
    const completo = this.bufer.match(/^[\s\S]*(?:[.!?…;:](?=\s)|\n)/);
    if (completo) {
      this.decir(completo[0]);
      this.bufer = this.bufer.slice(completo[0].length);
    }
  }

  // Pronuncia lo que quede y devuelve una promesa que se cumple al acabar de hablar.
  terminar() {
    this.decir(this.bufer);
    this.bufer = "";
    return this.alCallar();
  }

  // `deLaRespuesta = false` para avisos que no forman parte del texto de la respuesta.
  decir(texto, deLaRespuesta = true) {
    if (!puedeHablar) return;
    const gen = this.generacion;
    const base = this.leido;
    if (deLaRespuesta) this.leido += texto.length;

    // Frases sueltas: Chrome corta las locuciones de más de ~15 s.
    const tramos = [];
    const corte = /(?<=[.!?…;:])\s+|\n+/g;
    let inicio = 0;
    for (let m; (m = corte.exec(texto)); inicio = m.index + m[0].length) tramos.push([inicio, m.index]);
    tramos.push([inicio, texto.length]);

    for (const [a, b] of tramos) {
      const limpia = limpiarParaVoz(texto.slice(a, b));
      if (!/[\p{L}\p{N}]/u.test(limpia)) continue;
      const u = new SpeechSynthesisUtterance(limpia);
      u.lang = this.voz?.lang ?? "es-ES";
      if (this.voz) u.voice = this.voz;
      u.rate = 1.05;
      if (deLaRespuesta) {
        const desde = base + a;
        const hasta = base + b;
        const avisar = (pos) => { if (gen === this.generacion) this.alLeer?.({ desde, hasta, pos }); };
        u.onstart = () => avisar(desde);
        // Palabra a palabra cuando la voz lo permite (las de Microsoft sí; las de Google no).
        u.onboundary = (e) => {
          if (e.name && e.name !== "word") return;
          avisar(desde + Math.round((e.charIndex / limpia.length) * (hasta - desde)));
        };
      }
      u.onend = u.onerror = () => {
        this.vivas.delete(u);
        if (gen === this.generacion && this.vivas.size === 0) this.avisar();
      };
      this.vivas.add(u);
      speechSynthesis.speak(u);
    }
  }

  get hablando() {
    return this.vivas.size > 0;
  }

  alCallar() {
    return this.vivas.size === 0 ? Promise.resolve() : new Promise((r) => this.esperas.push(r));
  }

  avisar() {
    this.alLeer?.(null);
    const esperas = this.esperas;
    this.esperas = [];
    esperas.forEach((r) => r());
  }

  callar() {
    this.generacion++;
    this.leido = 0;
    this.bufer = "";
    this.vivas.clear();
    if (puedeHablar) speechSynthesis.cancel();
    this.avisar();
  }
}

// Volumen del micrófono (0–1) para dibujar la voz en el cielo. Si no hay permiso, se queda en 0.
export class Medidor {
  constructor() {
    this.contexto = null;
    this.flujo = null;
    this.analizador = null;
    this.muestras = null;
  }

  async abrir() {
    if (this.contexto || !navigator.mediaDevices?.getUserMedia) return;
    const contexto = new AudioContext(); // se crea dentro del clic, como exige el navegador
    this.contexto = contexto;
    try {
      const flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (this.contexto !== contexto) { flujo.getTracks().forEach((p) => p.stop()); return; } // se cerró mientras tanto
      this.flujo = flujo;
      this.analizador = contexto.createAnalyser();
      this.analizador.fftSize = 512;
      this.muestras = new Float32Array(this.analizador.fftSize);
      contexto.createMediaStreamSource(flujo).connect(this.analizador);
    } catch {
      this.cerrar();
    }
  }

  nivel() {
    if (!this.analizador) return 0;
    this.analizador.getFloatTimeDomainData(this.muestras);
    let suma = 0;
    for (const v of this.muestras) suma += v * v;
    return Math.min(1, Math.sqrt(suma / this.muestras.length) * 6);
  }

  cerrar() {
    this.flujo?.getTracks().forEach((p) => p.stop());
    this.contexto?.close().catch(() => {});
    this.contexto = this.flujo = this.analizador = null;
  }
}

// Palabras normalizadas (sin tildes ni signos) para comparar lo oído con lo dicho.
export function palabras(texto) {
  return texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
}

const ORDENES = new Set(["para", "calla", "espera", "stop", "basta", "oye", "perdona"]);

// ¿Lo que oye el micrófono mientras Claude habla es el usuario o el eco de los altavoces?
// Es el usuario si dice una orden («espera») o al menos dos palabras que no están en la respuesta.
export function esInterrupcion(oido, respuesta) {
  const dichas = palabras(oido);
  if (dichas.length === 1) return ORDENES.has(dichas[0]);
  const eco = new Set(palabras(respuesta));
  const ajenas = dichas.filter((p) => !eco.has(p));
  return ajenas.length >= 2 && ajenas.length / dichas.length >= 0.5;
}

// Quita del principio de lo oído las palabras que eran eco de la respuesta.
export function sinEco(oido, respuesta) {
  const eco = new Set(palabras(respuesta));
  const trozos = oido.trim().split(/\s+/);
  let i = 0;
  while (i < trozos.length - 1 && palabras(trozos[i]).every((p) => eco.has(p))) i++;
  return trozos.slice(i).join(" ");
}

// Escucha una intervención: termina sola cuando dejas de hablar.
export class Oyente {
  constructor({ alParcial, alTerminar }) {
    this.alParcial = alParcial;
    this.alTerminar = alTerminar;
    this.rec = null;
  }

  get activo() {
    return this.rec !== null;
  }

  escuchar() {
    if (!puedeEscuchar || this.rec) return;
    const rec = new Reconocimiento();
    rec.lang = "es-ES";
    rec.interimResults = true;
    rec.continuous = false;
    let texto = "";
    let error = null;
    rec.onresult = (e) => {
      texto = Array.from(e.results, (r) => r[0].transcript).join("");
      this.alParcial(texto);
    };
    rec.onerror = (e) => { error = e.error; };
    rec.onend = () => {
      if (this.rec === rec) this.rec = null;
      this.alTerminar(texto.trim(), error);
    };
    this.rec = rec;
    rec.start();
  }

  // Corta la escucha sin avisar: quien la para ya sabe lo que hace.
  parar() {
    const rec = this.rec;
    this.rec = null;
    if (!rec) return;
    rec.onresult = rec.onerror = rec.onend = null;
    rec.abort();
  }
}
