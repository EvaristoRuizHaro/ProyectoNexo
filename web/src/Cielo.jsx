import { memo, useEffect, useMemo, useRef } from "react";
import { ALTO, ANCHO, claseLectura, hash, tramos } from "./constelacion.js";

const euros = (n) => n.toLocaleString("es-ES", { minimumFractionDigits: 5, maximumFractionDigits: 5 });

export default function Cielo({ constelaciones, seleccion, onSeleccion, resaltada, onResaltar, vacio, lectura, voz, hilos = [] }) {
  const porId = Object.fromEntries(constelaciones.map((c) => [c.id, c]));
  return (
    <svg className="cielo" viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="xMidYMid meet"
      role="img" aria-label="Mapa estelar de la conversación">
      <defs>
        <filter id="brillo" x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id="nebulosa-a"><stop offset="0" stopColor="#3b2a6b" stopOpacity="0.35" /><stop offset="1" stopColor="#3b2a6b" stopOpacity="0" /></radialGradient>
        <radialGradient id="nebulosa-b"><stop offset="0" stopColor="#1c4a6e" stopOpacity="0.3" /><stop offset="1" stopColor="#1c4a6e" stopOpacity="0" /></radialGradient>
        <linearGradient id="estela-meteorito" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff8a3d" stopOpacity="0" />
          <stop offset="0.7" stopColor="#ffb347" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fff4d6" stopOpacity="1" />
        </linearGradient>
        <linearGradient id="estela" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff7a6b" stopOpacity="0" />
          <stop offset="1" stopColor="#ffd2c8" stopOpacity="1" />
        </linearGradient>
      </defs>

      <Fondo />

      {vacio && !voz && (
        <g className="invitacion">
          <text x={ANCHO / 2} y={ALTO / 2 - 14}>Cada pregunta enciende una constelación</text>
          <text x={ANCHO / 2} y={ALTO / 2 + 16} className="sub">cada estrella es un fragmento de la respuesta que llega en streaming</text>
        </g>
      )}

      <g className="hilos" aria-hidden="true">
        {hilos.map((h) => porId[h.a] && porId[h.b] && (
          <Hilo key={`${h.a}-${h.b}`} a={porId[h.a].estrellas[0]} b={porId[h.b].estrellas[0]} h={h}
            activo={h.a === seleccion || h.b === seleccion} />
        ))}
      </g>

      {constelaciones.map((c) => (
        <Constelacion key={c.id} c={c}
          activa={c.id === seleccion}
          resaltada={resaltada?.id === c.id ? resaltada.i : null}
          lectura={lectura?.id === c.id ? lectura : null}
          onSeleccion={onSeleccion} onResaltar={onResaltar} />
      ))}

      {constelaciones.filter((c) => c.cayendo).map((c) => <Meteorito key={`m-${c.id}`} c={c} />)}

      {voz && <NebulosaVoz centro={voz.centro} activo={voz.activo} medidor={voz.medidor} />}
    </svg>
  );
}

// Nebulosas, retícula de carta celeste y estrellas de fondo (no cambian).
const Fondo = memo(function Fondo() {
  const estrellas = useMemo(() => Array.from({ length: 280 }, (_, i) => ({
    x: Math.random() * ANCHO, y: Math.random() * ALTO,
    r: Math.random() < 0.92 ? 0.3 + Math.random() * 0.6 : 0.9 + Math.random() * 0.7,
    retraso: -Math.random() * 6, duracion: 2.5 + Math.random() * 5, i,
  })), []);
  return (
    <g aria-hidden="true">
      <ellipse cx={330} cy={260} rx={420} ry={260} fill="url(#nebulosa-a)" />
      <ellipse cx={900} cy={560} rx={460} ry={280} fill="url(#nebulosa-b)" />
      <g className="reticula">
        {[140, 280, 420, 560, 700].map((r) => <circle key={r} cx={ANCHO / 2} cy={ALTO / 2} r={r} />)}
        {Array.from({ length: 12 }, (_, k) => {
          const a = (k * Math.PI) / 6;
          return <line key={k} x1={ANCHO / 2} y1={ALTO / 2} x2={ANCHO / 2 + Math.cos(a) * 800} y2={ALTO / 2 + Math.sin(a) * 800} />;
        })}
        <path className="ecliptica" d={`M -20 ${ALTO * 0.72} Q ${ANCHO / 2} ${ALTO * 0.18} ${ANCHO + 20} ${ALTO * 0.6}`} />
      </g>
      {estrellas.map((e) => (
        <circle key={e.i} className="fondo-estrella" cx={e.x} cy={e.y} r={e.r}
          style={{ animationDelay: `${e.retraso}s`, animationDuration: `${e.duracion}s` }} />
      ))}
    </g>
  );
});

function Constelacion({ c, activa, resaltada, lectura, onSeleccion, onResaltar }) {
  const semilla = c.estrellas[0];
  const fragmentos = c.estrellas.slice(1);
  const voz = lectura ? tramos(fragmentos).map((t) => claseLectura(t, lectura)) : [];
  const maxY = Math.max(...c.estrellas.map((e) => e.y));
  const xs = c.estrellas.map((e) => e.x);
  const etiquetaX = Math.min(ANCHO - 110, Math.max(110, (Math.min(...xs) + Math.max(...xs)) / 2));
  const etiquetaY = Math.min(ALTO - 30, maxY + 34);

  let nombre = null;
  let leyenda = null;
  if (c.estado === "completa") {
    nombre = c.nombre;
    leyenda = c.uso ? `${fragmentos.length} estrellas · ${c.uso.output_tokens} tokens · ${euros(c.uso.cost)} €`
      : `${fragmentos.length} estrellas · ${c.ejemplo ? "constelación de ejemplo" : c.preparada ? "conversación preparada" : "sin datos de uso"}`;
  } else if (c.estado === "interrumpida") {
    nombre = c.nombre;
    leyenda = `${fragmentos.length} estrellas · interrumpida por ti`;
  } else if (c.estado === "error") {
    nombre = "COLAPSADA";
    leyenda = `sin respuesta tras ${c.reintentos.length + 1} intentos`;
  } else if (c.estado === "bloqueada") {
    nombre = "NO NACIDA";
    leyenda = "validar() la detuvo antes de salir";
  }

  return (
    <g className={`constelacion ${c.estado} ${activa ? "activa" : "lejana"}${c.cayendo ? " cayendo" : ""}`}
      onClick={() => onSeleccion(c.id)} role="button" tabIndex={0}
      aria-label={`Constelación ${c.nombre}`}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onSeleccion(c.id); }}>

      {!c.restaurada && c.reintentos.map((r, k) => <Cometa key={k} destino={semilla} semilla={hash(c.id + k)} reintento={r} />)}

      <g className="aristas">
        {fragmentos.map((e, k) => {
          const o = c.estrellas[e.desde];
          const largo = Math.hypot(e.x - o.x, e.y - o.y);
          const ultima = c.cortada && k === fragmentos.length - 1;
          return (
            <line key={k} x1={o.x} y1={o.y} x2={e.x} y2={e.y}
              className={`arista ${ultima ? "cortada" : ""} ${/leida|palabra/.test(voz[k]) ? "leida" : ""}`}
              style={{ "--largo": largo }} />
          );
        })}
      </g>

      <g className="estrellas" filter={activa ? "url(#brillo)" : undefined}>
        <circle className="semilla-halo" cx={semilla.x} cy={semilla.y} r={14} />
        <circle className="semilla" cx={semilla.x} cy={semilla.y} r={3.6} />
        {fragmentos.map((e, k) => (
          <circle key={k} className={`estrella ${resaltada === k ? "resaltada" : ""} ${voz[k] ?? ""}`}
            cx={e.x} cy={e.y} r={resaltada === k || voz[k]?.includes("palabra") ? e.radio + 2.5 : e.radio} />
        ))}
      </g>

      {/* La lectura en voz alta: aura en la frase que suena y una onda en cada palabra */}
      {lectura && (
        <g className="lectura" aria-hidden="true">
          {fragmentos.map((e, k) => voz[k].includes("diciendo") && (
            <circle key={k} className="aura" cx={e.x} cy={e.y} r={e.radio + 7} />
          ))}
          {fragmentos.map((e, k) => voz[k].includes("palabra") && (
            <circle key={`${k}-${lectura.pos}`} className="onda-voz" cx={e.x} cy={e.y} r={e.radio + 4} />
          ))}
        </g>
      )}

      {/* zonas sensibles, más grandes que las estrellas */}
      <g className="sensibles">
        {fragmentos.map((e, k) => (
          <circle key={k} cx={e.x} cy={e.y} r={8}
            onMouseEnter={() => onResaltar({ id: c.id, i: k })}
            onMouseLeave={() => onResaltar(null)}>
            <title>{`«${e.texto.trim()}» · +${(e.t / 1000).toFixed(2)} s`}</title>
          </circle>
        ))}
      </g>

      {c.estado === "gestando" && (
        <text className="susurro" x={semilla.x} y={semilla.y + 34}>
          {c.reintentos.length ? "reintentando…" : "pensando…"}
        </text>
      )}
      {nombre && (
        <g className="rotulo">
          <text className="nombre" x={etiquetaX} y={etiquetaY}>{nombre}</text>
          <text className="leyenda" x={etiquetaX} y={etiquetaY + 18}>{leyenda}</text>
        </g>
      )}
    </g>
  );
}

// Un hilo entre dos constelaciones que tratan lo mismo, con la palabra que las une.
function Hilo({ a, b, h, activo }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const largo = Math.hypot(dx, dy);
  // Curva suave: el punto de control se separa de la recta en perpendicular.
  const control = { x: (a.x + b.x) / 2 - dy * 0.18, y: (a.y + b.y) / 2 + dx * 0.18 };
  const medio = { x: 0.25 * a.x + 0.5 * control.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * control.y + 0.25 * b.y };
  return (
    <g className={`hilo ${activo ? "activo" : ""}`} style={{ "--fuerza": Math.min(1, 0.35 + h.fuerza * 4) }}>
      <path d={`M ${a.x} ${a.y} Q ${control.x} ${control.y} ${b.x} ${b.y}`} style={{ "--largo": largo * 1.1 }} />
      <text x={medio.x} y={medio.y - 6}>{h.palabra}</text>
    </g>
  );
}

// Tu voz en el cielo: mientras hablas, el volumen del micrófono levanta polvo estelar
// alrededor del punto donde nacerá la constelación; al callarte, el polvo cae al centro
// y de ahí brota la semilla. Se anima fuera de React (requestAnimationFrame) para no
// repintar toda la interfaz 60 veces por segundo.
const PARTICULAS = 150;

function NebulosaVoz({ centro, activo, medidor }) {
  const grupo = useRef(null);
  const nucleo = useRef(null);
  const activoRef = useRef(activo);
  const centroRef = useRef(centro);
  activoRef.current = activo;
  if (activo) centroRef.current = centro; // al callarte se queda donde nacerá la semilla

  useEffect(() => {
    const puntos = Array.from(grupo.current.children);
    const polvo = [];
    let suave = 0;
    let marco;
    const paso = () => {
      const activo = activoRef.current;
      const { x, y } = centroRef.current;
      suave += ((activo ? medidor.nivel() : 0) - suave) * 0.2;

      if (activo) {
        const nuevas = Math.floor(suave * 7 + Math.random() * 1.15);
        for (let i = 0; i < nuevas && polvo.length < PARTICULAS; i++) {
          polvo.push({
            angulo: Math.random() * Math.PI * 2,
            dist: 55 + Math.random() * 80 + suave * 60,
            vel: 0.25 + Math.random() * 0.6,
            giro: (Math.random() - 0.5) * 0.025,
            vida: 1,
            r: 0.5 + Math.random() * (1 + suave * 1.6),
          });
        }
      }
      for (let i = polvo.length - 1; i >= 0; i--) {
        const p = polvo[i];
        p.dist -= p.vel * (activo ? 1 : 5); // al callarte, todo se precipita hacia la semilla
        p.angulo += p.giro * (activo ? 1 : 3);
        if (p.dist < 6 || !activo) p.vida -= activo ? 0.06 : 0.035;
        if (p.vida <= 0 || p.dist <= 0) polvo.splice(i, 1);
      }

      puntos.forEach((c, i) => {
        const p = polvo[i];
        if (!p) return c.setAttribute("r", "0");
        c.setAttribute("cx", (x + Math.cos(p.angulo) * p.dist).toFixed(1));
        c.setAttribute("cy", (y + Math.sin(p.angulo) * p.dist).toFixed(1));
        c.setAttribute("r", p.r.toFixed(2));
        c.setAttribute("opacity", (Math.min(1, p.vida) * (0.35 + 0.65 * (1 - p.dist / 200))).toFixed(2));
      });
      nucleo.current.setAttribute("cx", x);
      nucleo.current.setAttribute("cy", y);
      nucleo.current.setAttribute("r", (5 + suave * 22).toFixed(1));
      nucleo.current.setAttribute("opacity", (activo ? 0.25 + suave * 0.6 : Math.min(0.5, polvo.length / 60)).toFixed(2));
      marco = requestAnimationFrame(paso);
    };
    marco = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(marco);
  }, [medidor]);

  return (
    <g className="nebulosa-voz" aria-hidden="true">
      <circle ref={nucleo} className="nucleo-voz" r={0} />
      <g ref={grupo}>{Array.from({ length: PARTICULAS }, (_, i) => <circle key={i} r={0} />)}</g>
    </g>
  );
}

// Un 429: un cometa cruza el cielo y se estrella antes de llegar a la semilla.
function Cometa({ destino, semilla, reintento }) {
  const angulo = -Math.PI / 2 + ((semilla % 1000) / 1000 - 0.5) * 2.2;
  const desde = { x: destino.x + Math.cos(angulo) * 420, y: destino.y + Math.sin(angulo) * 420 };
  const choque = { x: destino.x + Math.cos(angulo) * 46, y: destino.y + Math.sin(angulo) * 46 };
  const grados = (Math.atan2(choque.y - desde.y, choque.x - desde.x) * 180) / Math.PI;
  const largo = Math.hypot(choque.x - desde.x, choque.y - desde.y);
  return (
    <g className="cometa" style={{ "--espera": `${Math.max(1, reintento.espera)}s` }}>
      <g transform={`translate(${desde.x} ${desde.y}) rotate(${grados})`}>
        <line className="estela" x1={0} y1={0} x2={largo} y2={0} style={{ "--largo": largo }} />
      </g>
      <circle className="cicatriz" cx={choque.x} cy={choque.y} r={2.5} />
      <circle className="impacto" cx={choque.x} cy={choque.y} r={4} />
      <text className="impacto-texto" x={choque.x} y={choque.y - 12}>
        {reintento.motivo} · espera {reintento.espera.toFixed(1)} s
      </text>
    </g>
  );
}

// Meteorito que derriba una constelación borrada: baja en diagonal, impacta en su centro
// y deja una onda y unas chispas. La caída de la constelación la hace estilos.css (.cayendo).
function Meteorito({ c }) {
  const xs = c.estrellas.map((e) => e.x);
  const ys = c.estrellas.map((e) => e.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const chispas = useMemo(() => Array.from({ length: 14 }, (_, k) => {
    const a = (k / 14) * Math.PI * 2 + (hash(c.id + k) % 100) / 100;
    const d = 40 + (hash(c.id + "d" + k) % 50);
    return { dx: Math.cos(a) * d, dy: Math.sin(a) * d };
  }), [c.id]);
  return (
    <g className="meteorito" aria-hidden="true">
      <g className="meteorito-vuelo" style={{ "--desde-x": `${-Math.min(x, 420)}px`, "--desde-y": `${-Math.min(y, 420)}px` }}>
        <g transform={`translate(${x} ${y})`}>
          <line x1={-150} y1={-150} x2={0} y2={0} stroke="url(#estela-meteorito)" strokeWidth={7} strokeLinecap="round" />
          <circle r={9} className="meteorito-cabeza" />
        </g>
      </g>
      <g transform={`translate(${x} ${y})`}>
        <circle r={10} className="impacto-destello" />
        <circle r={10} className="impacto-onda" />
        {chispas.map((s, k) => (
          <circle key={k} r={2} className="chispa" style={{ "--dx": `${s.dx}px`, "--dy": `${s.dy}px` }} />
        ))}
      </g>
    </g>
  );
}
