import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PeticionBloqueada, enviarChat, obtenerEstado, obtenerUso } from "./api.js";
import Cielo from "./Cielo.jsx";
import { azar, claseLectura, hash, nombrar, romano, siguienteEstrella, tramos, zona } from "./constelacion.js";
import { conexiones } from "./ideas.js";
import {
  cargarConversaciones, cieloDeEjemplo, escucharOtrasPestanas, guardarAjustes, guardarConversaciones, leerAjustes, nuevaConversacion, paraAbrir, paraGuardar, tituloDe,
} from "./sesion.js";

// En la conversación por voz importa la rapidez: Haiku responde en ~1 s; Opus razona antes.
const MODELO_VOZ = "claude-haiku-5-5";
import { Medidor, Narrador, Oyente, esInterrupcion, puedeEscuchar, puedeHablar, sinEco } from "./voz.js";

// Lo que Claude llegó a decir: si le interrumpiste, solo hasta ahí (es lo que entra en el historial).
function textoDicho(c) {
  if (c.interrumpidaEn == null) return c.texto;
  const dicho = c.texto.slice(0, c.interrumpidaEn).trim();
  return dicho ? `${dicho}… [me interrumpiste aquí]` : "[me interrumpiste antes de que empezara a responder]";
}

const ERRORES_MICRO = {
  "not-allowed": "El navegador no deja usar el micrófono. Dale permiso en el candado de la barra de direcciones.",
  "service-not-allowed": "El navegador no deja usar el reconocimiento de voz.",
  "audio-capture": "No encuentro ningún micrófono.",
  "network": typeof navigator !== "undefined" && navigator.brave
    ? "Brave no incluye el servicio de reconocimiento de voz. Abre http://localhost:8000 en Edge o Chrome."
    : "El navegador no ha podido conectar con su servicio de reconocimiento de voz (no es tu conexión: suele ser el navegador, una VPN o un cortafuegos). Prueba en Edge o Chrome.",
};
// Frases para terminar la conversación hablando.
const DESPEDIDA = /^(adiós|adios|hasta luego|para|terminar|fin de la conversación)[.!¡ ]*$/i;

const NOMBRES = { "claude-opus-5-5": "Opus 5.5", "claude-haiku-5-5": "Haiku 5.5", reglas: "Reglas" };
const MODELO_REGLAS = "reglas";
const DURACION_METEORITO = 2000; // ms: impacto (0,6 s) + caída; ha de cuadrar con estilos.css

// Primera zona del cielo que no ocupa ninguna constelación (tras borrar quedan huecos).
function zonaLibre(constelaciones) {
  for (let n = 0; ; n++) {
    const z = zona(n);
    if (!constelaciones.some((c) => !c.cayendo && Math.hypot(c.estrellas[0].x - z.x, c.estrellas[0].y - z.y) < 40)) return z;
  }
}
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
  // Conversaciones guardadas: { activa, lista }. La activa es la que se ve en el cielo.
  const [archivo, setArchivo] = useState(cargarConversaciones);
  const [constelaciones, setConstelaciones] = useState(() => paraAbrir(archivo.lista.find((c) => c.id === archivo.activa)));
  const [panelArchivo, setPanelArchivo] = useState(false);
  const [seleccion, setSeleccion] = useState(null);
  const [resaltada, setResaltada] = useState(null);
  const [borrador, setBorrador] = useState("");
  const [telescopio, setTelescopio] = useState(false);
  const [ajustes] = useState(leerAjustes); // los del telescopio, guardados en el navegador
  const [modelo, setModelo] = useState(ajustes.modelo ?? "claude-opus-5-5");
  const [effort, setEffort] = useState(ajustes.effort ?? "low");
  const [maxTokens, setMaxTokens] = useState(ajustes.maxTokens ?? 1024);
  const [temperature, setTemperature] = useState(ajustes.temperature ?? 0.7);
  const [caos, setCaos] = useState(ajustes.caos ?? 0);
  const [simulado, setSimulado] = useState(ajustes.simulado ?? true);
  useEffect(() => guardarAjustes({ modelo, effort, maxTokens, temperature, caos, simulado }),
    [modelo, effort, maxTokens, temperature, caos, simulado]);
  const [uso, setUso] = useState(null);
  const geometrias = useRef({});
  const entradaRef = useRef(null);

  // Voz: conversar = escuchar → responder en voz alta → volver a escuchar.
  // Mientras Claude habla, el micrófono sigue «vigilando»: si le hablas, se calla y te escucha.
  const [conversando, setConversando] = useState(false);
  const [escuchando, setEscuchando] = useState(false);
  const [hablando, setHablando] = useState(false);
  const [leer, setLeer] = useState(puedeHablar);
  const [avisoVoz, setAvisoVoz] = useState(null);
  const conversandoRef = useRef(false);
  const leerRef = useRef(leer);
  const lanzarRef = useRef(null);
  const alParcialRef = useRef(null);
  const alTerminarEscucha = useRef(null);
  const narrador = useRef(null);
  const oyente = useRef(null);
  const medidor = useRef(null);
  // Qué parte de qué constelación se está leyendo en voz alta: { id, desde, hasta, pos }.
  const [lectura, setLectura] = useState(null);
  const idLectura = useRef(null);
  const posLeida = useRef(0);          // hasta dónde ha llegado la voz (para saber dónde le cortaste)
  const modoEscucha = useRef(null);    // "turno": te escucha · "vigilar": atento a si le interrumpes
  const respuesta = useRef({ id: null, texto: "", enCurso: false, abortar: null });
  medidor.current ??= new Medidor();
  if (!narrador.current) {
    narrador.current = new Narrador();
    narrador.current.alLeer = (r) => {
      if (r) posLeida.current = r.pos;
      setLectura(r && { id: idLectura.current, ...r });
    };
  }
  oyente.current ??= new Oyente({
    alParcial: (t) => alParcialRef.current(t),
    alTerminar: (t, error) => alTerminarEscucha.current(t, error),
  });
  // Cada respuesta tiene su turno: al callar, los trozos que aún lleguen ya no se leen.
  const turnoVoz = useRef(0);
  // Borrar una pregunta: cae un meteorito, la constelación se desploma y desaparece.
  // Al quitarla también sale del historial que se envía a Claude y de la conversación guardada.
  function borrarConstelacion(id) {
    if (idLectura.current === id) callarVoz();
    setSeleccion((s) => (s === id ? null : s));
    setConstelaciones((cs) => cs.map((c) => (c.id === id ? { ...c, cayendo: true } : c)));
    setTimeout(() => setConstelaciones((cs) => cs.filter((c) => c.id !== id)), DURACION_METEORITO);
  }

  function callarVoz() {
    turnoVoz.current++;
    narrador.current.callar();
    setHablando(false);
  }

  function pararOyente() {
    oyente.current.parar();
    modoEscucha.current = null;
    setEscuchando(false);
  }

  function escuchar() {
    pararOyente();
    callarVoz();
    setAvisoVoz(null);
    setBorrador("");
    modoEscucha.current = "turno";
    setEscuchando(true);
    oyente.current.escuchar();
  }

  // Mientras responde: escucha sin mostrarlo, por si le interrumpes.
  function vigilar() {
    if (!conversandoRef.current || !puedeEscuchar) return;
    oyente.current.parar();
    modoEscucha.current = "vigilar";
    oyente.current.escuchar();
  }

  // Le has hablado mientras respondía: se calla, deja de generar y sigue escuchándote
  // en la misma sesión, para no perder lo que ya has dicho.
  function interrumpir() {
    const r = respuesta.current;
    r.abortar?.abort();
    r.enCurso = false;
    const hasta = posLeida.current;
    cambiar(r.id, (c) => ({ interrumpidaEn: hasta, estado: c.estado === "completa" ? "completa" : "interrumpida" }));
    callarVoz();
    modoEscucha.current = "turno";
    setEscuchando(true);
  }

  function empezarConversacion() {
    conversandoRef.current = true;
    setConversando(true);
    medidor.current.abrir();
    escuchar();
  }

  function terminarConversacion() {
    conversandoRef.current = false;
    setConversando(false);
    pararOyente();
    medidor.current.cerrar();
    callarVoz();
  }

  alParcialRef.current = (texto) => {
    if (modoEscucha.current === "vigilar") {
      if (respuesta.current.enCurso && esInterrupcion(texto, respuesta.current.texto)) {
        interrumpir();
        setBorrador(sinEco(texto, respuesta.current.texto));
      }
    } else {
      setBorrador(modoEscucha.current === "turno" ? sinEco(texto, respuesta.current.texto) : texto);
    }
  };

  alTerminarEscucha.current = (oido, error) => {
    const modo = modoEscucha.current;
    modoEscucha.current = null;
    if (!conversandoRef.current) return setEscuchando(false);
    if (modo === "vigilar") {
      // La sesión se cerró sola sin que le interrumpieras: si aún habla, se sigue vigilando.
      if (respuesta.current.enCurso && !ERRORES_MICRO[error]) setTimeout(() => { if (respuesta.current.enCurso && !oyente.current.activo) vigilar(); }, 100);
      return;
    }
    setEscuchando(false);
    const texto = sinEco(oido, respuesta.current.texto);
    if (ERRORES_MICRO[error]) {
      terminarConversacion();
      setAvisoVoz(ERRORES_MICRO[error]);
    } else if (texto && DESPEDIDA.test(texto)) {
      setBorrador("");
      terminarConversacion();
    } else if (texto) {
      lanzarRef.current(texto);
    } else {
      // Silencio: se sigue escuchando hasta que hables o termines la conversación.
      setTimeout(() => { if (conversandoRef.current && !oyente.current.activo) escuchar(); }, 150);
    }
  };

  function alternarLectura() {
    leerRef.current = !leer;
    if (leer) callarVoz();
    setLeer(!leer);
  }

  useEffect(() => {
    if (!conversando) return;
    const alPulsar = (e) => { if (e.key === "Escape") terminarConversacion(); };
    document.addEventListener("keydown", alPulsar);
    return () => document.removeEventListener("keydown", alPulsar);
  }, [conversando]);

  const refrescarUso = useCallback(() => obtenerUso(simulado).then(setUso), [simulado]);
  useEffect(() => {
    // Sin clave, siempre simulado; con clave, se respeta lo último que elegiste (la primera vez, real).
    obtenerEstado().then((e) => {
      setEstado(e);
      setSimulado(!e.clave || (ajustes.simulado ?? false));
      if (!e.modelos.includes(ajustes.modelo)) setModelo(e.modelos[0]);
    }).catch((e) => setFallo(e.message));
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

  // La conversación activa se guarda sola cada vez que termina una respuesta.
  useEffect(() => {
    if (enCurso) return;
    const guardar = paraGuardar(constelaciones);
    const firma = (cs) => cs.map((c) => `${c.id}:${c.estado}:${c.interrumpidaEn ?? ""}`).join();
    setArchivo((a) => {
      const actual = a.lista.find((c) => c.id === a.activa);
      if (!actual || firma(actual.constelaciones) === firma(guardar)) return a;
      return { ...a, lista: a.lista.map((c) => (c.id === a.activa ? { ...c, constelaciones: guardar, actualizada: Date.now() } : c)) };
    });
  }, [constelaciones, enCurso]);
  // Lo que llega de otra pestaña se aplica aquí sin volver a escribirlo (evita que se pisen).
  const desdeOtraPestana = useRef(false);
  useEffect(() => {
    if (desdeOtraPestana.current) { desdeOtraPestana.current = false; return; }
    guardarConversaciones(archivo);
  }, [archivo]);
  const enCursoRef = useRef(false);
  enCursoRef.current = enCurso;
  const activaRef = useRef(archivo.activa);
  activaRef.current = archivo.activa;
  useEffect(() => escucharOtrasPestanas((nuevo) => {
    if (!nuevo?.lista?.length) return;
    const activa = nuevo.lista.some((c) => c.id === activaRef.current) ? activaRef.current : nuevo.activa;
    const abierta = nuevo.lista.find((c) => c.id === activa);
    desdeOtraPestana.current = true;
    setArchivo({ activa, lista: nuevo.lista });
    if (abierta && !enCursoRef.current) setConstelaciones(paraAbrir(abierta));
  }), []);

  const conversacionActiva = archivo.lista.find((c) => c.id === archivo.activa);

  function abrirConversacion(id) {
    const destino = archivo.lista.find((c) => c.id === id);
    if (!destino || enCurso) return;
    terminarConversacion();
    setSeleccion(null);
    setConstelaciones(paraAbrir(destino));
    setArchivo((a) => ({ ...a, activa: id }));
  }

  // Guarda la actual (ya está guardada) y empieza otra: vacía o con el cielo de ejemplo.
  function empezarConversacionNueva(ejemplo) {
    if (enCurso) return;
    const nueva = nuevaConversacion(ejemplo ? cieloDeEjemplo() : [], ejemplo ? "Cielo de ejemplo" : null);
    terminarConversacion();
    setSeleccion(null);
    setConstelaciones(paraAbrir(nueva));
    // Una conversación vacía no se queda en la lista si la abandonas sin usarla.
    setArchivo((a) => ({
      activa: nueva.id,
      lista: [nueva, ...a.lista.filter((c) => c.id !== a.activa || c.constelaciones.length > 0)],
    }));
  }

  function renombrarConversacion(titulo) {
    setArchivo((a) => ({ ...a, lista: a.lista.map((c) => (c.id === a.activa ? { ...c, titulo: titulo.trim() || null } : c)) }));
  }

  function borrarConversacion(id) {
    const c = archivo.lista.find((x) => x.id === id);
    if (!c || enCurso || !window.confirm(`¿Borrar «${tituloDe(c)}»? No se puede deshacer.`)) return;
    const resto = archivo.lista.filter((x) => x.id !== id);
    if (id !== archivo.activa) return setArchivo((a) => ({ ...a, lista: resto }));
    const siguiente = resto[0] ?? nuevaConversacion();
    terminarConversacion();
    setSeleccion(null);
    setConstelaciones(paraAbrir(siguiente));
    setArchivo({ activa: siguiente.id, lista: resto.length ? resto : [siguiente] });
  }

  // Mapa de ideas: hilos entre las constelaciones terminadas que tratan lo mismo.
  const terminadas = constelaciones.filter((c) => !c.cayendo && (c.estado === "completa" || c.estado === "interrumpida") && c.texto);
  const firmaTerminadas = terminadas.map((c) => c.id).join();
  const hilos = useMemo(() => conexiones(terminadas), [firmaTerminadas]); // eslint-disable-line react-hooks/exhaustive-deps

  // Historial: las respuestas completas y las interrumpidas, de estas solo lo que llegó a decir.
  // Las constelaciones de ejemplo no se envían: no forman parte de tu conversación.
  const historial = constelaciones.filter((c) => !c.ejemplo && (c.estado === "completa" || c.estado === "interrumpida"))
    .flatMap((c) => [{ role: "user", content: c.pregunta }, { role: "assistant", content: textoDicho(c) }]);
  const controles = comprobar([...historial, { role: "user", content: borrador }], maxTokens, temperature);
  const fallidos = controles.filter((c) => !c.ok && !(c.regla === "Mensaje no vacío" && !borrador));

  function cambiar(id, cambios) {
    setConstelaciones((cs) => cs.map((c) => (c.id === id ? { ...c, ...(typeof cambios === "function" ? cambios(c) : cambios) } : c)));
  }

  async function lanzar(texto = borrador) {
    if (enCurso) return;
    setTelescopio(false);
    pararOyente();
    callarVoz();
    const turno = turnoVoz.current;
    const enVoz = () => puedeHablar && leerRef.current && turnoVoz.current === turno;
    let fallida = false;
    const id = `c${Date.now().toString(36)}`;
    const abortar = new AbortController();
    idLectura.current = id;
    posLeida.current = 0;
    respuesta.current = { id, texto: "", enCurso: true, abortar };
    const enConversacion = conversandoRef.current;
    // Por voz se usa Haiku, salvo que se haya elegido el modelo de reglas.
    const modeloUsado = enConversacion && modelo !== MODELO_REGLAS ? MODELO_VOZ : modelo;
    const centro = zonaLibre(constelaciones);
    const r = azar(hash(texto + id));
    geometrias.current[id] = { centro, r, angulo: r() * Math.PI * 2, estrellas: [{ ...centro, radio: 3.6 }] };
    const nueva = {
      id, numero: Math.max(0, ...constelaciones.map((c) => c.numero)) + 1, pregunta: texto, nombre: nombrar(texto), modelo: modeloUsado,
      estado: "gestando", estrellas: [{ ...centro, radio: 3.6 }], reintentos: [], texto: "",
    };
    setConstelaciones((cs) => [...cs, nueva]);
    setSeleccion(id);
    setBorrador("");
    let primerToken = null;
    if (enConversacion) vigilar();

    try {
      await enviarChat(
        {
          mensajes: [...historial, { role: "user", content: texto }], max_tokens: maxTokens, temperature,
          modelo: modeloUsado, effort, caos, simulado, conversacion: enConversacion,
        },
        (ev) => {
          if (ev.tipo === "trozo") {
            primerToken ??= ev.t;
            respuesta.current.texto += ev.texto;
            const e = siguienteEstrella(geometrias.current[id], ev.texto.length);
            const estrella = { ...e, texto: ev.texto, t: ev.t };
            cambiar(id, (c) => ({ estado: "brillando", texto: c.texto + ev.texto, estrellas: [...c.estrellas, estrella] }));
            if (enVoz()) { narrador.current.trozo(ev.texto); setHablando(true); }
          } else if (ev.tipo === "reintento") {
            cambiar(id, (c) => ({ reintentos: [...c.reintentos, ev] }));
          } else if (ev.tipo === "fin") {
            cambiar(id, {
              estado: "completa", uso: ev.uso, total: ev.total, ttft: primerToken,
              cortada: ev.uso.stop_reason === "max_tokens", rechazada: ev.uso.stop_reason === "refusal",
            });
          } else if (ev.tipo === "error") {
            cambiar(id, { estado: "error", error: ev.mensaje });
            fallida = true;
          }
        },
        abortar.signal,
      );
    } catch (e) {
      if (abortar.signal.aborted) return; // le interrumpiste: ya te está escuchando
      cambiar(id, { estado: e instanceof PeticionBloqueada ? "bloqueada" : "error", error: e.message });
      fallida = true;
    }
    refrescarUso();
    if (enVoz()) {
      if (fallida) narrador.current.decir("No he podido responder. Mira el aviso en pantalla.", false);
      setHablando(true);
      await narrador.current.terminar();
      setHablando(false);
    }
    if (respuesta.current.id !== id || abortar.signal.aborted) return; // interrumpida mientras hablaba
    respuesta.current.enCurso = false;
    if (conversandoRef.current) escuchar();
    else entradaRef.current?.focus();
  }
  lanzarRef.current = lanzar;

  if (fallo) return <main className="aviso"><h1 className="marca">NEXO</h1><p>{fallo}</p><pre>python servidor.py</pre></main>;
  if (!estado) return <main className="aviso"><h1 className="marca">NEXO</h1><p>Abriendo el observatorio…</p></main>;

  const actual = constelaciones.find((c) => c.id === seleccion);

  return (
    <div className="observatorio">
      <header className="cabecera">
        <h1 className="marca">NEXO</h1>
        <p className="lema">Observatorio de respuestas · cada pregunta a Claude se convierte en una constelación</p>
        <button type="button" className="boton-archivo" aria-expanded={panelArchivo} onClick={() => setPanelArchivo((v) => !v)}
          title="Guardar, empezar y abrir conversaciones">
          <span>Conversaciones</span> <b>{tituloDe(conversacionActiva)}</b>
        </button>
        <span className={`piloto ${simulado ? "sim" : "real"}`}>{simulado ? "cielo simulado · 0 €" : "API real"}</span>
        {panelArchivo && (
          <Archivo archivo={archivo} activa={conversacionActiva} enCurso={enCurso}
            onCerrar={() => setPanelArchivo(false)} onAbrir={(id) => { abrirConversacion(id); setPanelArchivo(false); }}
            onNueva={(ejemplo) => { empezarConversacionNueva(ejemplo); setPanelArchivo(false); }}
            onRenombrar={renombrarConversacion} onBorrar={borrarConversacion} />
        )}
      </header>

      <main className="boveda">
        <div className="cielo-marco">
          <Cielo constelaciones={constelaciones} seleccion={seleccion} onSeleccion={setSeleccion}
            resaltada={resaltada} onResaltar={setResaltada} vacio={!constelaciones.length} lectura={lectura} hilos={hilos}
            voz={conversando ? { activo: escuchando, centro: zonaLibre(constelaciones), medidor: medidor.current } : null} />
        </div>

        <aside className="carta" aria-label="Carta celeste">
          {actual ? <Ficha c={actual} resaltada={resaltada} onResaltar={setResaltada}
            lectura={lectura?.id === actual.id ? lectura : null}
            vecinas={hilos.filter((h) => h.a === actual.id || h.b === actual.id)
              .map((h) => ({ palabra: h.palabra, c: constelaciones.find((o) => o.id === (h.a === actual.id ? h.b : h.a)) }))
              .filter((v) => v.c)}
            onSeleccion={setSeleccion} onBorrar={borrarConstelacion} />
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
          <button type="button" className={`boton-voz microfono${escuchando ? " escuchando" : ""}`} aria-pressed={conversando}
            disabled={!puedeEscuchar} onClick={() => (conversando ? terminarConversacion() : empezarConversacion())}
            title={!puedeEscuchar ? "Este navegador no reconoce la voz: usa Chrome o Edge"
              : conversando ? "Terminar la conversación (Esc)" : "Hablar con Claude"}
            aria-label={conversando ? "Terminar la conversación" : "Hablar con Claude"}>
            <IconoMicro />
          </button>
          <input ref={entradaRef} value={borrador} onChange={(e) => setBorrador(e.target.value)}
            placeholder={escuchando ? "Te escucho…" : "Pregunta algo a Claude y mira cómo se enciende…"} aria-label="Tu pregunta" />
          <button type="button" className="boton-voz" aria-pressed={leer} disabled={!puedeHablar} onClick={alternarLectura}
            title={leer ? "Dejar de leer las respuestas en voz alta" : "Leer las respuestas en voz alta"}
            aria-label="Leer las respuestas en voz alta">
            <IconoAltavoz callado={!leer} />
          </button>
          <button type="button" className="boton-telescopio" aria-expanded={telescopio} onClick={() => setTelescopio((t) => !t)}>
            Telescopio
          </button>
          <button type="submit" className="lanzar" disabled={enCurso}>{enCurso ? "Observando…" : "Lanzar ✦"}</button>
        </form>
        {(conversando || avisoVoz) && (
          <p className={`estado-voz${avisoVoz ? " mal" : ""}`} aria-live="polite">
            {avisoVoz ?? (escuchando ? "Te escucho · habla cuando quieras"
              : enCurso ? "Claude está pensando…"
              : hablando ? "Hablando · háblale si quieres cortarle"
              : "Conversación abierta")}
            {conversando && <span className="tenue"> · di «adiós», pulsa el micrófono o Esc para terminar</span>}
          </p>
        )}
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
            <p className="nota">{modelo === MODELO_REGLAS
              ? "ModeloReglas responde al instante con textos fijos: no llama a la API, no gasta tokens y no apunta nada en el CSV. Cometas y esfuerzo no le afectan."
              : `Al conversar por voz se usa ${NOMBRES[MODELO_VOZ]}, que responde en un segundo.`}</p>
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

function Ficha({ c, resaltada, onResaltar, lectura, vecinas, onSeleccion, onBorrar }) {
  const fragmentos = c.estrellas.slice(1);
  const partes = tramos(fragmentos);
  const voz = lectura ? partes.map((t) => claseLectura(t, lectura)) : [];
  const callada = (k) => c.interrumpidaEn != null && partes[k][0] >= c.interrumpidaEn ? "no-dicha" : "";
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
              <span key={k} className={`${resaltada?.id === c.id && resaltada.i === k ? "resaltado" : ""} ${voz[k] ?? ""} ${callada(k)}`}
                onMouseEnter={() => onResaltar({ id: c.id, i: k })} onMouseLeave={() => onResaltar(null)}>{e.texto}</span>
            ))}
            {c.estado === "brillando" && <span className="cursor" />}
          </p>
          {c.preparada && <p className="suceso">Conversación preparada: escrita de antemano, no ha pasado por la API ni cuenta en el coste, pero Claude la tiene en cuenta si sigues preguntando.</p>}
          {c.ejemplo && <p className="suceso">Constelación de ejemplo: escrita de antemano, no ha pasado por la API ni cuenta en el coste.</p>}
          {c.interrumpidaEn != null && <p className="suceso ambar">Le interrumpiste: solo lo dicho en voz alta queda en la conversación.</p>}
          {c.cortada && <p className="suceso ambar">Cortada por max_tokens: la constelación queda abierta.</p>}
          {c.rechazada && <p className="suceso rojo">El modelo rechazó responder.</p>}
        </>
      )}

      {vecinas.length > 0 && (
        <p className="vecinas">
          <span>Hilos</span>
          {vecinas.map(({ c: o, palabra }) => (
            <button key={o.id} onClick={() => onSeleccion(o.id)}>{o.nombre} <small>por «{palabra}»</small></button>
          ))}
        </p>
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
      <button type="button" className="borrar-pregunta" disabled={c.estado === "gestando" || c.estado === "brillando"}
        onClick={() => onBorrar(c.id)} title="Un meteorito la derriba y sale del historial de la conversación">
        ☄ Borrar esta pregunta
      </button>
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

const fecha = (ms) => {
  const d = new Date(ms);
  const hora = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `hoy ${hora}`
    : `${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} ${hora}`;
};

// Panel de conversaciones: nombrar la actual, empezar otra y abrir cualquiera de las guardadas.
function Archivo({ archivo, activa, enCurso, onCerrar, onAbrir, onNueva, onRenombrar, onBorrar }) {
  const [titulo, setTitulo] = useState(activa.titulo ?? "");
  const [guardado, setGuardado] = useState(false);
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;

  useEffect(() => {
    const cerrar = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !e.target.closest(".panel-archivo, .boton-archivo")) cerrarRef.current();
    };
    document.addEventListener("keydown", cerrar);
    document.addEventListener("pointerdown", cerrar);
    return () => { document.removeEventListener("keydown", cerrar); document.removeEventListener("pointerdown", cerrar); };
  }, []);

  function guardar(e) {
    e.preventDefault();
    onRenombrar(titulo);
    setGuardado(true);
    setTimeout(() => setGuardado(false), 1800);
  }

  const lista = [...archivo.lista].sort((a, b) => b.actualizada - a.actualizada);
  return (
    <div className="panel-archivo" role="dialog" aria-label="Conversaciones">
      <p className="carta-etiqueta">Esta conversación</p>
      <form className="nombrar" onSubmit={guardar}>
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={tituloDe(activa)}
          aria-label="Nombre de la conversación" maxLength={60} />
        <button type="submit">{guardado ? "Guardada ✓" : "Guardar"}</button>
      </form>
      <p className="nota">Se guarda sola al terminar cada respuesta; aquí le pones nombre.</p>

      <div className="nuevas">
        <button type="button" disabled={enCurso} onClick={() => onNueva(false)}>＋ Nueva conversación</button>
        <button type="button" disabled={enCurso} onClick={() => onNueva(true)}>＋ Nueva con el cielo de ejemplo</button>
      </div>
      {enCurso && <p className="nota">Espera a que termine la respuesta para cambiar de conversación.</p>}

      <p className="carta-etiqueta">Guardadas · {lista.length}</p>
      <ul className="lista-conversaciones">
        {lista.map((c) => (
          <li key={c.id} className={c.id === activa.id ? "actual" : ""}>
            <button type="button" className="abrir" disabled={enCurso || c.id === activa.id} onClick={() => onAbrir(c.id)}>
              <b>{tituloDe(c)}</b>
              <small>
                {c.constelaciones.length} {c.constelaciones.length === 1 ? "constelación" : "constelaciones"} · {fecha(c.actualizada)}
                {c.id === activa.id && " · abierta"}
              </small>
            </button>
            <button type="button" className="borrar" disabled={enCurso} onClick={() => onBorrar(c.id)}
              aria-label={`Borrar ${tituloDe(c)}`} title="Borrar">×</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function IconoMicro() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </svg>
  );
}

function IconoAltavoz({ callado }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      {callado ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />}
    </svg>
  );
}

function Grupo({ titulo, children }) {
  return <div className="grupo"><span>{titulo}</span><div className="opciones">{children}</div></div>;
}

function Opcion({ activa, children, ...resto }) {
  return <button type="button" aria-pressed={activa} {...resto}>{children}</button>;
}
