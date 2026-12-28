import { idioma, t } from "./idioma";
import { contextoManual } from "./subflujos";
import {comparacionMapa} from "./cambios-mapa";
import { perfiles } from "./perfil";
import { incorporarContrato, origenSeleccionado, mostrarRevision, type LecturaContrato, type Contrato } from "./contratos";
import { indiceMapa, lecturaDe } from "./lenguaje-mapa";
import {
  api, ErrorLocal,
  aviso,
  cambio,
  doc,
  el,
  nombre,
  mostrar,
  ramaActual,
  type Propuesta,
} from "./beta";
import { dibujarCambio, terminarTrazo } from "./lapiz";
import { navegar, abrirSubflujo, seleccion, grupo, ramaResaltada, recorridoCompartido } from "./editor";
import { ubicacionAccion, responsabilidad } from "./grafo-mapa";
import {
  camino, manual, capa, bloqueado, prepararEdicion, observada,
  canonica,
  consulta,
  guardarNivel,
  idTrazo,
  proyeccion,
  vistaDocumento,
} from "./mapa";
let sesion = "",
  version = "",
  cola = Promise.resolve(),
  temporizador: number | undefined;
let indiceEnviado="";
let fichaEnviada:ReturnType<typeof canonica>;
let recibido: string | null = null;
let consultando = false,
  resolviendo = false;
export function compartirComparacion(){if(sesion&&doc)compartir(false);}
window.addEventListener("filum-idioma", compartirComparacion);
function compartir(activar: boolean) {
  if (!doc) return;
  const token = sesion;
  const { mapa, niveles, disenos, subflujos, ...documento } = vistaDocumento(doc);
  const ficha = canonica(seleccion);
  const nivelId = proyeccion?.nivel.tipo === "accion" ? proyeccion.nivel.id : undefined;
  const actual = nivelId ? doc.mapa?.acciones[nivelId] : undefined;
  const elemento = seleccion ? proyeccion?.elementos.get(seleccion) : undefined;
  const conexion = elemento?.tipo === "relacion" ? (observada ?? documento).conexiones.find((c) => c.id === seleccion) : undefined;
  const paso = (observada ?? documento).pasos.find(p => p.id === seleccion);
  const pasoLocal = !elemento && nivelId ? documento.pasos.find(p=>p.id===seleccion) : undefined;
  const detalle = elemento?.tipo === "relacion" ? {
    id: elemento.id,
    desde: elemento.desde,
    hasta: elemento.hasta,
    tipo: elemento.clase,
    etiqueta: conexion?.etiqueta,
    relaciones: elemento.relaciones,
  } : elemento?.tipo === "paso" ? {
    ...elemento.paso, nombre: paso?.nombre, regla: paso?.regla,
    desenlaces: actual?.flujo?.desenlaces?.filter(d => d.paso === elemento.id),
    relaciones: Array.from(proyeccion?.elementos.values() ?? []).flatMap((e) =>
      e.tipo === "relacion" && (e.desde === elemento.id || e.hasta === elemento.id)
        ? e.relaciones
        : [],
    ),
  } : elemento?.tipo === "responsabilidad" && doc.mapa
    ? responsabilidad(doc.mapa, seleccion)
    : pasoLocal && {id:pasoLocal.id, nombre:pasoLocal.nombre, regla:pasoLocal.regla, fuentes:[]};
  const indice=doc.mapa ? indiceMapa(doc) : undefined;
  const vista = structuredClone({
    idioma: idioma(),
    sesion,
    version,
    nombre,
    rama: ramaActual(),
    seleccion,
    seleccionados: [...grupo],
    resaltado: ramaResaltada,
    recorrido: recorridoCompartido,
    version_fuentes: doc.mapa?.version,
    comparacion_mapa:comparacionMapa,
    indice_version:indice?.datos.length ? indice.version : undefined,
    lectura: lecturaDe(actual, observada?.pasos ?? documento.pasos),
    desenlaces: actual?.flujo?.desenlaces ?? [],
    documento: {...documento, formato: doc.formato, contratos: doc.contratos, ejecuciones:doc.ejecuciones},
    origen: origenSeleccionado(doc, seleccion),
    procedencia: doc.mapa?.origen,
    ...(camino===null && {accion:contextoManual(doc,manual)}),
    ...(doc.mapa &&
      camino !== null && {
        accion: { id: ficha?.id ?? null, consulta, capa, bloqueado:bloqueado(),
          ...(nivelId && capa==="propuesta" && !bloqueado() && doc.disenos?.[nivelId] &&
            {diseno:{antes:doc.disenos[nivelId].antes,despues:doc.disenos[nivelId].despues}}), ...(proyeccion?.nivel.tipo === "accion" && {presentacion: proyeccion.resumen ? "ficha" : "recorrido"}) },
      }),
    ...(proyeccion && {
      nivel: proyeccion.nivel,
      elemento: elemento ? {id:seleccion, tipo:elemento.tipo} : pasoLocal && {id:seleccion, tipo:"paso"},
      detalle,
    }),
  });
  const confirmacion = recibido;
  cola = cola.then(async () => {
    if (token !== sesion) return;
    try {
      const publicar=(completo:boolean)=>{
        // Sólo los pasos de una acción estructurada comparten la ficha del nivel.
        const reutilizar=!completo && !!vista.indice_version && vista.nivel?.tipo==="accion"
          && !!ficha && fichaEnviada===ficha && ficha.id===vista.nivel.id;
        return api("/api/sesion", {
          activar, recibido:confirmacion, reutilizar_ficha:reutilizar,
          vista:{...vista,ficha:reutilizar ? undefined : ficha,indice:completo ? indice?.datos : undefined}
        });
      };
      try { await publicar(activar || indiceEnviado!==indice?.version); }
      catch(e){ if (!(e instanceof ErrorLocal) || e.recuperar !== "indice") throw e; await publicar(true); }
      if (token===sesion) {
        indiceEnviado=indice?.version??"";
        fichaEnviada=ficha;
      }
      if (activar && token === sesion) void perfiles().catch(() => {});
      if (token === sesion)
        el("compartido").textContent = t("Pizarra MCP · ", "MCP board · ") + nombre;
    } catch (e) {
      if (token === sesion) el("compartido").textContent = String(e);
    }
  });
}
export function activar() {
  clearTimeout(temporizador);
  terminarTrazo();
  recibido = null;
  fichaEnviada=undefined;
  sesion = crypto.randomUUID();
  version = crypto.randomUUID();
  compartir(true);
}
export function sesionActual() { return sesion; }
export function sincronizar() {
  if (!sesion) return;
  version = crypto.randomUUID();
  clearTimeout(temporizador);
  temporizador = window.setTimeout(() => compartir(false), 35);
}
export async function identidadCompartida() {
  if (!doc) throw new Error(t("Abre un documento en el pizarrón.", "Open a document on the board."));
  const identidad = {sesion, version, documento_id:doc.id};
  clearTimeout(temporizador);
  compartir(false);
  await cola;
  if (sesion !== identidad.sesion || version !== identidad.version)
    throw new Error(t("Cambió la selección. Vuelve a revisar la ficha.", "The selection changed. Review the details again."));
  return identidad;
}
async function novedades() {
  if (!sesion || !doc || consultando || resolviendo) return;
  consultando = true;
  const token = sesion,
    revision = version;
  try {
    const entrega = await api<{
      version_base: string;
      cambio: Propuesta;
    } | {
      version_base: string;
      accion_id: string;
      paso_id?: string;
      origen_id?: string;
      guia?:string;
      relaciones?: string[];
      tramos?: {accion_id:string; relaciones:string[]}[];
    } | { version_base:string; subflujo_de:string|null; operacion:string } | { version_base:string; revisar:LecturaContrato; operacion:string } | { version_base:string; contrato:Contrato; operacion:string } | null>("/api/propuesta?sesion=" + token);
    if (sesion !== token || version !== revision || resolviendo || !entrega)
      return;
    if ("accion_id" in entrega) {
      if (entrega.version_base === revision && doc.mapa?.acciones[entrega.accion_id]) {
        const id = entrega.accion_id;
        let ruta = camino?.at(-1) === id ? camino : ubicacionAccion(doc.mapa, id);
        const origen = entrega.origen_id;
        if (origen && origen !== id && doc.mapa.acciones[origen]) {
          const previa = camino?.at(-1) === origen ? camino : ubicacionAccion(doc.mapa, origen);
          ruta = [...previa, id];
        }
        if(entrega.tramos?.length) {
          const ids=entrega.tramos.map(t=>t.accion_id);
          ruta=[...ubicacionAccion(doc.mapa,ids[0]),...ids.slice(1)];
        }
        navegar(ruta, entrega.paso_id, {guia:entrega.guia,accion:id, relaciones:entrega.relaciones ?? [],tramos:entrega.tramos});
      }
      return;
    }
    if ("subflujo_de" in entrega) {
      if (recibido!==entrega.operacion && version===entrega.version_base) {
        recibido=entrega.operacion;
        abrirSubflujo(entrega.subflujo_de);
      }
      compartir(false);
      return;
    }
    if ("revisar" in entrega) {
      if (recibido !== entrega.operacion && entrega.version_base === version) {
        recibido = entrega.operacion;
        mostrarRevision(entrega.revisar);
        mostrar();
        aviso(t("Revisa el contrato que te muestra el chat.", "Review the contract from the chat."));
      }
      compartir(false);
      return;
    }
    if ("contrato" in entrega) {
      if (recibido !== entrega.operacion && entrega.version_base === version) {
        incorporarContrato(entrega.contrato);
        recibido = entrega.operacion;
        version = crypto.randomUUID();
        cambio(false);
        mostrar();
        aviso(t("Contrato actualizado. Guarda para conservarlo.", "Contract updated. Save to keep it."));
      }
      compartir(false);
      return;
    }
    const p = entrega.cambio;
    if (recibido === p.id) {
      compartir(false);
      return;
    }
    if (entrega.version_base !== version) {
      compartir(false);
      return;
    }
    aplicar(p);
    recibido = p.id;
    version = p.id;
    compartir(false);
  } catch (e) {
    if (token === sesion) el("compartido").textContent = String(e);
  } finally {
    consultando = false;
  }
}
window.setInterval(() => void novedades(), 500);
function aplicar(p: Propuesta) {
  if (!doc || !prepararEdicion()) return;
  const visible = vistaDocumento(doc);
  visible.pasos = structuredClone(p.resultado.pasos);
  visible.conexiones = structuredClone(p.resultado.conexiones);
  visible.ultima = { ...p, editados: {} };
  if (visible.formato === 1) visible.formato = 2;
  guardarNivel();
  dibujarCambio(idTrazo(doc.id), p, seleccion);
  cambio(false);
  mostrar();
  aviso((p.agente || "Codex") + " · " + p.resumen);
}
export async function decidir(aceptar: boolean) {
  if (resolviendo || !doc) return;
  const visible = vistaDocumento(doc);
  if (!visible.pendiente) return;
  const propuesta = visible.pendiente,
    token = sesion,
    rev = version;
  resolviendo = true;
  clearTimeout(temporizador);
  compartir(false);
  try {
    await cola;
    if (rev !== version || token !== sesion) return;
    const nuevaVersion = await api<string>("/api/resolver", {
      sesion,
      version,
      propuesta: propuesta.id,
      aceptar,
    });
    if (token !== sesion) return;
    if (rev !== version) {
      compartir(false);
      return;
    }
    delete visible.pendiente;
    if (aceptar) aplicar(propuesta);
    else guardarNivel();
    version = nuevaVersion;
    compartir(false);
    cambio(false);
    mostrar();
    aviso(
      aceptar
        ? t("Propuesta aceptada. Guarda cuando quieras.", "Proposal accepted. Save whenever you like.")
        : t("Propuesta rechazada.", "Proposal rejected."),
    );
  } finally {
    resolviendo = false;
  }
}

// Dejar una pestaña no equivale a dejar una selección compartida. La sesión
// evita que un cierre tardío retire la pizarra de otra pestaña.
window.addEventListener("pagehide", () => {
  if (sesion) navigator.sendBeacon("/api/sesion/cerrar",
    new Blob([JSON.stringify({sesion})],{type:"application/json"}));
});
window.addEventListener("pageshow", (evento) => {
  if (evento.persisted && doc) activar();
});
