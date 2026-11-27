import { memo, useMemo } from "react";
import { ALTO, ANCHO, hash } from "./constelacion.js";

const euros = (n) => n.toLocaleString("es-ES", { minimumFractionDigits: 5, maximumFractionDigits: 5 });

export default function Cielo({ constelaciones, seleccion, onSeleccion, resaltada, onResaltar, vacio }) {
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
        <linearGradient id="estela" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff7a6b" stopOpacity="0" />
          <stop offset="1" stopColor="#ffd2c8" stopOpacity="1" />
        </linearGradient>
      </defs>

      <Fondo />

      {vacio && (
        <g className="invitacion">
          <text x={ANCHO / 2} y={ALTO / 2 - 14}>Cada pregunta enciende una constelación</text>
          <text x={ANCHO / 2} y={ALTO / 2 + 16} className="sub">cada estrella es un fragmento de la respuesta que llega en streaming</text>
        </g>
      )}

      {constelaciones.map((c) => (
        <Constelacion key={c.id} c={c}
          activa={c.id === seleccion}
          resaltada={resaltada?.id === c.id ? resaltada.i : null}
          onSeleccion={onSeleccion} onResaltar={onResaltar} />
      ))}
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

function Constelacion({ c, activa, resaltada, onSeleccion, onResaltar }) {
  const semilla = c.estrellas[0];
  const fragmentos = c.estrellas.slice(1);
  const maxY = Math.max(...c.estrellas.map((e) => e.y));
  const xs = c.estrellas.map((e) => e.x);
  const etiquetaX = Math.min(ANCHO - 110, Math.max(110, (Math.min(...xs) + Math.max(...xs)) / 2));
  const etiquetaY = Math.min(ALTO - 30, maxY + 34);

  let nombre = null;
  let leyenda = null;
  if (c.estado === "completa") {
    nombre = c.nombre;
    leyenda = `${fragmentos.length} estrellas · ${c.uso.output_tokens} tokens · ${euros(c.uso.cost)} €`;
  } else if (c.estado === "error") {
    nombre = "COLAPSADA";
    leyenda = `sin respuesta tras ${c.reintentos.length + 1} intentos`;
  } else if (c.estado === "bloqueada") {
    nombre = "NO NACIDA";
    leyenda = "validar() la detuvo antes de salir";
  }

  return (
    <g className={`constelacion ${c.estado} ${activa ? "activa" : "lejana"}`}
      onClick={() => onSeleccion(c.id)} role="button" tabIndex={0}
      aria-label={`Constelación ${c.nombre}`}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onSeleccion(c.id); }}>

      {c.reintentos.map((r, k) => <Cometa key={k} destino={semilla} semilla={hash(c.id + k)} reintento={r} />)}

      <g className="aristas">
        {fragmentos.map((e, k) => {
          const o = c.estrellas[e.desde];
          const largo = Math.hypot(e.x - o.x, e.y - o.y);
          const ultima = c.cortada && k === fragmentos.length - 1;
          return (
            <line key={k} x1={o.x} y1={o.y} x2={e.x} y2={e.y}
              className={`arista ${ultima ? "cortada" : ""}`}
              style={{ "--largo": largo }} />
          );
        })}
      </g>

      <g className="estrellas" filter={activa ? "url(#brillo)" : undefined}>
        <circle className="semilla-halo" cx={semilla.x} cy={semilla.y} r={14} />
        <circle className="semilla" cx={semilla.x} cy={semilla.y} r={3.6} />
        {fragmentos.map((e, k) => (
          <circle key={k} className={`estrella ${resaltada === k ? "resaltada" : ""}`}
            cx={e.x} cy={e.y} r={resaltada === k ? e.radio + 2.5 : e.radio} />
        ))}
      </g>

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
