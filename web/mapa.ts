import { avisoMotor } from "./diagnostico";
import { t as tr } from "./idioma";
import { esperandoBorrador, lecturaEnCurso } from "./preparacion-mapa";
import { conProyecto, ramaDestino, sondearProyecto } from "./vinculo";
import { compararDesde, compararHasta, limpiarComparacion } from "./cambios-mapa";
import { navegar } from "./editor";
import { nombrePerfil } from "./perfil";
import { combinar, guardarDiseno, type Capa, type Conflicto } from "./diseno-local";
import {
  api,
  aviso,
  cambio,
  doc,
  el,
  mostrar,
  nombre,
  tarea,
  type Conexion,
  type Documento,
  type Grafo,
  type Paso,
} from "./beta";
import { invalidarIndice } from "./lenguaje-mapa";
import { identidadCompartida, sesionActual, compartirComparacion } from "./compartir";
import { dibujarCambio, terminarTrazo } from "./lapiz";
import type { Disposicion } from "./disposicion-mapa";
import { H, W, medida } from "./geometria";
import {
  dibujarMapa,
  esMapaEstructurado,
  responsabilidad,
  ubicacionAccion,
  sinResponsabilidad,
  type Proyeccion,
} from "./grafo-mapa";

export type Fuente = {
  ruta: string;
  simbolo?: string;
  linea?: number;
  huella?: string;
  rol?: string;
};
export type Relacion = {
  id: string;
  desde: string;
  hasta: string;
  tipo: "secuencia" | "uso" | "pertenencia";
  etiqueta: string;
  fuentes: Fuente[];
};
export type Responsabilidad = {
  id: string;
  nombre: string;
  proposito: string;
  acciones: string[];
};
export type PasoFlujo = {
  id: string;
  nombre: string;
  tipo: "accion" | "decision" | "resultado";
  regla?: string;
  accion?: string;
  actor?: string;
  fuentes?: Fuente[];
};
export type Desenlace = {
  condicion: string;
  clase: "efecto" | "error" | "sin_cambio";
  paso?: string;
  fuentes: Fuente[];
};
export function texto(f: Ficha | undefined, clave="accion") {
  return f?.lenguaje && !f.lenguaje.revisar ? f.lenguaje.textos[clave] : undefined;
}
export function nombreAccion(m:Mapa, f:Ficha) {
  return m.ajustes?.[f.id]?.nombre ?? texto(f)?.nombre ?? f.nombre;
}

export function tieneRecorrido(ficha: Ficha) {
  if (ficha.profundidad?.tipo === "recorrido") return true;
  return ficha.flujo?.relaciones.some(r => r.tipo === "secuencia" &&
    r.desde === ficha.flujo?.inicio && r.fuentes.length > 0) ?? false;
}
export type TextoHumano = { nombre:string; explicacion?:string; alias?:string[] };
export type Lenguaje = { huella:string; textos:Record<string,TextoHumano>; revisar?:boolean };
export type Ficha = {
  lenguaje?: Lenguaje;
  id: string;
  nombre: string;
  error_revision?: string;
  preguntas_abiertas?: {pregunta:string; fuentes:Fuente[]}[];
  profundidad?: {
    tipo: "lineal" | "documental" | "recorrido";
    actor: string;
    limites?: {desde:string; salida:string; pregunta:string}[];
    condiciones?: Record<string,string>;
  };
  controles?: string[];
  resumen?: { entrada: string; resultado: string };
  ejemplo?: string;
  entrada?: string;
  resultado?: string;
  decisiones?: string[];
  fuentes?: Fuente[];
  consumidores?: string[];
  subacciones?: string[];
  motivo?: string;
  conexiones?: Enlace[];
  flujo?: { inicio: string; pasos: PasoFlujo[]; relaciones: Relacion[]; lectura?: string[]; desenlaces?: Desenlace[] };
};
type Enlace = Pick<Conexion, "desde" | "hasta"> & { etiqueta?: string };
type Ajuste = Partial<Pick<Paso, "nombre" | "motivo">>;
export type Mapa = {
  actualizacion?: {cambios?:Record<string,unknown>};
  origen?: { rama:string; commit:string|null };
  version: string;
  acciones: Record<string, Ficha>;
  raices: string[];
  entradas?: Record<string, string>;
  conexiones?: Enlace[];
  ajustes?: Record<string, Ajuste>;
  responsabilidades?: Responsabilidad[];
  relaciones?: Relacion[];
  revision_por_accion?: boolean;
  figuras_interiores?: true;
  notas_prosa?: true;
  disposicion_flujo?: true;
};
export type Nivel = Grafo & Pick<Documento, "pendiente" | "ultima">;
export type Camino = string[] | null;
export let camino: Camino = null,
  consulta = "";
let nivelActual: Documento | null = null;
export let manual: import("./subflujos").Subflujo | undefined;
export let proyeccion: Proyeccion | null = null;
let revision = "";
let estadoVisita = 0;
let iniciando: Documento | null = null;
let consultando: Documento | null = null;

const clave = (id?: string) => (id ? `accion:${id}` : "raiz");
export const claveDeVista = (ruta:Camino, subflujo?:string) =>
  JSON.stringify(subflujo ? {subflujo} : ruta);
export const claveVista = () => claveDeVista(camino, manual?.id);
export const idTrazo = (id: string) =>
  JSON.stringify([id, manual?.id ?? camino?.at(-1), camino !== null]);

export function ficha(mapa: Mapa | undefined, id: string | undefined | null) {
  return mapa && id && Object.hasOwn(mapa.acciones, id)
    ? mapa.acciones[id]
    : undefined;
}
function hijos(mapa: Mapa, id?: string) {
  return id === undefined ? mapa.raices : (ficha(mapa, id)?.subacciones ?? []);
}
export function canonica(seleccion: string | null) {
  if (camino === null) return undefined;
  const elemento = seleccion && proyeccion?.elementos.get(seleccion);
  if (proyeccion) {
    const id = elemento && (elemento.tipo === "accion" ? elemento.id : elemento.tipo === "paso" ? elemento.paso.accion : undefined);
    return ficha(doc?.mapa, id || undefined) ?? ficha(doc?.mapa, camino.at(-1));
  }
  return ficha(doc?.mapa, seleccion) ?? ficha(doc?.mapa, camino.at(-1));
}
function figuraInterior(
  id: string,
  campo: "entrada" | "resultado",
  x: number,
  valor = "",
): Paso {
  return {
    id: `mapa:${campo}:${JSON.stringify(id)}`,
    tipo: "accion",
    nombre: valor.trim() || (campo === "entrada" ? tr("Inicio por documentar","Start not documented") : tr("Resultado por documentar","Outcome not documented")),
    x,
    y: 105,
    regla: "",
    motivo: "",
    borrador: valor,
    fuente: "",
  };
}
function figurasDecision(f: Ficha, inicio: number): Paso[] {
  let x = 38,
    y = inicio,
    alto = 0;
  const repetidas = new Map<string, number>();
  return (f.decisiones ?? [])
    .filter((decision) => typeof decision === "string" && decision.trim())
    .map((decision) => {
      const turno = repetidas.get(decision) ?? 0;
      repetidas.set(decision, turno + 1);
      const paso: Paso = {
        id: `mapa:decision:${JSON.stringify([f.id, decision, turno])}`,
        tipo: "decision",
        nombre: decision,
        x,
        y,
        regla: "",
        motivo: "",
        borrador: "",
        fuente: "",
      };
      const { width, height } = medida(paso);
      if (x > 38 && x + width > 800) {
        x = 38;
        y += alto + 32;
        alto = 0;
      }
      paso.x = x;
      paso.y = Math.min(20000, y);
      alto = Math.max(alto, height);
      x += width + 36;
      return paso;
    });
}
function disponerFlujo(pasos: Paso[], conexiones: Conexion[]) {
  const salidas = new Map<string, string[]>();
  const entradas = new Map<string, number>();
  let separacion = W + 76;
  for (const { desde, hasta, etiqueta } of conexiones) {
    const destinos = salidas.get(desde) ?? [];
    destinos.push(hasta);
    salidas.set(desde, destinos);
    entradas.set(hasta, (entradas.get(hasta) ?? 0) + 1);
    // Los centros de los rótulos se separan la mitad que las ramas de una bifurcación.
    separacion = Math.max(separacion, 20 * etiqueta.length + 36);
  }
  const profundidad = new Map<string, number>();
  const pendientes = pasos
    .filter(({ id }) => salidas.has(id) && !entradas.has(id))
    .map(({ id }) => id);
  for (let i = 0; i < pendientes.length; i++) {
    const id = pendientes[i];
    if (!profundidad.has(id)) profundidad.set(id, 0);
    for (const destino of salidas.get(id) ?? []) {
      profundidad.set(
        destino,
        Math.max(profundidad.get(destino) ?? 0, profundidad.get(id)! + 1),
      );
      const restantes = (entradas.get(destino) ?? 0) - 1;
      entradas.set(destino, restantes);
      if (restantes === 0) pendientes.push(destino);
    }
  }
  const filas: Paso[][] = [];
  const fueraDelFlujo: Paso[] = [];
  for (const paso of pasos) {
    if (entradas.get(paso.id)) continue;
    const fila = profundidad.get(paso.id);
    if (fila === undefined) fueraDelFlujo.push(paso);
    else (filas[fila] ??= []).push(paso);
  }
  for (const paso of pasos) if (entradas.get(paso.id)) filas.push([paso]);
  for (let i = 0; i < fueraDelFlujo.length; i += 4)
    filas.push(fueraDelFlujo.slice(i, i + 4));
  const columnas = filas.reduce((max, fila) => Math.max(max, fila.length), 1);
  const distancia = Math.min(
    separacion,
    (20000 - 38) / Math.max(1, columnas - 1),
  );
  filas.forEach((fila, y) => {
    fila.forEach((paso, x) => {
      paso.x = Math.round(38 + ((columnas - fila.length) / 2 + x) * distancia);
      paso.y = Math.min(20000, 105 + y * (H + 98));
    });
  });
  return Math.min(20000, 105 + filas.length * (H + 98) - 64);
}
function fondo(mapa: Mapa, id?: string): Grafo {
  if (esMapaEstructurado(mapa)) return dibujarMapa(mapa, id);
  const padre = ficha(mapa, id);
  const interior = mapa.figuras_interiores ? padre : undefined;
  const enlaces = (id ? padre?.conexiones : mapa.conexiones) ?? [];
  const entrada =
    interior && (interior.entrada || enlaces.some((c) => c.desde === id))
      ? figuraInterior(interior.id, "entrada", 38, interior.entrada)
      : undefined;
  const subacciones = [...new Set(hijos(mapa, id))];
  const mostrarResultado =
    interior && (interior.resultado || enlaces.some((c) => c.hasta === id));
  const columnas = entrada || mostrarResultado ? 2 : 4;
  const resultado = mostrarResultado
    ? figuraInterior(
        interior.id,
        "resultado",
        38 + (Math.min(columnas, subacciones.length) + Number(!!entrada)) * 210,
        interior.resultado,
      )
    : undefined;
  const pasos = subacciones.flatMap((sub, i): Paso[] => {
    const f = ficha(mapa, sub);
    if (!f) return [];
    return [
      {
        id: f.id,
        tipo: "accion",
        nombre: f.nombre,
        x: 38 + ((i % columnas) + (entrada ? 1 : 0)) * 210,
        y: Math.min(20000, 105 + Math.floor(i / columnas) * 112),
        regla: "",
        motivo: f.motivo ?? "",
        borrador: "",
        fuente: f.fuentes?.[0]?.ruta ?? "",
      },
    ];
  });
  if (entrada) pasos.unshift(entrada);
  if (resultado) pasos.push(resultado);
  const ids = new Set(pasos.map((p) => p.id));
  const repetidos = new Map<string, number>();
  const conexiones = enlaces.flatMap((c): Conexion[] => {
    const desde = entrada && c.desde === id ? entrada.id : c.desde;
    const hasta = resultado && c.hasta === id ? resultado.id : c.hasta;
    if (!ids.has(desde) || !ids.has(hasta)) return [];
    const clave = JSON.stringify([c.desde, c.hasta]);
    const turno = repetidos.get(clave) ?? 0;
    repetidos.set(clave, turno + 1);
    return [
      {
        id: `mapa:${clave}:${turno}`,
        desde,
        hasta,
        etiqueta: c.etiqueta ?? "",
      },
    ];
  });
  const inicio =
    mapa.disposicion_flujo && conexiones.length
      ? disponerFlujo(pasos, conexiones)
      : 105 + Math.max(1, Math.ceil(subacciones.length / columnas)) * 112 + 24;
  if (interior && !mapa.notas_prosa) pasos.push(...figurasDecision(interior, inicio));
  return { pasos, conexiones };
}
export let capa:Capa="actual";
export let observada:Documento|undefined;
export let conflictos:Conflicto[]=[];
export function idDiseno(){
  return proyeccion?.nivel.tipo==="accion" ? proyeccion.nivel.id : undefined;
}
export function bloqueado(){
  const id=idDiseno();
  return capa==="comparar" || conflictos.length>0 || !!(capa==="actual" && id && doc?.disenos?.[id]);
}
export function cambiarCapa(destino:Capa,resolucion?:"actual"|"propuesta"){
  const id=idDiseno();
  if(!id || !doc || !nivelActual)return;
  const base=observada ?? nivelActual;
  conflictos=[];
  capa=destino;
  if(destino==="actual"){
    nivelActual=base;
    observada=undefined;
    return;
  }
  observada=base;
  const diseno=doc.disenos?.[id];
  const fusion=diseno && combinar(base,diseno,resolucion);
  nivelActual={id:base.id,formato:7,...(fusion?.grafo ?? structuredClone({pasos:base.pasos,conexiones:base.conexiones})),
    ultima:structuredClone(diseno?.ultima)};
  if(resolucion){
    guardarNivel();
  }else conflictos=fusion?.conflictos ?? [];
}
export function prepararEdicion(posicion=false){
  const id=idDiseno();
  if(!id)return true;
  if(bloqueado() && !(posicion && capa==="actual")){
    aviso(tr("Abre la propuesta y resuelve los cambios antes de editar.","Open the proposal and resolve the changes before editing."));
    return false;
  }
  if(!posicion && capa==="actual" && nivelActual){
    observada=structuredClone(nivelActual);
    // Desvincular el historial de la vista previa sin cambiar las referencias del gesto.
    delete nivelActual.ultima;
    capa="propuesta";
  }
  return true;
}
export function abrirVista(d: Documento, destino: Camino, retener=false, interior?:string) {
  const anterior=retener && idDiseno()===destino?.at(-1) ? capa : "actual";
  const posiciones=new Map(observada?.pasos.map(p=>[p.id,p]));
  capa="actual"; observada=undefined; conflictos=[];
  portadaNueva = null;
  camino = destino;
  proyeccion = null;
  const idManual = interior ?? (retener ? manual?.id : undefined);
  manual = destino === null && idManual ? d.subflujos?.find(s => s.id===idManual) : undefined;
  if (manual) {
    nivelActual={formato:d.formato,id:d.id,...structuredClone(manual.dibujo)};
    return;
  }
  if (destino === null || !d.mapa) {
    nivelActual = null;
    return;
  }
  const id = destino.at(-1);
  if (esMapaEstructurado(d.mapa)) proyeccion = dibujarMapa(d.mapa, id);
  const { pasos, conexiones } = proyeccion ?? fondo(d.mapa, id);
  nivelActual = {
    formato: d.formato,
    id: d.id,
    ...structuredClone(d.niveles?.[clave(id)] ?? { pasos, conexiones }),
  };
  if (!id && d.niveles?.raiz && !nivelActual.pendiente && !nivelActual.ultima) {
    const tarjeta = nivelActual.pasos.find(p => p.id === sinResponsabilidad);
    const actual = pasos.find(p => p.id === sinResponsabilidad);
    if (tarjeta?.nombre === "Sin responsabilidad" && !tarjeta.motivo && actual) {
      tarjeta.nombre = actual.nombre;
      tarjeta.motivo = actual.motivo;
    }
  }
  if(anterior!=="actual" && idDiseno()){
    if(!d.niveles?.[clave(id)])for(const p of nivelActual.pasos){
      const previo=posiciones.get(p.id);
      if(previo)Object.assign(p,{x:previo.x,y:previo.y});
    }
    cambiarCapa(anterior);
  }
}
export function vistaDocumento(d: Documento) {
  return nivelActual ?? d;
}
export function nivelEditado(d: Documento) {
  return capa!=="actual" || camino !== null && !!d.niveles?.[clave(camino.at(-1))];
}
export function guardarNivel() {
  if (manual && nivelActual) {
    const {pasos,conexiones,pendiente,ultima}=nivelActual;
    manual.dibujo={pasos,conexiones,pendiente,ultima};
    return;
  }
  if (!doc?.mapa || !nivelActual || !camino) return;
  const id=idDiseno();
  if(capa!=="actual"){
    if(id && observada && capa==="propuesta" && !conflictos.length)
      guardarDiseno(doc,id,observada,nivelActual);
    return;
  }
  invalidarIndice();
  const { pasos, conexiones, pendiente, ultima } = nivelActual;
  (doc.niveles ??= {})[clave(camino.at(-1))] = {
    pasos,
    conexiones,
    pendiente,
    ultima,
  };
  const mapa = doc.mapa;
  const cambios = new Map<string, Ajuste>();
  for (const p of pasos) {
    if (proyeccion && proyeccion.elementos.get(p.id)?.tipo !== "accion") continue;
    const f = ficha(mapa, p.id);
    if (!f) continue;
    const ajuste: Ajuste = {};
    if (p.nombre !== nombreAccion(mapa, f)) ajuste.nombre = p.nombre;
    if (p.motivo !== (f.motivo ?? "")) ajuste.motivo = p.motivo;
    if (Object.keys(ajuste).length) cambios.set(p.id, ajuste);
  }
  if (!cambios.size) return;
  const ajustes = { ...mapa.ajustes };
  const acciones = { ...mapa.acciones };
  for (const [id, ajuste] of cambios) {
    ajustes[id] = { ...ajustes[id], ...ajuste };
    acciones[id] = { ...acciones[id], ...ajuste };
  }
  for (const [key, nivel] of Object.entries(doc.niveles)) {
    const locales = new Set(ficha(mapa, key.slice("accion:".length))?.flujo?.pasos.map((p) => p.id));
    for (const p of nivel.pasos) if (!locales.has(p.id)) Object.assign(p, cambios.get(p.id));
    if (nivel.pasos === pasos) continue;
    for (const [id, ajuste] of cambios) {
      if (!nivel.ultima?.resultado.pasos.some((p) => p.id === id)) continue;
      const editados = nivel.ultima.editados;
      editados[id] = [
        ...new Set([...(editados[id] ?? []), ...Object.keys(ajuste)]),
      ];
    }
  }
  doc.mapa = { ...mapa, ajustes, acciones };
}
export function buscar(texto: string) {
  consulta = texto;
}
export function reiniciarMapa(d: Documento) {
  lecturaEnCurso(d);
  limpiarComparacion();
  consulta = "";
  revision = "";
  estadoVisita++;
  if (d.mapa && (!d.mapa.figuras_interiores || !d.mapa.disposicion_flujo || !d.mapa.notas_prosa)) {
    const anterior = d.mapa;
    d.mapa = { ...anterior, figuras_interiores: true, disposicion_flujo: true, notas_prosa: true };
    if (d.niveles) reconciliar(anterior, d.mapa, d.niveles);
  }
  // Los niveles editados pueden tener todavía los rótulos generados por versiones anteriores.
  for (const [clave, nivel] of Object.entries(d.niveles ?? {})) {
    if (!clave.startsWith("accion:")) continue;
    const accion = d.mapa?.acciones[clave.slice(7)];
    if (!accion) continue;
    for (const campo of ["entrada", "resultado"] as const) {
      const paso = nivel.pasos.find(p => p.id === `mapa:${campo}:${JSON.stringify(accion.id)}`);
      if (paso && paso.nombre === (campo === "entrada" ? "Entrada" : "Resultado") && accion[campo])
        paso.nombre = accion[campo]!;
    }
    if (!d.mapa || !esMapaEstructurado(d.mapa) || tieneRecorrido(accion) ||
        nivel.ultima || nivel.pendiente || nivel.pasos.some(p => p.id === accion.id)) continue;
    const extremos = new Set(["entrada", "resultado"].map(c => `mapa:${c}:${JSON.stringify(accion.id)}`));
    const viejos = nivel.pasos.filter(p => extremos.has(p.id));
    if (!viejos.length) continue;
    const conectados = new Set(nivel.conexiones.flatMap(c => [c.desde, c.hasta]));
    const reemplazables = new Set(viejos.filter(p => !conectados.has(p.id) && !p.borrador && !p.motivo &&
      !p.fuente && p.nombre === p.regla && (p.nombre === accion.entrada || p.nombre === accion.resultado)).map(p => p.id));
    const tarjeta = dibujarMapa(d.mapa, accion.id).pasos[0];
    const posicion = viejos.find(p => reemplazables.has(p.id));
    if (posicion) {
      nivel.pasos = nivel.pasos.filter(p => !reemplazables.has(p.id));
      nivel.pasos.push({...tarjeta, x: posicion.x, y: posicion.y});
    }
  }
  abrirVista(d, d.mapa ? [] : null);
  estadoMapa(d, "", false);
}

function reconciliar(viejo: Mapa, nuevo: Mapa, niveles: Record<string, Nivel>) {
  for (const [key, nivel] of Object.entries(niveles)) {
    const id = key === "raiz" ? undefined : key.slice("accion:".length);
    const anterior = fondo(viejo, id);
    const siguiente = fondo(nuevo, id);
    const antes = new Map(anterior.pasos.map((p) => [p.id, p]));
    const ahora = new Map(siguiente.pasos.map((p) => [p.id, p]));
    const enlacesPrevios = new Map(anterior.conexiones.map((c) => [c.id, c]));
    const enlacesNuevos = new Map(siguiente.conexiones.map((c) => [c.id, c]));
    const enlacesLocales = new Set(nivel.conexiones.map((c) => c.id));
    const puestos = new Set(nivel.pasos.map((p) => p.id));
    const pasos = nivel.pasos.flatMap((local): Paso[] => {
      const original = antes.get(local.id);
      const fresco = ahora.get(local.id);
      if (!original) return [local];
      const cambios = Object.entries(local).filter(
        ([k, v]) => v !== Reflect.get(original, k),
      );
      const enlazado = nivel.conexiones.some(
        (c) =>
          (c.desde === local.id || c.hasta === local.id) &&
          !enlacesPrevios.has(c.id),
      );
      if (!fresco)
        return cambios.length || enlazado || viejo.ajustes?.[local.id]
          ? [local]
          : [];
      return [{ ...fresco, ...Object.fromEntries(cambios) }];
    });
    for (const [id, paso] of ahora) {
      if (!antes.has(id) && !puestos.has(id)) pasos.push(paso);
    }
    const ids = new Set(pasos.map((p) => p.id));
    nivel.pasos = pasos;
    const conexiones = nivel.conexiones.flatMap((local): Conexion[] => {
      const original = enlacesPrevios.get(local.id);
      if (!original) return [local];
      const fresco = enlacesNuevos.get(local.id);
      const cambios = Object.entries(local).filter(
        ([k, v]) => v !== Reflect.get(original, k),
      );
      if (!fresco) return cambios.length ? [local] : [];
      return [{ ...fresco, ...Object.fromEntries(cambios) }];
    });
    for (const [id, c] of enlacesNuevos)
      if (!enlacesPrevios.has(id) && !enlacesLocales.has(id))
        conexiones.push(c);
    nivel.conexiones = conexiones.filter(
      (c) => ids.has(c.desde) && ids.has(c.hasta),
    );
  }
}
function estable(valor: unknown) {
  return JSON.stringify(valor, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
let portadaNueva: Documento | null = null;
let baseAnimacion:Grafo|undefined;
export function esperaPortada(d: Documento) { return portadaNueva === d; }
export function animarPortada(d: Documento, medir: typeof medida, disposicion?:Disposicion) {
  if (portadaNueva !== d) return;
  portadaNueva = null;
  const base=baseAnimacion??{pasos:[],conexiones:[]};
  baseAnimacion=undefined;
  const porId=new Map(d.pasos.map(p=>[p.id,p]));
  for(const p of base.pasos){
    const n=porId.get(p.id);
    if(n) {p.x=n.x;p.y=n.y;}
  }
  dibujarCambio(idTrazo(d.id), {
    id: crypto.randomUUID(), agente:nombrePerfil(), resumen: nombrePerfil()+tr(" dibuja la portada"," is drawing the overview"),
    base,
    resultado: structuredClone({pasos: d.pasos, conexiones: d.conexiones}),
  }, null, medir,disposicion);
}
export function aplicarLenguaje(mapa:Mapa, lote:Map<string,Lenguaje>) {
  if (!doc || doc.mapa !== mapa) return;
  const acciones={...mapa.acciones};
  for(const [id,lenguaje] of lote) {
    const f=acciones[id];
    const anterior=f.lenguaje?.revisar ? {} : f.lenguaje?.textos;
    acciones[id]={...f,lenguaje:{...lenguaje,textos:{...anterior,...lenguaje.textos}}};
  }
  const nuevo={...mapa,acciones};
  if(doc.niveles) reconciliar(mapa,nuevo,doc.niveles);
  if(doc.formato < 7) doc.formato=7;
  doc.mapa=nuevo;
  abrirVista(doc,camino,true);
  cambio();
  mostrar();
  aviso(tr("Lenguaje aplicado. Guarda para conservarlo.","Labels applied. Save to keep them."));
}

function actualizarMapa(d: Documento, nuevo: Mapa) {
  if (!nuevo.version || !Object.keys(nuevo.acciones).length) return;
  const primero = !d.mapa;
  nuevo.figuras_interiores = true;
  nuevo.notas_prosa = true;
  nuevo.disposicion_flujo = true;
  for (const f of Object.values(nuevo.acciones)) f.subacciones ??= [];
  if (d.mapa?.ajustes) {
    nuevo.ajustes = d.mapa.ajustes;
    for (const [id, ajuste] of Object.entries(nuevo.ajustes)) {
      if (ficha(nuevo, id))
        nuevo.acciones[id] = { ...nuevo.acciones[id], ...ajuste };
    }
  }
  for(const f of Object.values(nuevo.acciones)) {
    const previo=d.mapa?.acciones[f.id];
    if (previo?.lenguaje && !f.lenguaje) {
      const sinTexto=({lenguaje, ...base}:Ficha)=>base;
      const igual=estable(sinTexto(previo))===estable(sinTexto(f));
      f.lenguaje=igual ? previo.lenguaje : {...previo.lenguaje,revisar:true};
    }
    if(f.lenguaje && d.formato < 7) d.formato=7;
  }
  if (estable(d.mapa) === estable(nuevo)) return;
  const anterior=nivelActual;
  const previo=claveVista();
  if (d.mapa && d.niveles) reconciliar(d.mapa, nuevo, d.niveles);
  const valido: string[] = [];
  for (const id of camino ?? []) {
    if (esMapaEstructurado(nuevo)) {
      if (!ficha(nuevo, id) && !responsabilidad(nuevo, id)) break;
    } else if (!hijos(nuevo, valido.at(-1)).includes(id) || !ficha(nuevo, id)) break;
    valido.push(id);
  }
  d.formato = d.formato >= 5 ? d.formato : esMapaEstructurado(nuevo) ? 4 : 3;
  d.mapa = nuevo;
  abrirVista(d, !manual && (primero || camino !== null) ? valido : null,true);
  const visible=nivelActual;
  const mismoNivel=claveVista()===previo && anterior && visible;
  const hayNovedades=mismoNivel && (visible.pasos.some(n=>!anterior.pasos.some(p=>p.id===n.id && p.nombre===n.nombre)) ||
    visible.conexiones.some(n=>!anterior.conexiones.some(c=>c.id===n.id && c.etiqueta===n.etiqueta)));
  if (capa==="actual" && ((primero && camino?.length === 0) || hayNovedades)) {
    terminarTrazo();
    baseAnimacion=anterior && mismoNivel ? structuredClone({pasos:anterior.pasos,conexiones:anterior.conexiones}) : undefined;
    portadaNueva=visible;
  } else if(!mismoNivel) terminarTrazo();
  cambio();
  mostrar();
  aviso(tr("Mapa disponible en el pizarrón. Guarda para conservarlo.","The map is on the board. Save to keep it."));
}

type Turnos={en_revision?:string; solicitada?:string; turno_regular?:boolean};
export async function priorizar(id:string){
  const d=doc;
  const f=ficha(d?.mapa,id);
  if(!f || f.profundidad || f.error_revision || !d?.mapa?.revision_por_accion || !el<HTMLButtonElement>("mapear").disabled)return;
  const version_fuentes=d.mapa.version;
  try{
    const contexto=await identidadCompartida();
    if(d!==doc || camino?.at(-1)!==id || version_fuentes!==d.mapa?.version)return;
    const r=await api<Turnos>("/api/mapa/prioridad",{documento_id:d.id,archivo:nombre,rama:ramaDestino(),accion_id:id,version_fuentes},contexto.sesion);
    if(d===doc && camino?.at(-1)===id) aviso(r.en_revision===id?nombrePerfil()+tr(" está revisando esta acción."," is reviewing this action."):tr("Se solicitó revisar esta acción.","A review of this action was requested."));
  }catch(e){
    if(doc===d && camino?.at(-1)===id && !ficha(d.mapa,id)?.profundidad)
      aviso(tr("El mapa sigue en su orden actual. ","The map keeps its current order. ")+String(e instanceof Error?e.message:e));
  }
}
type ActividadChat = {
  cliente: string;
  etapa: "leyendo" | "esperando" | "validando" | "avance" | "rechazado" | "sin_novedades";
  accion?: string;
  consultas?: number;
};
type Trabajo = {
  chat?: ActividadChat;
  cola?:Turnos;
  estado: "disponible" | "listo" | "parcial" | "en_curso" | "interrumpido";
  detalle?: string;
  etapa?: "portada" | "profundidad" | "cierre";
  publicable?: boolean;
  progreso?: {total:number; revisadas:number; con_limites:number; fallidas?:number};
  mapa?: Mapa;
  revision?: string;
};
let relojMapa:number|undefined;
function mostrarEspera(activa:boolean, pausa=false){
  const aviso=el("preparandoMapa");
  aviso.hidden=!activa;
  if (aviso.hasAttribute("data-pausa") !== pausa) {
    aviso.toggleAttribute("data-pausa", pausa);
    aviso.querySelector("h2")!.textContent = pausa ? tr("Aún falta la portada","The overview is not ready yet") : tr("Preparando la portada","Preparing the overview");
  }
  if(!activa){
    window.clearInterval(relojMapa);
    relojMapa=undefined;
    return;
  }
  if(relojMapa!==undefined)return;
  const inicio=performance.now();
  const tic=()=>{
    const segundos=Math.floor((performance.now()-inicio)/1000);
    const tiempo=String(Math.floor(segundos/60))+":"+String(segundos%60).padStart(2,"0");
    el("tiempoMapa").textContent=tiempo+tr(" en esta vista"," in this view");
  };
  tic();
  relojMapa=window.setInterval(tic,1000);
}
function rotuloMapa(d: Documento, ocupado: boolean) {
  el("mapear").textContent = ocupado ? tr("Mapeando…","Mapping…")
    : d.mapa ? tr("Actualizar mapa","Update map") : tr("Mapear repo","Map repository");
}
window.addEventListener("filum-idioma", () => {
  if (doc) rotuloMapa(doc, el("estadoMapa").dataset.ocupado === "true");
});
function estadoMapa(d: Documento, mensaje: string, actividad: boolean | "pausa", avance?:Trabajo["progreso"], detalle="") {
  const ocupado = actividad === true;
  if (!ocupado) lecturaEnCurso(d);
  const boton = el<HTMLButtonElement>("mapear");
  boton.disabled = ocupado;
  rotuloMapa(d, ocupado);
  const estado = el("estadoMapa");
  mostrarEspera(actividad !== false && !d.mapa && !d.pasos.length, actividad === "pausa");
  estado.dataset.ocupado = String(ocupado);
  estado.title = detalle;
  const fraccion=ocupado && avance && avance.total>0 ? avance.revisadas/avance.total:undefined;
  estado.style.setProperty("--progreso",String(Math.min(1,Math.max(0,fraccion??0))));
  estado.toggleAttribute("data-contable",fraccion!==undefined);
  if (estado.textContent !== mensaje) estado.textContent = mensaje;
}
function actividadChat(d:Documento, chat:ActividadChat, avance?:Trabajo["progreso"]) {
  const {cliente,etapa,accion,consultas=0}=chat;
  const titulo=accion && ficha(d.mapa,accion)?.nombre;
  const evento={
    leyendo:tr("Filum está leyendo las fuentes para ","Filum is reading the sources for ")+cliente,
    esperando:tr("Esperando a ","Waiting for ")+cliente+(titulo?" · "+titulo:tr(" · Próxima entrega del mapa"," · Next map delivery")),
    validando:tr("Comprobando la entrega de ","Checking the delivery from ")+cliente,
    avance:tr("Avance recibido de ","Progress received from ")+cliente+tr(" · Puedes explorar el mapa"," · You can explore the map"),
    rechazado:tr("No se incorporó la entrega. Revisa el mensaje del chat.","The delivery was not added. Check the chat message."),
    sin_novedades:tr("Sin novedades del mapa en 90 s. Revisa si el chat necesita tu ayuda.","No map updates for 90 seconds. Check whether the chat needs your help."),
  }[etapa];
  const fragmentos = consultas > 0
    ? (consultas === 1 ? tr(" · 1 fragmento consultado"," · 1 source excerpt read") : " · "+consultas+tr(" fragmentos consultados"," source excerpts read"))
    : "";
  const progreso=avance?.total ? " · "+avance.revisadas+"/"+avance.total+tr(" acciones revisadas"," actions reviewed") : "";
  const pausa=etapa==="sin_novedades";
  const activo=etapa==="leyendo" || etapa==="esperando" || etapa==="validando";
  estadoMapa(d,evento+fragmentos+progreso,pausa ? "pausa" : activo,avance);
  const texto=el("preparandoMapa").querySelector("p")!;
  if (pausa) texto.textContent=tr("Si el chat terminó, pídele «Continúa con el mapa». Si todavía está trabajando, puedes esperar aquí.","If the chat has finished, ask it to “Continue the map”. If it is still working, you can wait here.");
  else if (etapa==="esperando") texto.textContent=tr("El chat pidió las fuentes. Las primeras acciones aparecerán aquí en cuanto entregue la portada.","The chat requested the sources. The first actions will appear here when it delivers the overview.");
  else texto.textContent=evento;
}
function mostrarTrabajo(d: Documento, trabajo: Trabajo) {
  lecturaEnCurso(d, trabajo.estado === "en_curso" ? trabajo.cola?.en_revision ?? undefined : undefined);
  if(!trabajo.chat) el("preparandoMapa").querySelector("p")!.textContent=tr("Se está leyendo el proyecto. Cuando aparezcan las primeras acciones podrás explorarlas.","The project is being read. You can explore the first actions as soon as they appear.");
  if (trabajo.estado === "disponible") {
    if(trabajo.chat) return actividadChat(d,trabajo.chat);
    estadoMapa(d, "", false);
    return;
  }
  const ocupado = trabajo.estado === "en_curso";
  const mapa = trabajo.mapa;
  // Un trabajo anterior puede haber dejado una portada parcial en la pizarra.
  if (mapa && (trabajo.publicable || (!ocupado && !mapa.revision_por_accion))) {
    // El siguiente sondeo pedirá otra vez la revisión porque aún no la hemos
    // confirmado. Sólo aplazar novedades ajenas a la ficha que se está leyendo.
    if (d.mapa?.version === mapa.version &&
        esperandoBorrador(d, id => !!ficha(mapa, id) &&
          estable(ficha(d.mapa, id)) === estable(ficha(mapa, id)))) {
      estadoMapa(d, tr("Hay avances en otro paso. Los verás al terminar la propuesta.","Another step has updates. You will see them after finishing the proposal."), ocupado, trabajo.progreso);
      return;
    }
    compararDesde(d.mapa);
    actualizarMapa(d, mapa);
    if (trabajo.revision) revision = trabajo.revision;
  }
  if(compararHasta(d.mapa,trabajo,id=>{
    if(doc===d && d.mapa && ficha(d.mapa,id)) navegar(ubicacionAccion(d.mapa,id));
  })) compartirComparacion();
  if(trabajo.chat) return actividadChat(d,trabajo.chat,trabajo.publicable ? trabajo.progreso : undefined);
  const titulo = {
    listo: tr("Mapa disponible","Map available"),
    parcial: tr("Mapa parcial","Partial map"),
    interrumpido: tr("Mapeo interrumpido","Mapping interrupted"),
    en_curso: !trabajo.publicable ? tr("Leyendo las fuentes para preparar la portada","Reading the sources to prepare the overview")
      : trabajo.etapa === "cierre" ? tr("Comprobando el mapa antes de terminar","Checking the map before finishing")
      : tr("Puedes explorar la portada mientras ","You can explore the overview while ")+nombrePerfil()+tr(" revisa las acciones"," reviews the actions"),
  }[trabajo.estado];
  const p = trabajo.progreso;
  const profundidad = trabajo.publicable && p
    ? p.revisadas + "/" + p.total + tr(" acciones revisadas"," actions reviewed")
      + (p.fallidas ? " · " + p.fallidas + tr(" por reintentar"," to retry") : "")
      + (p.con_limites ? " · " + p.con_limites + tr(" con preguntas pendientes"," with open questions") : "")
    : "";
  const siguiente = trabajo.estado === "interrumpido" || trabajo.estado === "parcial"
    ? tr(`Para continuar, pulsa ${d.mapa ? "Actualizar mapa" : "Mapear repo"}.`, `To continue, click ${d.mapa ? "Update map" : "Map repository"}.`) : "";
  const cola=trabajo.cola;
  const rotulo=(id:string)=>ficha(d.mapa,id)?.nombre??id;
  const actual=cola?.en_revision && tr("Revisando ","Reviewing ")+rotulo(cola.en_revision);
  const pendiente=cola?.solicitada && (cola.turno_regular?tr("En espera · ","Waiting · "):tr("A continuación · ","Up next · "))+rotulo(cola.solicitada);
  const terminado=trabajo.estado==="listo" && trabajo.publicable && p && p.total>0 && p.revisadas===p.total;
  const mensaje=terminado ? [titulo,profundidad] :
    [actual ? tr("Puedes explorar la portada","You can explore the overview") : titulo, profundidad, actual, pendiente||(!actual && avisoMotor(trabajo.detalle ?? "")), siguiente];
  estadoMapa(d,mensaje.filter(Boolean).join(" · "),ocupado,trabajo.publicable ? p : undefined,terminado ? avisoMotor(trabajo.detalle ?? "") : "");
}
async function mapear() {
  if (!doc || !conProyecto() || iniciando === doc) return;
  const d = doc;
  iniciando = d;
  compararDesde(d.mapa,true);
  const actual = ++estadoVisita;
  estadoMapa(d, tr("Preparando el mapa…","Preparing the map…"), true);
  try {
    const trabajo = await api<Trabajo>("/api/mapa/iniciar", {
      documento_id: d.id,
      automatico: true,
      rama: ramaDestino(),
    }, sesionActual());
    if (doc === d && estadoVisita === actual) mostrarTrabajo(d, trabajo);
  } catch (error) {
    if (doc !== d) return;
    limpiarComparacion();
    const mensaje = error instanceof Error ? error.message : String(error);
    estadoMapa(d, mensaje, false);
    aviso(mensaje);
  } finally {
    if (iniciando === d) iniciando = null;
  }
}
async function seguirMapa() {
  if (!doc || !conProyecto() || iniciando === doc || consultando === doc) return;
  const d = doc;
  const actual = estadoVisita;
  consultando = d;
  try {
    const q = new URLSearchParams({
      documento_id: d.id,
      revision,
      rama: ramaDestino(),
    });
    const trabajo = await api<Trabajo>("/api/mapa/estado?" + q, undefined, sesionActual());
    if (doc === d && estadoVisita === actual) mostrarTrabajo(d, trabajo);
  } catch (error) {
    if (doc !== d || estadoVisita !== actual) return;
    if (el<HTMLButtonElement>("mapear").disabled) {
      estadoMapa(
        d,
        error instanceof Error ? error.message : String(error),
        false,
      );
    }
  } finally {
    if (consultando === d) consultando = null;
  }
}
sondearProyecto(seguirMapa, 1300);
export function iniciarMapeo() {
  tarea(mapear);
}
