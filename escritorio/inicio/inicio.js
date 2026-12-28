const invoke = window.__TAURI__.core.invoke;
const el = id => document.getElementById(id);
let anterior;
const control = el("idioma");
const aviso = el("errorInicio");
function mostrarError(origen, mensaje) {
  // El aviso de conexión se actualiza al volver del diálogo de archivos.
  // El fallo de la operación debe seguir visible junto al control usado.
  const grupo = origen.closest(".idioma, #opciones") ?? origen;
  grupo.after(aviso);
  aviso.textContent = String(mensaje);
  aviso.scrollIntoView({block:"nearest"});
}
const textos = Array.from(document.querySelectorAll("[data-en]"), nodo => [nodo, nodo.textContent]);
let actual;
let preferencia = "auto";
let consulta = 0;
function aplicar(valor) {
  control.value = valor ?? "auto";
  preferencia = control.value;
  const sistema = /^es(?:-|$)/i.test(navigator.language) ? "es" : "en";
  actual = control.value === "auto" ? sistema : control.value;
  document.documentElement.lang = actual;
  for (const [nodo, es] of textos) nodo.textContent = actual === "en" ? nodo.dataset.en : es;
  document.querySelector(".ejemplo").setAttribute("aria-label", document.querySelector(".ejemplo b").textContent);
}
aplicar("auto");
control.onchange = async () => {
  ++consulta;
  control.disabled = true;
  try {
    await invoke("elegir_idioma", { preferencia: control.value });
    aplicar(control.value);
    aviso.textContent = "";
  } catch {
    control.value = preferencia;
    mostrarError(control, actual === "es" ? "No se pudo guardar el idioma." : "Could not save the language.");
  } finally {
    control.disabled = false;
    await cargar();
  }
};
function rutaVisible(ruta) {
  if (/^\\\\\?\\UNC\\/i.test(ruta)) return "\\\\" + ruta.slice(8);
  return /^\\\\\?\\[a-z]:\\/i.test(ruta) ? ruta.slice(4) : ruta;
}
async function cargar(){
  try {
    if (control.disabled) return;
    const id = ++consulta;
    const r = await invoke("conexion");
    if (id !== consulta) return;
    aplicar(r.idioma);
    const en = actual === "en";
    el("mcp").textContent = r.url + "\n\nCodex CLI\ncodex mcp add filum --url " + r.url;
    el("conexion").textContent = en
      ? (r.hace == null ? "MCP ready · Connect a chat" :
        r.hace < 60 ? "MCP · Active in the last minute" : "Last MCP request " + Math.floor(r.hace / 60) + " min ago")
      : r.hace==null ? "MCP disponible · Conectar un chat" :
      r.hace < 60 ? "MCP · Actividad en el último minuto" : "Última consulta MCP hace "+Math.floor(r.hace/60)+" min";
    el("estado").textContent = !r.ocupado ? "" : en
      ? "Port " + r.ocupado + " is busy. Filum is using " + new URL(r.url).port + "."
      : "El puerto " + r.ocupado + " está ocupado. Filum usa " + new URL(r.url).port + ".";
    if(JSON.stringify(r.recientes)===anterior)return;
    anterior=JSON.stringify(r.recientes);
    el("lista").replaceChildren(...r.recientes.map(item=>{
      const b=document.createElement("button"), sitio=document.createElement("span");
      b.dataset.op=item.op;
      const nombre=document.createElement("strong");
      nombre.textContent=item.nombre;
      sitio.textContent=rutaVisible(item.ubicacion);
      b.title=sitio.textContent;
      b.append(nombre,sitio);
      return b;
    }));
    el("recientes").hidden=!r.recientes.length;
  }catch(e){el("estado").textContent=String(e);}
}
document.querySelector(".practica").addEventListener("toggle",e=>{
  if(e.currentTarget.open)e.currentTarget.scrollIntoView({block:"nearest"});
});
window.addEventListener("focus",cargar);
cargar();
document.querySelector("main").onclick = async e => {
  const boton = e.target.closest("button[data-op]");
  if (!boton || boton.disabled) return;
  boton.disabled = true;
  try { aviso.textContent = ""; await invoke("elegir",{op:boton.dataset.op, idioma:actual}); await cargar(); }
  catch(error) { mostrarError(boton, error); }
  finally { boton.disabled = false; }
};
