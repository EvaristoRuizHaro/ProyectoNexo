// Llamadas al servidor Python (servidor.py).

export async function obtenerEstado() {
  const r = await fetch("/api/estado");
  if (!r.ok) throw new Error("No responde el servidor. ¿Has lanzado python servidor.py?");
  return r.json();
}

export async function obtenerUso(simulado) {
  const r = await fetch(`/api/uso?simulado=${simulado ? 1 : 0}`);
  return r.ok ? r.json() : null;
}

export class PeticionBloqueada extends Error {}

// Envía la conversación y entrega cada evento SSE a `alEvento` en cuanto llega.
// Si validar() la rechaza, lanza PeticionBloqueada: no ha salido hacia la API.
// Con `senal` (AbortController.signal) se puede cortar a mitad: lanza un AbortError.
export async function enviarChat(peticion, alEvento, senal) {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(peticion),
    signal: senal,
  });
  if (!r.ok) {
    const datos = await r.json().catch(() => ({}));
    if (datos.bloqueada) throw new PeticionBloqueada(datos.error);
    throw new Error(datos.error || `Error ${r.status}`);
  }
  const lector = r.body.getReader();
  const decodificador = new TextDecoder();
  let bufer = "";
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    bufer += decodificador.decode(value, { stream: true });
    let corte;
    while ((corte = bufer.indexOf("\n\n")) >= 0) {
      const bloque = bufer.slice(0, corte);
      bufer = bufer.slice(corte + 2);
      for (const linea of bloque.split("\n")) {
        if (linea.startsWith("data:")) alEvento(JSON.parse(linea.slice(5)));
      }
    }
  }
}
