import "./portada";
import { idioma, t } from "./idioma";
import { rutaVisible } from "./ruta-visible";
import { mostrarVinculo } from "./vinculo";
import { clientesMcp } from "./clientes-mcp";
import { nombrePerfil } from "./perfil";
import { montarConfiguracion } from "./configuracion";
import { activar, sincronizar } from "./compartir";
import { recoger, type Recibo } from "./recibos";
import { mostrarRevision } from "./contratos";
import "./taller.css";
import "./recorrido.css";
import "./inicio.css";
import {pedido} from "./ejemplo";
import { configurarMovimiento } from "./movimiento";
import { foto, confirmarFoto, invalidarDiseno } from "./guardado";
import { pintarEditor } from "./editor";
import { cerrarInspeccion, prepararInspeccion } from "./inspeccion";
import { iniciarMapeo, reiniciarMapa, type Mapa, type Nivel } from "./mapa";
declare global {
  interface Window {
    filumEscritorio?: {libre: boolean; solicitarCierre?: () => void};
    __TAURI__?: {core: {invoke<T>(cmd: string, args?: Record<string,unknown>):Promise<T>}};
  }
}
export interface Paso {
  id: string;
  tipo: "accion" | "decision" | "resultado";
  nombre: string;
  x: number;
  y: number;
  regla: string;
  motivo: string;
  borrador: string;
  fuente: string;
}
export interface Conexion {
  id: string;
  desde: string;
  hasta: string;
  etiqueta: string;
}
export type Grafo = { pasos: Paso[]; conexiones: Conexion[] };
export type Propuesta = {
  agente?: string;
  id: string;
  resumen: string;
  base: Grafo;
  resultado: Grafo;
};
export interface Documento {
  ejecuciones?: Recibo[];
  contratos?: import("./contratos").Contrato[];
  pendiente?: Propuesta;
  ultima?: import("./intervencion").Intervencion;
  formato: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  subflujos?: import("./subflujos").Subflujo[];
  disenos?: Record<string, {version:string; antes:Grafo; despues:Grafo; ultima?:import("./intervencion").Intervencion}>;
  id: string;
  pasos: Paso[];
  conexiones: Conexion[];
  mapa?: Mapa;
  niveles?: Record<string, Nivel>;
}
export const el = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export class ErrorLocal extends Error {
  constructor(mensaje: string, readonly estado: number, readonly colision: boolean, readonly recuperar: string | null = null, readonly comparacion: string | null = null) {
    super(mensaje);
  }
}
export async function api<T>(ruta: string, datos?: unknown, sesion?: string): Promise<T> {
  const headers: Record<string,string> = {"X-Filum-Idioma": idioma()};
  if (sesion) headers["X-Filum-Sesion"] = sesion;
  if (datos !== undefined) headers["Content-Type"] = "application/json";
  const resp = await fetch(
    ruta,
    datos === undefined
      ? { headers }
      : {
          method: "POST",
          headers,
          body: JSON.stringify(datos),
        },
  ).catch(error => {
    if (ruta === "/api/documentos/guardar" && error instanceof TypeError) {
      throw new ErrorLocal(t("No se pudo confirmar el guardado. Tu edición sigue aquí. Vuelve a intentarlo.", "Could not confirm the save. Your edits are still here. Try again."), 0, false);
    }
    throw error;
  });
  if (!resp.ok) throw new ErrorLocal(await resp.text(), resp.status,
    resp.status === 409 && resp.headers.get("X-Filum-Conflicto") === "archivo",
    resp.headers.get("X-Filum-Recuperar"), resp.headers.get("X-Filum-Comparacion"));
  return resp.json();
}
interface Catalogo {
  practica?:boolean;
  repo: string;
  con_repo: boolean;
  rama: string;
  archivos: string[];
  ignorados: string[];
  avisos: string[];
  legado: boolean;
  inicial: string | null;
}
interface Lectura {
  base: string;
  documento: Documento;
}
let catalogo: Catalogo;
export let doc: Documento | null = null;
export let nombre = "",
  sucio = false;
let base: string | null = null;
let idSustituido: string | undefined;
let guardando: Documento | null = null;
// Una elección o edición posterior invalida cualquier lectura aún en curso.
let aperturaPendiente: symbol | null = null;
function estadoGuardar(estado: "normal" | "escribiendo" | "listo" | "error") {
  const boton = el<HTMLButtonElement>("save");
  if (estado === "normal" && !el("recuperarDocumento").hidden) estado = "error";
  boton.dataset.estado = estado;
  boton.disabled = !doc || guardando === doc;
  boton.textContent = {
    normal: t("Guardar", "Save"),
    escribiendo: t("Guardando…", "Saving…"),
    listo: t("✓ Guardado", "✓ Saved"),
    error: t("Reintentar guardado", "Retry save"),
  }[estado];
  if (estado === "listo") boton.setAttribute("aria-label", t("Guardado", "Saved"));
  else boton.removeAttribute("aria-label");
}

function problemaGuardado(error: unknown) {
  const texto = error instanceof Error ? error.message : String(error);
  const conflicto = error instanceof ErrorLocal && error.colision;
  el("explicacionGuardado").textContent = conflicto
    ? t("Otra versión en disco. Guarda tu edición con otro nombre para conservar las dos.", "A different version is on disk. Save under another name to keep both.")
    : texto;
  el("copiarMiEdicion").hidden = !conflicto;
  el("recuperarDocumento").hidden = false;
  estadoGuardar("error");
  aviso(texto);
}
el("cerrarRecuperacion").onclick = () => {
  el("recuperarDocumento").hidden = true;
  el("save").focus();
};
el("copiarMiEdicion").onclick = () => {
  const campo = el<HTMLInputElement>("nombreCopia");
  const raiz = Array.from((nombre.split("/").pop() || nombre).slice(0, -6)).slice(0, 53).join("") + t("-copia", "-copy");
  let propuesta = raiz;
  for (let n = 2; catalogo.archivos.includes(propuesta+".filum"); n++) propuesta = raiz+"-"+n;
  campo.value = propuesta;
  el("errorCopia").textContent = "";
  menuArchivos(true);
  campo.focus();
  campo.select();
};
export function aviso(s: string) {
  el("estadoBeta").textContent = s;
}
export function ramaActual() {
  return catalogo.rama;
}
export function tieneRepo() {
  return catalogo?.con_repo === true;
}
export function cambio(publicar = true) {
  if (doc) invalidarDiseno(doc);
  aperturaPendiente = null;
  if (publicar) sincronizar();
  sucio = true;
  if (guardando !== doc) estadoGuardar("normal");
  aviso(t("Cambios por guardar.", "Unsaved changes."));
}
export function mostrar() {
  el("titulo").textContent = nombre;
  el("titulo").title=nombre;
  document.body.toggleAttribute("data-sin-archivo", base===null);
  el<HTMLButtonElement>("save").disabled = !doc || guardando === doc;
  el("inspeccionar").hidden = !doc;
  el("verFlujoMapa").hidden = Object.values(doc?.mapa?.acciones ?? {}).filter(f =>
    [f.nombre,...(f.controles ?? [])].some(s => ["actualizar mapa", "update map"].includes(s.toLowerCase()))).length !== 1;
  pintarEditor();
}
prepararInspeccion();
configurarMovimiento(el<HTMLInputElement>("reducirMovimiento"));
if (window.filumEscritorio) {
  el("inicioEscritorio").hidden = false;
  el("inicioEscritorio").onclick = () => tarea(async () => { await window.__TAURI__?.core.invoke("volver_inicio"); });
}
function menuArchivos(abierto: boolean) {
  el("biblioteca").hidden = !abierto;
  el("menuArchivos").setAttribute("aria-expanded", String(abierto));
}
el("menuArchivos").onclick = () => {
  if (!doc || el("biblioteca").hidden) {
    menuArchivos(true);
    el("nombre").focus();
  } else menuArchivos(false);
};
el("mapear").onclick = iniciarMapeo;
document.addEventListener("keydown", (e) => {
  if (doc && e.key === "Escape" && !el("biblioteca").hidden) {
    menuArchivos(false);
    el("menuArchivos").focus();
  }
});
export function usar(n: string, d: Documento, b: string | null, sustituye?: string) {
  aperturaPendiente = null;
  el("errorApertura").hidden = el("reintentarApertura").hidden = true;
  cerrarInspeccion();
  nombre = n;
  doc = d;
  reiniciarMapa(d);
  el("recuperarDocumento").hidden = true;
  el("errorCopia").textContent = "";
  estadoGuardar("normal");
  base = b;
  idSustituido = sustituye;
  sucio = b === null;
  if (!sucio) confirmarFoto(d, foto(d));
  document.body.classList.add("con-documento");
  el("copiarDocumento").hidden = el("vaciarDocumento").hidden = false;
  el<HTMLInputElement>("nombreCopia").value = "";
  menuArchivos(false);
  mostrarRevision();
  mostrar();
  activar();
  mostrarVinculo();
  aviso(sucio ? t("Documento por guardar.", "Unsaved document.") : t("Documento abierto.", "Document opened."));
}
function descartar() {
  return (
    !sucio ||
    confirm(t("¿Descartar los cambios pendientes para cambiar de documento?", "Discard unsaved changes and switch documents?"))
  );
}
export function tarea(fn: () => Promise<void>) {
  void fn().catch((e) => aviso(String(e.message ?? e)));
}
function recientes(){
  const clave="filum.recientes."+catalogo.repo;
  let lista:string[]=[];
  try {const v=JSON.parse(localStorage.getItem(clave)??"[]"); if(Array.isArray(v)) lista=v.filter(n=>catalogo.archivos.includes(n));}catch{}
  return {lista,clave};
}
function recordar(n:string){
  const {lista,clave}=recientes();
  try {localStorage.setItem(clave, JSON.stringify([n,...lista.filter(i=>i!==n)].slice(0,6)));}catch{}
}
function listarArchivos() {
  const orden=recientes().lista;
  el("tituloArchivos").hidden=!catalogo.archivos.length;
  el("archivos").replaceChildren(
    ...[...new Set([...orden,...catalogo.archivos])].map((n)=>{
      const b=document.createElement("button");
      b.textContent=n;
      b.setAttribute("aria-label",n);
      if(orden.includes(n)) b.dataset.reciente="true";
      b.onclick=()=>tarea(()=>abrirDocumento(n));
      return b;
    })
  );
}
async function lista() {
  const actual = await api<Catalogo>("/api/documentos");
  if (doc && catalogo.rama !== actual.rama)
    throw new Error(
      t("Cambió la rama. Vuelve a la rama original para continuar.", "The branch changed. Switch back to the original branch to continue."),
    );
  catalogo = actual;
  el("repo").textContent = rutaVisible(catalogo.repo);
  mostrarVinculo();
  el("importar").hidden = !catalogo.legado;
  el("explorarCarpeta").hidden=!catalogo.con_repo;
  el("proyectoPizarras").hidden = !catalogo.con_repo;
  const avisos = [...catalogo.avisos];
  if (catalogo.ignorados.length)
    avisos.push(t("Git ignora ", "Git ignores ") + catalogo.ignorados.join(", ") + t(". Revisa qué vas a compartir antes de enviar el proyecto.", ". Check what you want to share before sending the project."));
  el("avisosCatalogo").textContent = avisos.join(" ");
  el("avisosCatalogo").hidden = !avisos.length;
  listarArchivos();
}
el("registrarPizarra").onsubmit = async (e) => {
  e.preventDefault();
  const campo = el<HTMLInputElement>("rutaRegistrada"), estado = el("registroPizarra");
  const boton = el("registrarPizarra").querySelector("button")!;
  const n = campo.value.trim().replaceAll("\\", "/");
  boton.disabled = true;
  estado.textContent = "";
  try {
    const nuevo = await api<boolean>("/api/documentos/registrar", {nombre:n,rama:catalogo.rama});
    await lista();
    estado.textContent = nuevo ? t("Pizarra añadida.", "Board added.") : t("La pizarra ya está en el proyecto.", "The board is already in the project.");
    campo.value = "";
    Array.from(el("archivos").querySelectorAll("button")).find(b=>b.textContent===n)?.focus();
  } catch (e) {
    estado.textContent = e instanceof Error ? e.message : String(e);
  } finally {
    boton.disabled = false;
  }
};
async function leerParaAbrir<T>(ruta: string, datos: unknown): Promise<T | undefined> {
  if (!descartar()) return;
  const solicitud = Symbol();
  aperturaPendiente = solicitud;
  try {
    const respuesta = await api<T>(ruta, datos);
    if (aperturaPendiente === solicitud) return respuesta;
  } catch (error) {
    if (aperturaPendiente === solicitud) throw error;
  } finally {
    if (aperturaPendiente === solicitud) aperturaPendiente = null;
  }
}
async function abrirDocumento(n: string) {
  const r = await leerParaAbrir<Lectura>("/api/documentos/abrir", {
    nombre: n,
    rama: catalogo.rama,
  });
  if (!r) return;
  usar(n, r.documento, r.base);
  recordar(n);
  listarArchivos();
}
function nuevo() {
  return {
    formato: 2 as const,
    id: crypto.randomUUID(),
    pasos: [],
    conexiones: [],
  };
}
function empezar(nombre: string, contenido: Documento = nuevo()) {
  let n=nombre+".filum";
  for(let i=2;catalogo.archivos.includes(n);i++) n=nombre+"-"+i+".filum";
  if(descartar()) usar(n,contenido,null);
}
el("explorarCarpeta").onclick=()=>{
  empezar(t("mapa-del-repo", "repository-map"));
  aviso(t("Pulsa Mapear repo para que ", "Click Map repository to let ")+nombrePerfil()+t(" lea esta carpeta.", " read this folder."));
};
el("sesionLibre").onclick=()=>empezar(t("Sin título", "Untitled"));
el("ejemploPedido").onclick=()=>empezar(t("pedido", "order"),pedido());
function destino(campo = "nombre") {
  const raw = el<HTMLInputElement>(campo).value.trim();
  if (!raw || raw.startsWith(".") || /[\\/]/.test(raw))
    throw new Error(t("Escribe un nombre de archivo.", "Enter a file name."));
  const n = raw.endsWith(".filum") ? raw : raw + ".filum";
  if (catalogo.archivos.includes(n))
    throw new Error(campo === "nombreCopia" ? nombreOcupado() : t("Ya existe ese archivo.", "That file already exists."));
  return n;
}
const nombreOcupado = () => t("Ese nombre ya está ocupado. Elige otro para conservar ambas versiones.", "That name is taken. Choose another to keep both versions.");
el("nombreCopia").oninput=()=>{el("errorCopia").textContent="";};
el("copiarDocumento").onsubmit = (e) => {
  e.preventDefault();
  tarea(async () => {
    if (!doc) return;
    const boton = el<HTMLFormElement>("copiarDocumento").querySelector("button")!;
    if (boton.disabled) return;
    const original = doc;
    boton.disabled = true;
    el("errorCopia").textContent = "";
    try {
      const n = destino("nombreCopia");
      if (n === nombre) throw new Error(nombreOcupado());
      await recoger(original);
      if (doc !== original) return;
      const contenido = JSON.stringify(original);
      const copia = structuredClone(original);
      copia.id = crypto.randomUUID();
      const r = await api<Lectura>("/api/documentos/guardar", {
        nombre:n, rama:ramaActual(), base:null, documento:copia,
      });
      if (doc !== original) return;
      if (JSON.stringify(original) === contenido) {
        usar(n, r.documento, r.base);
        aviso(t("Copia guardada como ", "Copy saved as ") + n + ".");
      } else {
        aviso(t("Copia guardada como ", "Copy saved as ") + n + t(". Tu edición posterior sigue abierta.", ". Your newer edits are still open."));
      }
      await lista();
    } catch (error) {
      if (doc !== original) return;
      const mensaje = error instanceof ErrorLocal && error.colision
        ? nombreOcupado() : error instanceof Error ? error.message : String(error);
      if(error instanceof ErrorLocal && error.estado===409 && !error.colision){
        problemaGuardado(error);
      }
      el("errorCopia").textContent = mensaje;
      aviso(t("No se guardó la copia. Tu edición sigue aquí.", "Could not save the copy. Your edits are still here."));
      const campo = el<HTMLInputElement>("nombreCopia");
      campo.focus();
      campo.select();
    } finally {
      boton.disabled = false;
    }
  });
};
el("vaciarDocumento").onclick = () => {
  if (!doc || !confirm(t("¿Quitar el dibujo, el mapa y todos los contratos de este documento? Se escribirá en disco cuando pulses Guardar.", "Remove the drawing, map and all contracts from this document? This will take effect on disk when you click Save."))) return;
  const anterior = base === null ? undefined : idSustituido ?? doc.id;
  usar(nombre, { ...nuevo(), formato: 5 }, base, anterior);
  cambio();
};
el("nuevo").onsubmit = (e) => {
  e.preventDefault();
  tarea(async () => {
    const n = destino();
    if (descartar()) usar(n, nuevo(), null);
  });
};
el("importar").onclick = () =>
  tarea(async () => {
    const n = destino();
    const d = await leerParaAbrir<{
      accion: string;
      regla: string;
      motivo: string;
      borrador: string;
    }>("/api/documentos/importar", { rama: catalogo.rama });
    if (!d) return;
    const v: Documento = nuevo();
    v.pasos.push({
      id: crypto.randomUUID(),
      tipo: "accion",
      nombre: d.accion,
      regla: d.regla,
      motivo: d.motivo,
      borrador: d.borrador,
      fuente: "",
      x: 80,
      y: 100,
    });
    usar(n, v, null);
  });
el("save").onclick = () => tarea(guardarDocumento);
async function guardarDocumento() {
  if (!doc || guardando === doc) return;
  const destino = doc;
  guardando = destino;
  estadoGuardar("escribiendo");
  aviso(t("Guardando documento…", "Saving document…"));
  try {
    await recoger(destino);
    if (doc !== destino) return;
    const copia = JSON.stringify(doc);
    const enviada = foto(doc);
    if (window.filumEscritorio?.libre && window.__TAURI__) {
      const guardado = await window.__TAURI__.core.invoke<boolean>("exportar_libre", {documento: destino, idioma: idioma()});
      if (doc !== destino) return;
      if (guardado) {
        confirmarFoto(doc, enviada);
        pintarEditor();
        el("recuperarDocumento").hidden = true;
        sucio = JSON.stringify(doc) !== copia;
        estadoGuardar(sucio ? "normal" : "listo");
        aviso(t("Documento guardado y abierto en su carpeta.", "Document saved and opened in its folder."));
      } else { estadoGuardar("normal"); aviso(t("Guardado cancelado. Tu dibujo sigue aquí.", "Save canceled. Your drawing is still here.")); }
      return;
    }
    const r = await api<Lectura>("/api/documentos/guardar", {
      nombre,
      rama: catalogo.rama,
      base,
      sustituye_id: idSustituido,
      documento: destino,
    });
    if (doc !== destino) return;
    base = r.base;
    confirmarFoto(doc, enviada);
    el("recuperarDocumento").hidden = true;
    document.body.removeAttribute("data-sin-archivo");
    recordar(nombre);
    idSustituido = undefined;
    sucio = JSON.stringify(doc) !== copia;
    doc.formato = Math.max(
      doc.formato,
      r.documento.formato,
    ) as Documento["formato"];
    estadoGuardar(sucio ? "normal" : "listo");
    aviso(sucio ? t("Cambios por guardar.", "Unsaved changes.") : t("Documento guardado.", "Document saved."));
    pintarEditor();
  } catch (error) {
    if (doc === destino) problemaGuardado(error);
    return;
  } finally {
    if (guardando === destino) guardando = null;
    if (doc === destino) el<HTMLButtonElement>("save").disabled = false;
  }
  await lista();
}
if (window.filumEscritorio) {
  const dialogo = el<HTMLDialogElement>("cierrePizarra");
  let cerrando = false;
  async function cerrar() {
    if (cerrando || guardando) return;
    cerrando = true;
    document.body.inert = true;
    try {
      await window.__TAURI__!.core.invoke("cerrar_pizarra");
    } catch {
      document.body.inert = false;
      cerrando = false;
      aviso(t("No se pudo cerrar la pizarra. Conservas tu edición. Vuelve a intentarlo.", "Could not close the board. Your edits are still here. Try again."));
    }
  }
  window.filumEscritorio.solicitarCierre = () => {
    if (cerrando || dialogo.open) return;
    if (guardando) return aviso(t("Guardando… Espera a que termine antes de cerrar.", "Saving… Wait for it to finish before closing."));
    if (!sucio) return void cerrar();
    el("nombreAlCerrar").textContent = nombre;
    dialogo.showModal();
  };
  el("seguirEditando").onclick = () => dialogo.close();
  el("descartarYCerrar").onclick = () => {
    dialogo.close();
    void cerrar();
  };
  el("guardarYCerrar").onclick = () => tarea(async () => {
    const actual = doc;
    dialogo.close();
    await guardarDocumento();
    if (actual && doc === actual && !sucio) await cerrar();
  });
}
async function actividadMcp() {
  try {
    const {hace}=await api<{hace:number|null}>("/api/conexion");
    const reciente=hace!==null && hace<60;
    el("estadoMcp").textContent=t("MCP local", "Local MCP");
    el("actividadMcp").textContent=hace===null?t("Aún no ha recibido consultas esta pizarra.", "This board has not received any requests yet.") :
      reciente?t("Se recibió una consulta en el último minuto.", "A request was received in the last minute."):t("Última consulta hace ", "Last request ")+Math.floor(hace/60)+t(" min.", " min ago.");
  }catch{
    el("estadoMcp").textContent=t("Revisar MCP", "Check MCP");
    el("actividadMcp").textContent=t("No se pudo consultar el servicio local.", "Could not reach the local service.");
  }
}
el("estadoMcp").onclick=()=>{
  el("comoConectar").textContent=window.filumEscritorio?t("En Inicio puedes copiar el comando de conexión.", "Copy the connection command from Home.") :
    t("Dirección de la pizarra · ", "Board address · ")+location.origin+t("/mcp. Para Codex usa codex mcp add filum --url ", "/mcp. For Codex run codex mcp add filum --url ")+location.origin+"/mcp";
  el<HTMLDialogElement>("conexionLocal").showModal();
  void actividadMcp();
};
window.setInterval(()=>{if(!document.hidden)void actividadMcp();},15000);
window.addEventListener("beforeunload", (e) => {
  if (sucio) e.preventDefault();
});
async function iniciarBiblioteca() {
  const reintentar = el("reintentarApertura");
  const error = el("errorApertura");
  const cargando = el("cargandoCarpeta");
  const menu = el<HTMLButtonElement>("menuArchivos");
  const contenido = el("contenidoBiblioteca");
  let carpetaLeida = false;
  error.hidden = true;
  reintentar.hidden = true;
  menu.disabled = true;
  contenido.hidden = true;
  cargando.textContent = t("Abriendo carpeta…", "Opening folder…");
  cargando.hidden = false;
  try {
    await lista();
    carpetaLeida = true;
    cargando.textContent = t("Abriendo pizarra…", "Opening board…");
    await abrirInicial();
  } catch (e) {
    error.textContent = e instanceof ErrorLocal && e.message
      ? e.message
      : carpetaLeida
        ? t("No se pudo abrir la pizarra. Vuelve a intentarlo o elige otro archivo.", "Could not open the board. Try again or choose a different file.")
        : t("No se pudo leer la carpeta. Comprueba que Filum siga abierto y vuelve a intentarlo.", "Could not read the folder. Check that Filum is still running and try again.");
    error.hidden = false;
    reintentar.hidden = false;
  } finally {
    cargando.hidden = true;
    menu.disabled = !carpetaLeida;
    contenido.hidden = !carpetaLeida;
  }
}
async function abrirInicial() {
  if (catalogo.inicial) await abrirDocumento(catalogo.inicial);
  else if (catalogo.practica && catalogo.archivos.some(n => n === "pedido.filum" || n === "order.filum")) {
    await abrirDocumento(catalogo.archivos.includes("pedido.filum") ? "pedido.filum" : "order.filum");
  }
  else if (catalogo.practica && !catalogo.archivos.length) {
    empezar(t("pedido", "order"),pedido(true));
    aviso(t("Práctica local · Elige una salida o propón un cambio.", "Local practice · Choose an outcome or propose a change."));
  }
  else if (catalogo.con_repo && catalogo.archivos.length === 1 && !new URLSearchParams(location.search).has("nuevo")) {
    await abrirDocumento(catalogo.archivos[0]);
  }
  else if (window.filumEscritorio) {
    const parametros = new URLSearchParams(location.search);
    if(window.filumEscritorio.libre && parametros.get("ejemplo")==="pedido"){
      empezar(t("pedido", "order"),pedido());
      return;
    }
    const inicial = parametros.get("nuevo");
    if (!inicial && catalogo.con_repo && !catalogo.archivos.length) {
      usar(t("mapa-del-repo.filum", "repository-map.filum"), nuevo(), null);
    }
    if (inicial) {
      el<HTMLInputElement>("nombre").value = inicial;
      usar(destino(), nuevo(), null);
    }
  }
}
el("reintentarApertura").onclick = () => tarea(iniciarBiblioteca);
tarea(iniciarBiblioteca);

window.addEventListener("filum-idioma", () => {
  const { estado } = el("save").dataset;
  estadoGuardar(estado === "listo" || estado === "error" || estado === "escribiendo" ? estado : "normal");
  if (doc) {
    mostrarVinculo();
    mostrar();
    aviso(sucio ? t("Cambios por guardar.", "Unsaved changes.") : t("Documento abierto.", "Document opened."));
  }
  void actividadMcp();
});

montarConfiguracion();
clientesMcp();
