// Demo automática de NEXO: abre Edge y recorre todo lo que puede pasar, con rótulos
// en pantalla para el público. Usa el cielo simulado, así que no gasta nada.
//
//   python servidor.py          (en otra terminal)
//   cd web
//   npm run demo                avanza sola
//   npm run demo -- --pasos     avanza al pulsar Enter en la terminal
//
// Necesita Microsoft Edge (o Chrome) instalado; no descarga ningún navegador.
// Para probarla sin ventana: NEXO_HEADLESS=1 y NEXO_CAPTURAS=<carpeta> (una captura por paso).
import readline from "node:readline/promises";
import { chromium } from "playwright-core";

const URL = process.env.NEXO_URL ?? "http://localhost:8000";
const PASO_A_PASO = process.argv.includes("--pasos");
const LECTURA = 3500; // ms para leer cada rótulo antes de actuar
const HEADLESS = process.env.NEXO_HEADLESS === "1";
const CAPTURAS = process.env.NEXO_CAPTURAS;

// ---- Comprobaciones previas -------------------------------------------------
try {
  const r = await fetch(`${URL}/api/estado`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
} catch {
  console.error(`No responde ${URL}. Arranca antes el servidor:  python servidor.py`);
  process.exit(1);
}

async function abrirNavegador() {
  for (const channel of ["msedge", "chrome"]) {
    try {
      return await chromium.launch({ channel, headless: HEADLESS, args: ["--start-maximized"] });
    } catch { /* se prueba el siguiente */ }
  }
  console.error("No encuentro Microsoft Edge ni Google Chrome instalados.");
  process.exit(1);
}

const navegador = await abrirNavegador();
// Perfil limpio: empieza siempre con el cielo de ejemplo.
const contexto = await navegador.newContext({ viewport: HEADLESS ? { width: 1600, height: 900 } : null });
const pagina = await contexto.newPage();
const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
navegador.on("disconnected", () => process.exit(0));

const espera = (ms) => pagina.waitForTimeout(ms);
const telescopio = () => pagina.locator(".panel-telescopio");
const pasos = [];
const paso = (titulo, texto, accion) => pasos.push({ titulo, texto, accion });

// ---- Rótulos para el público --------------------------------------------------
async function prepararRotulos() {
  await pagina.addStyleTag({ content: `
    #demo-rotulo {
      position: fixed; z-index: 50; pointer-events: none; box-sizing: border-box;
      padding: 14px 22px 16px; background: rgba(7, 10, 22, 0.9); border-bottom: 1px solid rgba(243, 201, 105, 0.35);
      backdrop-filter: blur(6px); font-family: "Segoe UI", system-ui, sans-serif;
    }
    #demo-rotulo small { display: block; font: 11px "Cascadia Code", Consolas, monospace; letter-spacing: 0.16em; color: #f3c969; }
    #demo-rotulo b { display: block; margin: 4px 0 2px; font: 400 24px "Palatino Linotype", Palatino, Georgia, serif; color: #fff8e7; }
    #demo-rotulo p { margin: 0; font-size: 15px; line-height: 1.45; color: #c9cde0; max-width: 980px; }
    #demo-rotulo.nuevo { animation: demo-entra 0.5s ease-out; }
    @keyframes demo-entra { from { opacity: 0; transform: translateY(-8px); } }
  ` });
}

let ultimoRotulo = null;
async function rotulo(n, total, titulo, texto) {
  ultimoRotulo = [n, total, titulo, texto];
  await pagina.evaluate(({ n, total, titulo, texto }) => {
    let el = document.getElementById("demo-rotulo");
    if (!el) { el = document.createElement("div"); el.id = "demo-rotulo"; document.body.appendChild(el); }
    const cielo = document.querySelector(".cielo-marco")?.getBoundingClientRect();
    if (cielo) Object.assign(el.style, { top: `${cielo.top}px`, left: `${cielo.left}px`, width: `${cielo.width}px` });
    el.innerHTML = `<small>DEMO · ${n} DE ${total}</small><b></b><p></p>`;
    el.querySelector("b").textContent = titulo;
    el.querySelector("p").textContent = texto;
    el.classList.remove("nuevo"); void el.offsetWidth; el.classList.add("nuevo");
  }, { n, total, titulo, texto });
}

// ---- Acciones sobre la interfaz ---------------------------------------------
async function abrirTelescopio() {
  if (!(await telescopio().isVisible())) await pagina.getByRole("button", { name: "Telescopio" }).click();
  await espera(300);
}
async function cerrarTelescopio() {
  if (await telescopio().isVisible()) await pagina.keyboard.press("Escape");
}
async function opcion(nombre) {
  await abrirTelescopio();
  await telescopio().getByRole("button", { name: nombre, exact: true }).click();
  await espera(500);
}
// Los <input type="range"> no se rellenan con fill(): se cambia el valor como lo haría React.
async function maxTokens(valor) {
  await abrirTelescopio();
  await telescopio().locator('input[type="range"]').first().evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, valor);
  await espera(600);
}

const contar = () => pagina.locator(".indice li").count();

// Lanza una pregunta y espera a que termine la respuesta y su lectura en voz alta.
async function preguntar(texto) {
  await cerrarTelescopio();
  const antes = await contar();
  await pagina.getByLabel("Tu pregunta").fill("");
  await pagina.getByLabel("Tu pregunta").pressSequentially(texto, { delay: 35 });
  await espera(500);
  await pagina.getByRole("button", { name: /Lanzar/ }).click();
  await pagina.waitForFunction((n) => document.querySelectorAll(".indice li").length > n, antes);
  await pagina.waitForFunction(
    () => !document.querySelector(".constelacion.gestando, .constelacion.brillando, .lectura"),
    null, { timeout: 90_000, polling: 250 },
  );
  await espera(400);
  // Por si la voz aún no ha acabado de leer la última frase.
  await pagina.waitForFunction(() => !window.speechSynthesis?.speaking, null, { timeout: 60_000 }).catch(() => {});
}

async function seleccionar(nombre) {
  await pagina.locator(".indice button", { hasText: nombre }).first().click();
}

// ---- El guion de la demo -----------------------------------------------------
paso("Bienvenidos a NEXO",
  "Cada pregunta a Claude se convierte en una constelación. Esta demo usa el cielo simulado: el mismo código de validación, reintentos, streaming y registro, pero sin red ni coste.",
  async () => {
    await opcion("Simulado");
    await maxTokens(1024);
    await cerrarTelescopio();
  });

paso("Mapa de ideas",
  "Las constelaciones que hablan de lo mismo se unen con un hilo y la palabra que comparten. Se calcula en el navegador con TF-IDF, sin llamar a la API.",
  async () => {
    await seleccionar("MODELO LENGUAJE GRANDE");
    await espera(2500);
    await seleccionar("TOKEN LLM");
    await espera(2000);
  });

paso("Una respuesta normal",
  "Cada fragmento del streaming enciende una estrella. Mientras se lee en voz alta, la palabra que suena brilla y lo ya leído queda dorado. Al final: tokens, coste y su fila en el CSV.",
  () => preguntar("¿Qué es un agente inteligente?"));

paso("Errores 429: reintentos con éxito",
  "Inyecto dos errores 429. Cada cometa es un reintento de tenacity con espera exponencial (1 s, 2 s). Al tercer intento la respuesta llega bien.",
  async () => {
    await opcion("2");
    await preguntar("¿Cómo mejora la IA la eficiencia operativa de una empresa?");
  });

paso("Se agotan los 5 intentos",
  "Ahora cinco errores seguidos: tenacity espera 1, 2, 4 y 8 segundos y al quinto se rinde. La semilla colapsa en rojo y no se apunta nada en el CSV.",
  async () => {
    await opcion("5");
    await preguntar("¿Para qué sirve la función softmax?");
    await opcion("0");
    await cerrarTelescopio();
  });

paso("validar() detiene la petición",
  "Pongo max_tokens a 0. Los cuatro puntos junto a la caja son las reglas de validar(): uno se pone en rojo. La estrella no llega a nacer y no sale nada hacia la API.",
  async () => {
    await maxTokens(0);
    await espera(1500);
    await preguntar("¿Qué es una red neuronal?");
    await maxTokens(1024);
    await cerrarTelescopio();
  });

paso("Respuesta cortada por max_tokens",
  "Con max_tokens = 24 la respuesta no cabe: la API devuelve stop_reason = max_tokens y la constelación queda abierta, con la última arista discontinua.",
  async () => {
    await maxTokens(24);
    await preguntar("¿Qué es el aprendizaje automático?");
    await maxTokens(1024);
    await cerrarTelescopio();
  });

paso("La sesión se guarda",
  "Recargo la página: todas las constelaciones siguen ahí, porque la sesión se guarda en el navegador. El catálogo comprueba que el coste del CSV cuadra con la fórmula.",
  async () => {
    await pagina.reload();
    await pagina.waitForSelector(".indice li");
    await prepararRotulos();
    await rotulo(...ultimoRotulo); // la recarga borra el rótulo
    await espera(2500);
  });

paso("Y en directo: la conversación por voz",
  "Pulsa el micrófono y háblale: te responde en voz alta con Haiku, y puedes interrumpirle cuando quieras. Esto ya no lo hace el script: es tu turno.",
  async () => {
    await abrirTelescopio();
    const real = telescopio().getByRole("button", { name: "Real", exact: true });
    if (await real.isEnabled()) await real.click(); // sin clave en .env se queda en simulado
    await espera(500);
    await cerrarTelescopio();
  });

// ---- Ejecución --------------------------------------------------------------
await pagina.goto(URL);
await pagina.waitForSelector(".indice li");
await prepararRotulos();
console.log(PASO_A_PASO ? "Modo paso a paso: pulsa Enter para avanzar." : "Modo automático (usa --pasos para avanzar con Enter).");

try {
  for (const [i, p] of pasos.entries()) {
    if (PASO_A_PASO) await terminal.question(`\n[${i + 1}/${pasos.length}] ${p.titulo} — Enter para lanzar `);
    else console.log(`[${i + 1}/${pasos.length}] ${p.titulo}`);
    await rotulo(i + 1, pasos.length, p.titulo, p.texto);
    await espera(LECTURA);
    await p.accion();
    if (CAPTURAS) await pagina.screenshot({ path: `${CAPTURAS}/paso-${i + 1}.png` });
    if (!PASO_A_PASO) await espera(2500);
  }
} catch (e) {
  if (/has been closed/.test(e.message)) {
    console.log("\nSe ha cerrado el navegador: demo detenida.");
    process.exit(0);
  }
  throw e;
}

if (HEADLESS) {
  await navegador.close();
  process.exit(0);
}
console.log("\nDemo terminada. El navegador sigue abierto para seguir en directo; ciérralo o pulsa Enter para salir.");
await terminal.question("");
await navegador.close();
