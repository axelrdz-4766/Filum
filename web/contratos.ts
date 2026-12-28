import { t } from "./idioma";
import { api, aviso, doc, type Documento } from "./beta";
import { navegar } from "./editor";
import { responsabilidad, ubicacionAccion } from "./grafo-mapa";
import { identidadCompartida } from "./compartir";
import {
  camino, manual,
  type Camino,
  canonica, observada,
  proyeccion,
  vistaDocumento,
  type Fuente,
} from "./mapa";

export type Origen = {
  nivel: string;
  elemento: string;
  tipo: string;
  nombre: string;
  hoy: string;
  fuentes: Fuente[];
  salidas: {
    conexion: string;
    etiqueta: string;
    destino_id: string;
    resultado: string;
  }[];
};
export type SalidaPropuesta = {
  etiqueta: string;
  resultado: string;
  destino_id?: string | null;
};
export type Ubicacion = { nivel: string; elemento: string; salida?: string };
export type Cobertura = "directa"|"parcial"|"pendiente";
export type Ejemplo = {entrada:string;unidad:string;resultado:string};
export type Escenario = {solicitado:Ejemplo;probado:Ejemplo|null;caso:string;evidencia:string};
export type Contenido = {
  escenarios?:Record<string,Escenario>;
  ubicaciones?: Record<string, Ubicacion>;
  solo_comprobar?: boolean;
  acotado?: boolean;
  impacto?: {ruta:string; uso:"crear"|"modificar"|"comprobar"|"consultar"|"revisar"; razon:string}[];
  salidas?: SalidaPropuesta[];
  cambio: string;
  conservar: string;
  criterios: string[];
  procedimientos?: Record<string, string[]>;
  entradas?: Record<string, string[]>;
  preguntas: string[];
  fase: string;
  etapa: string;
  motivo: string;
};
export type RevisionContrato = {
  rechazada?: boolean;
  sello?: string;
  numero: number;
  origenes: Origen[];
  contenido: Contenido;
};
export type Contrato = {
  procedencias?: Record<number,{rama:string;commit:string|null}>;
  id: string;
  peticion: string;
  revisiones: RevisionContrato[];
  operaciones: Record<string, number>;
  huellas_operaciones?: Record<string, string>;
};
export const contenidoVacio = (): Contenido => ({
  cambio: "",
  conservar: "",
  criterios: [],
  preguntas: [],
  fase: "",
  etapa: "",
  motivo: "",
});
export function mismoOrigen(a: Origen, b: Origen) {
  return a.nivel === b.nivel && a.elemento === b.elemento && a.tipo === b.tipo;
}
export function origenSeleccionado(
  d: Documento,
  seleccionado: string | null,
): Origen | undefined {
  const vista = observada ?? vistaDocumento(d);
  const nodo = vista.pasos.find((p) => p.id === seleccionado);
  const flecha = vista.conexiones.find((c) => c.id === seleccionado);
  const accion = canonica(seleccionado);
  const fichaAbierta =
    !seleccionado && camino?.at(-1) === accion?.id ? accion : undefined;
  if (!nodo && !flecha && !fichaAbierta) {
    // Un paso recién propuesto todavía no tiene una fuente propia.
    return observada && seleccionado ? origenSeleccionado(d,null) : undefined;
  }
  const elemento = seleccionado
    ? proyeccion?.elementos.get(seleccionado)
    : undefined;
  const nivel =
    camino === null
      ? manual ? "manual:" + manual.id : "pizarra"
      : camino.length
        ? "interior:" + camino.at(-1)
        : "portada";
  const fuentes =
    elemento?.tipo === "relacion"
      ? elemento.relaciones.flatMap((r) => r.fuentes)
      : elemento?.tipo === "paso"
        ? (elemento.paso.fuentes ?? [])
        : (accion?.fuentes ?? []);
  const titulo = (id: string) =>
    vista.pasos.find((p) => p.id === id)?.nombre ?? id;
  const origen = nodo?.id ?? flecha?.desde ?? proyeccion?.inicio;
  const enlaces = flecha
    ? [flecha]
    : vista.conexiones.filter((c) => c.desde === origen);
  return {
    nivel,
    elemento: nodo?.id ?? flecha?.id ?? fichaAbierta!.id,
    tipo: flecha ? "conexion" : !nodo ? "accion" : (elemento?.tipo ?? "paso"),
    nombre:
      nodo?.nombre ??
      (flecha
        ? flecha.etiqueta || titulo(flecha.desde) + " → " + titulo(flecha.hasta)
        : fichaAbierta!.nombre),
    hoy: nodo
      ? nodo.regla || nodo.nombre
      : flecha
        ? titulo(flecha.desde) + " → " + titulo(flecha.hasta)
        : (fichaAbierta?.resultado ?? fichaAbierta?.resumen?.resultado ?? ""),
    fuentes: fuentes.length
      ? fuentes
      : nodo?.fuente
        ? [{ ruta: nodo.fuente }]
        : [],
    salidas: enlaces.map((c) => ({
      conexion: c.id,
      etiqueta: c.etiqueta,
      destino_id: c.hasta,
      resultado: titulo(c.hasta),
    })),
  };
}
export async function proponerContrato(
  contenido: Contenido,
  contrato_id?: string,
  vincular = false,
  reubicar = false,
  preparar = false,
  operacion: string = crypto.randomUUID(),
) {
  const identidad = await identidadCompartida();
  const respuesta = await api<{ contrato_id: string }>(preparar ? "/api/contratos/preparar" : "/api/contratos/proponer", {
    ...identidad,
    operacion,
    contrato_id,
    contenido: { ...contenido, preguntas: contenido.preguntas.filter(p => p.trim()) },
    vincular,
    reubicar,
  });
  return { ...respuesta, operacion };
}
export function abrirOrigen(o: Origen) {
  if (!doc) return;
  const id = o.nivel.startsWith("interior:")
    ? o.nivel.slice("interior:".length)
    : undefined;
  const mapa = doc.mapa;
  let ruta: Camino | undefined;
  if (o.nivel.startsWith("manual:")) {
    const interior = doc.subflujos?.find(s=>"manual:"+s.id===o.nivel);
    if (interior?.dibujo.pasos.some(p=>p.id===o.elemento) || interior?.dibujo.conexiones.some(c=>c.id===o.elemento)) {
      navegar(null, o.elemento, undefined, interior.id);
      return true;
    }
  }
  if (o.nivel === "pizarra") ruta = null;
  else if (mapa && o.nivel === "portada") ruta = [];
  else if (mapa && id) {
    if (mapa.acciones[id]) ruta = ubicacionAccion(mapa, id);
    else if (responsabilidad(mapa, id)) ruta = [id];
  }
  if (ruta !== undefined) {
    const accionCompleta = o.tipo === "accion" && id === o.elemento;
    navegar(ruta, accionCompleta ? null : o.elemento);
    const vista = vistaDocumento(doc);
    if (
      accionCompleta ||
      [...vista.pasos, ...vista.conexiones].some((p) => p.id === o.elemento)
    )
      return true;
  }
  aviso(
    t("El origen ya no aparece en el dibujo. Puedes conservar el acuerdo o elegir un nuevo origen.", "The source no longer appears in the drawing. You can keep the agreement or choose a new source."),
  );
}
export function incorporarContrato(contrato: Contrato) {
  if (!doc) return;
  if (doc.formato < 5) doc.formato = 5;
  if (doc.formato < 8 && contrato.revisiones.some(r => r.contenido.entradas)) doc.formato = 8;
  if (doc.formato < 9 && contrato.revisiones.some(r => Object.keys(r.contenido.ubicaciones ?? {}).length)) doc.formato = 9;
  if (doc.formato < 7 && contrato.revisiones.some(r => r.contenido.impacto?.length)) doc.formato = 7;
  if (doc.formato < 6 && contrato.procedencias && Object.keys(contrato.procedencias).length) doc.formato = 6;
  const contratos = (doc.contratos ??= []);
  const posicion = contratos.findIndex((c) => c.id === contrato.id);
  if (posicion < 0) contratos.push(contrato);
  else contratos[posicion] = contrato;
}

export type LecturaContrato = {
  dependencias?: {pistas: {desde:string;linea:number|null;ruta:string}[]; parcial:boolean; aviso:string};
  requiere_ejemplos?: boolean;
  cobertura?: Record<string,Cobertura>;
  contrato_id: string;
  numero: number;
  texto: string;
  sha256: string;
  faltan: string[];
  aprobada: boolean;
};
export let revisionPedida: LecturaContrato | undefined;
export function mostrarRevision(lectura?: LecturaContrato) {
  revisionPedida = lectura;
}
export async function leerRevision(id: string, revision: number) {
  return api<LecturaContrato>("/api/contratos/revision", {
    ...(await identidadCompartida()),
    contrato_id: id,
    revision,
  });
}
export async function aprobarRevision(lectura: LecturaContrato, ramaPruebas?: string, ejemplosRevisados?: string) {
  return api("/api/contratos/aprobar", {
    ...(await identidadCompartida()),
    contrato_id: lectura.contrato_id,
    revision: lectura.numero,
    sha256: lectura.sha256,
    autorizar_pruebas_en: ramaPruebas,
    ejemplos_revisados: ejemplosRevisados,
  });
}
