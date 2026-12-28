import { t as tr } from "./idioma";
// Los botones de inspección sustituyen temporalmente incluso a operaciones deshabilitadas.
import { aviso, doc, el } from "./beta";
import { buscarDestinos } from "./busqueda";
import { navegar } from "./editor";
import { ubicacionAccion } from "./grafo-mapa";

const controles = () => [
  {id:"save", nombre:tr("Guardar","Save")},
  {id:"mapear", nombre:tr("Actualizar mapa","Update map")},
  {id:"menuArchivos", nombre:tr("Documentos","Documents")},
];
let inspeccionando = false;
let turno = 0;
function modo(activo: boolean) {
  turno++;
  inspeccionando = activo;
  document.body.classList.toggle("inspeccionando", activo);
  el("inspeccionar").setAttribute("aria-pressed", String(activo));
  el("destinosInspeccion").replaceChildren();
}

async function explicar(nombre: string) {
  modo(false);
  el("inspeccionar").focus();
  const origen = doc, peticion = turno;
  try {
    const par = [["Actualizar mapa","Update map"], ["Mapear repo","Map repository"],
      ["Guardar","Save"], ["Documentos","Documents"]].find(nombres => nombres.includes(nombre));
    const otro = par?.find(n => n !== nombre);
    const etiquetas = Object.values(doc?.mapa?.acciones ?? {}).flatMap(f => [f.nombre, ...(f.controles ?? [])]);
    // Dejar al buscador resolver los homónimos, también en mapas del otro idioma.
    const consulta = await buscarDestinos(otro && !etiquetas.includes(nombre) && etiquetas.includes(otro) ? otro : nombre);
    if (doc !== origen || peticion !== turno) return;
    const mapa = origen?.mapa;
    const destinos = consulta.resultados.filter(r => !r.paso_id && ["identidad","acción","rótulo equivalente"].includes(r.motivo));
    if (!mapa || !destinos.length) {
      aviso(tr("Este control no tiene un flujo documentado.","This control has no documented flow."));
      return;
    }
    const abrir = (id:string) => {
      modo(false);
      navegar(ubicacionAccion(mapa,id), null, {accion:id,relaciones:[]});
      aviso(tr("Flujo de ","Flow for ") + nombre);
    };
    if (destinos.length === 1) abrir(destinos[0].accion_id);
    else {
      aviso(tr("Elige qué acción quieres entender.","Choose the action you want to understand."));
      for (const r of destinos) {
        const opcion = document.createElement("button");
        opcion.textContent = r.nombre + " · " + r.accion_id;
        opcion.onclick = () => abrir(r.accion_id);
        el("destinosInspeccion").append(opcion);
      }
    }
  } catch (e) { if (doc === origen && peticion === turno) aviso(String(e)); }
}

export function prepararInspeccion() {
  const selector = el<HTMLButtonElement>("inspeccionar");
  selector.onclick = () => {
    modo(!inspeccionando);
    aviso(inspeccionando ? tr("Elige el control que quieres entender.","Choose the control you want to understand.") : tr("Inspección cerrada.","Inspection closed."));
  };
  for (const {id,nombre} of controles()) {
    const real = el(id);
    real.classList.add("operacion-inspeccionable");
    const ayuda = document.createElement("button");
    ayuda.type = "button";
    ayuda.className = "objetivo-inspeccion";
    ayuda.textContent = nombre;
    ayuda.setAttribute("aria-label", tr("Ver flujo de ","View flow for ") + nombre);
    function nombreVisible() {
      return id === "mapear" && !doc?.mapa ? tr("Mapear repo","Map repository") : controles().find(c => c.id === id)!.nombre;
    }
    const rotular = () => {
      ayuda.textContent = nombreVisible();
      ayuda.setAttribute("aria-label", tr("Ver flujo de ","View flow for ") + nombreVisible());
    };
    selector.addEventListener("click", rotular);
    window.addEventListener("filum-idioma", rotular);
    ayuda.onclick = () => void explicar(nombreVisible());
    real.after(ayuda);
  }
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    turno++;
    if (inspeccionando || el("destinosInspeccion").childElementCount) {
      modo(false);
      selector.focus();
      aviso(tr("Inspección cerrada.","Inspection closed."));
    }
  });
  el("verFlujoMapa").onclick = () => void explicar(tr("Actualizar mapa","Update map"));
}

export function cerrarInspeccion() { modo(false); }
