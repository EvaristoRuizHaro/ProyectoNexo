import { useCallback, useEffect, useRef, useState } from "react";
import { PeticionBloqueada, enviarChat, obtenerEstado, obtenerUso } from "./api.js";
import Cielo from "./Cielo.jsx";
import { azar, hash, nombrar, romano, siguienteEstrella, zona } from "./constelacion.js";

const NOMBRES = { "claude-opus-5-5": "Opus 5.5", "claude-haiku-5-5": "Haiku 5.5" };
const ESFUERZOS = { low: "Bajo", medium: "Medio", high: "Alto" };
const euros = (n, d = 5) => `${n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d })} €`;
const seg = (ms) => `${(ms / 1000).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;

// Las mismas reglas que validar() en dominio/modelos.py.
function comprobar(mensajes, maxTokens, temperature) {
  return [
    { regla: "Mensaje no vacío", ok: mensajes.every((m) => m.content.trim() !== "") },
    { regla: "Empieza por user y los roles se alternan",
      ok: mensajes[0]?.role === "user" && mensajes.every((m, i) => i === 0 || m.role !== mensajes[i - 1].role) },
    { regla: `max_tokens > 0 (ahora ${maxTokens})`, ok: Number.isInteger(maxTokens) && maxTokens > 0 },
    { regla: `0 ≤ temperature ≤ 2 (ahora ${temperature.toFixed(1)})`, ok: temperature >= 0 && temperature <= 2 },
  ];
}

export default function App() {
  const [estado, setEstado] = useState(null);
  const [fallo, setFallo] = useState(null);
  const [constelaciones, setConstelaciones] = useState([]);
  const [seleccion, setSeleccion] = useState(null);
  const [resaltada, setResaltada] = useState(null);
  const [borrador, setBorrador] = useState("");
  const [telescopio, setTelescopio] = useState(false);
  const [modelo, setModelo] = useState("claude-opus-5-5");
  const [effort, setEffort] = useState("low");
  const [maxTokens, setMaxTokens] = useState(1024);
  const [temperature, setTemperature] = useState(0.7);
  const [caos, setCaos] = useState(0);
  const [simulado, setSimulado] = useState(true);
  const [uso, setUso] = useState(null);
  const geometrias = useRef({});
  const entradaRef = useRef(null);

  const refrescarUso = useCallback(() => obtenerUso(simulado).then(setUso), [simulado]);
  useEffect(() => {
    obtenerEstado().then((e) => { setEstado(e); setSimulado(!e.clave); }).catch((e) => setFallo(e.message));
  }, []);
  useEffect(() => { if (estado) refrescarUso(); }, [estado, refrescarUso]);
  useEffect(() => {
    if (!telescopio) return;
    const cerrar = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !e.target.closest(".panel-telescopio, .boton-telescopio")) setTelescopio(false);
    };
    document.addEventListener("keydown", cerrar);
    document.addEventListener("pointerdown", cerrar);
    return () => { document.removeEventListener("keydown", cerrar); document.removeEventListener("pointerdown", cerrar); };
  }, [telescopio]);

  const enCurso = constelaciones.some((c) => c.estado === "gestando" || c.estado === "brillando");

  // Historial: solo las preguntas que terminaron con respuesta completa.
  const historial = constelaciones.filter((c) => c.estado === "completa")
    .flatMap((c) => [{ role: "user", content: c.pregunta }, { role: "assistant", content: c.texto }]);
  const controles = comprobar([...historial, { role: "user", content: borrador }], maxTokens, temperature);
  const fallidos = controles.filter((c) => !c.ok && !(c.regla === "Mensaje no vacío" && !borrador));

  function cambiar(id, cambios) {
    setConstelaciones((cs) => cs.map((c) => (c.id === id ? { ...c, ...(typeof cambios === "function" ? cambios(c) : cambios) } : c)));
  }

  async function lanzar(texto = borrador) {
    if (enCurso) return;
    setTelescopio(false);
    const id = `c${Date.now().toString(36)}`;
    const centro = zona(constelaciones.length);
    const r = azar(hash(texto + id));
    geometrias.current[id] = { centro, r, angulo: r() * Math.PI * 2, estrellas: [{ ...centro, radio: 3.6 }] };
    const nueva = {
      id, numero: constelaciones.length + 1, pregunta: texto, nombre: nombrar(texto), modelo,
      estado: "gestando", estrellas: [{ ...centro, radio: 3.6 }], reintentos: [], texto: "",
    };
    setConstelaciones((cs) => [...cs, nueva]);
    setSeleccion(id);
    setBorrador("");
    let primerToken = null;

    try {
      await enviarChat(
        { mensajes: [...historial, { role: "user", content: texto }], max_tokens: maxTokens, temperature, modelo, effort, caos, simulado },
        (ev) => {
          if (ev.tipo === "trozo") {
            primerToken ??= ev.t;
            const e = siguienteEstrella(geometrias.current[id], ev.texto.length);
            const estrella = { ...e, texto: ev.texto, t: ev.t };
            cambiar(id, (c) => ({ estado: "brillando", texto: c.texto + ev.texto, estrellas: [...c.estrellas, estrella] }));
          } else if (ev.tipo === "reintento") {
            cambiar(id, (c) => ({ reintentos: [...c.reintentos, ev] }));
          } else if (ev.tipo === "fin") {
            cambiar(id, {
              estado: "completa", uso: ev.uso, total: ev.total, ttft: primerToken,
              cortada: ev.uso.stop_reason === "max_tokens", rechazada: ev.uso.stop_reason === "refusal",
            });
          } else if (ev.tipo === "error") {
            cambiar(id, { estado: "error", error: ev.mensaje });
          }
        },
      );
    } catch (e) {
      cambiar(id, { estado: e instanceof PeticionBloqueada ? "bloqueada" : "error", error: e.message });
    }
    refrescarUso();
    entradaRef.current?.focus();
  }

  if (fallo) return <main className="aviso"><h1 className="marca">NEXO</h1><p>{fallo}</p><pre>python servidor.py</pre></main>;
  if (!estado) return <main className="aviso"><h1 className="marca">NEXO</h1><p>Abriendo el observatorio…</p></main>;

  const actual = constelaciones.find((c) => c.id === seleccion);

  return (
    <div className="observatorio">
      <header className="cabecera">
        <h1 className="marca">NEXO</h1>
        <p className="lema">Observatorio de respuestas · cada pregunta a Claude se convierte en una constelación</p>
        <span className={`piloto ${simulado ? "sim" : "real"}`}>{simulado ? "cielo simulado · 0 €" : "API real"}</span>
      </header>

      <main className="boveda">
        <div className="cielo-marco">
          <Cielo constelaciones={constelaciones} seleccion={seleccion} onSeleccion={setSeleccion}
            resaltada={resaltada} onResaltar={setResaltada} vacio={!constelaciones.length} />
        </div>

        <aside className="carta" aria-label="Carta celeste">
          {actual ? <Ficha c={actual} resaltada={resaltada} onResaltar={setResaltada} />
            : (
              <div className="bienvenida">
                <p className="carta-etiqueta">Carta celeste</p>
                <h2>Empieza por una de las preguntas del Tema 2</h2>
                <ol className="preguntas">
                  {estado.preguntas.map((p) => (
                    <li key={p}><button onClick={() => lanzar(p)}>{p}</button></li>
                  ))}
                </ol>
              </div>
            )}

          {uso && <Catalogo uso={uso} constelaciones={constelaciones} onSeleccion={setSeleccion} seleccion={seleccion} />}
        </aside>
      </main>

      <footer className="consola">
        <form className="pregunta" onSubmit={(e) => { e.preventDefault(); lanzar(); }}>
          <span className={`validez ${fallidos.length ? "mal" : "bien"}`} title={controles.map((c) => `${c.ok ? "✓" : "✗"} ${c.regla}`).join("\n")}>
            {controles.map((c, i) => <i key={i} className={c.ok || (i === 0 && !borrador) ? "" : "apagada"} />)}
          </span>
          <input ref={entradaRef} value={borrador} onChange={(e) => setBorrador(e.target.value)}
            placeholder="Pregunta algo a Claude y mira cómo se enciende…" aria-label="Tu pregunta" />
          <button type="button" className="boton-telescopio" aria-expanded={telescopio} onClick={() => setTelescopio((t) => !t)}>
            Telescopio
          </button>
          <button type="submit" className="lanzar" disabled={enCurso}>{enCurso ? "Observando…" : "Lanzar ✦"}</button>
        </form>
        {fallidos.length > 0 && (
          <p className="advertencia">validar() la detendrá: {fallidos.map((c) => c.regla).join(" · ")}. La estrella no llegará a nacer.</p>
        )}

        {telescopio && (
          <div className="panel-telescopio" role="dialog" aria-label="Ajustes del telescopio">
            <Grupo titulo="Cielo">
              <Opcion activa={!simulado} disabled={!estado.clave || enCurso} onClick={() => setSimulado(false)}
                title={estado.clave ? "" : "Pon LLM_API_KEY en .env"}>Real</Opcion>
              <Opcion activa={simulado} disabled={enCurso} onClick={() => setSimulado(true)}>Simulado</Opcion>
            </Grupo>
            <Grupo titulo="Modelo">
              {estado.modelos.map((m) => <Opcion key={m} activa={modelo === m} disabled={enCurso} onClick={() => setModelo(m)}>{NOMBRES[m]}</Opcion>)}
            </Grupo>
            <Grupo titulo="Esfuerzo">
              {estado.esfuerzos.map((e) => <Opcion key={e} activa={effort === e} disabled={enCurso} onClick={() => setEffort(e)}>{ESFUERZOS[e]}</Opcion>)}
            </Grupo>
            <Grupo titulo={`Cometas 429 · ${caos}`}>
              {Array.from({ length: estado.max_intentos + 1 }, (_, n) => (
                <Opcion key={n} activa={caos === n} disabled={enCurso} onClick={() => setCaos(n)}>{n}</Opcion>
              ))}
            </Grupo>
            <label className="regla">
              <span>max_tokens <b className={maxTokens > 0 ? "" : "mal"}>{maxTokens}</b></span>
              <input type="range" min={0} max={2048} step={8} value={maxTokens} disabled={enCurso} onChange={(e) => setMaxTokens(Number(e.target.value))} />
            </label>
            <label className="regla">
              <span>temperature <b className={temperature <= 2 ? "" : "mal"}>{temperature.toFixed(1)}</b> <small>se valida, no se envía</small></span>
              <input type="range" min={0} max={3} step={0.1} value={temperature} disabled={enCurso} onChange={(e) => setTemperature(Number(e.target.value))} />
            </label>
            <p className="nota">{caos === 0 ? "Sin cometas: la petición sale limpia."
              : caos === estado.max_intentos ? `${caos} cometas agotan los ${estado.max_intentos} intentos de tenacity: la estrella colapsa.`
              : `${caos} ${caos === 1 ? "cometa" : "cometas"}: tenacity reintenta con espera exponencial (1 s, 2 s, 4 s…).`}</p>
          </div>
        )}
      </footer>
    </div>
  );
}

function Ficha({ c, resaltada, onResaltar }) {
  const fragmentos = c.estrellas.slice(1);
  const tps = c.uso && c.ttft != null && c.total > c.ttft ? c.uso.output_tokens / ((c.total - c.ttft) / 1000) : null;
  return (
    <article className="ficha">
      <p className="carta-etiqueta">Constelación Nº {romano(c.numero)} · {NOMBRES[c.modelo]}</p>
      <h2 className="ficha-nombre">{c.estado === "bloqueada" ? "No nacida" : c.estado === "error" ? "Colapsada" : c.nombre}</h2>
      <p className="ficha-pregunta">«{c.pregunta || "(mensaje vacío)"}»</p>

      {c.estado === "bloqueada" ? (
        <div className="suceso rojo">
          <b>validar() lanzó PeticionInvalida</b>
          <p>{c.error}</p>
          <p className="tenue">No salió nada hacia la API y no se escribió en el CSV.</p>
        </div>
      ) : c.estado === "error" ? (
        <div className="suceso rojo"><b>La estrella colapsó</b><p>{c.error}</p></div>
      ) : (
        <>
          <p className="ficha-texto" aria-live="polite">
            {fragmentos.length === 0 && <span className="tenue">{c.reintentos.length ? `Esquivando ${c.reintentos.length} ${c.reintentos.length === 1 ? "cometa" : "cometas"}…` : "La semilla está gestando…"}</span>}
            {fragmentos.map((e, k) => (
              <span key={k} className={resaltada?.id === c.id && resaltada.i === k ? "resaltado" : ""}
                onMouseEnter={() => onResaltar({ id: c.id, i: k })} onMouseLeave={() => onResaltar(null)}>{e.texto}</span>
            ))}
            {c.estado === "brillando" && <span className="cursor" />}
          </p>
          {c.cortada && <p className="suceso ambar">Cortada por max_tokens: la constelación queda abierta.</p>}
          {c.rechazada && <p className="suceso rojo">El modelo rechazó responder.</p>}
        </>
      )}

      <dl className="medidas">
        <div><dt>Estrellas</dt><dd>{fragmentos.length}</dd></div>
        <div><dt>Tokens</dt><dd>{c.uso?.output_tokens ?? "—"}</dd></div>
        <div><dt>Coste</dt><dd>{c.uso ? euros(c.uso.cost) : "—"}</dd></div>
        <div><dt>1.ª estrella</dt><dd>{c.ttft != null ? seg(c.ttft) : "—"}</dd></div>
        <div><dt>Total</dt><dd>{c.total ? seg(c.total) : "—"}</dd></div>
        <div><dt>Cometas</dt><dd className={c.reintentos.length ? "rojo" : ""}>{c.reintentos.length}</dd></div>
      </dl>
      {tps && <p className="tenue pequeño">{tps.toFixed(0)} tokens/s una vez empezó a brillar</p>}
    </article>
  );
}

function Catalogo({ uso, constelaciones, onSeleccion, seleccion }) {
  const cuadra = Math.abs(uso.coste - uso.coste_formula) < 1e-5;
  return (
    <section className="catalogo">
      <p className="carta-etiqueta">Catálogo estelar · {uso.archivo}</p>
      {constelaciones.length > 0 && (
        <ul className="indice">
          {constelaciones.map((c) => (
            <li key={c.id}>
              <button aria-pressed={c.id === seleccion} onClick={() => onSeleccion(c.id)} className={c.estado}>
                <span>{romano(c.numero)}</span>{c.estado === "bloqueada" ? "No nacida" : c.estado === "error" ? "Colapsada" : c.nombre}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="sumario">
        {uso.llamadas} {uso.llamadas === 1 ? "llamada registrada" : "llamadas registradas"} · {uso.tokens} tokens · {euros(uso.coste, 6)}
      </p>
      <p className={`formula ${cuadra ? "bien" : "mal"}`}>
        {uso.tokens} × {uso.coste_por_1k} / 1000 = {euros(uso.coste_formula, 6)} {cuadra ? "✓ coincide con el CSV" : "✗ no coincide"}
      </p>
    </section>
  );
}

function Grupo({ titulo, children }) {
  return <div className="grupo"><span>{titulo}</span><div className="opciones">{children}</div></div>;
}

function Opcion({ activa, children, ...resto }) {
  return <button type="button" aria-pressed={activa} {...resto}>{children}</button>;
}
