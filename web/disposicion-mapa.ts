import { t as tr } from "./idioma";
import { useEffect, useState } from "react";
import ELK, { type ElkNode, type ElkPoint } from "elkjs/lib/elk-api";
import { doc, type Conexion, type Documento, type Grafo, type Paso } from "./beta";
import { centro, fuenteManuscrita, medida } from "./geometria";
import { esNodoResponsabilidad } from "./grafo-mapa";
import { nivelEditado, proyeccion, vistaDocumento } from "./mapa";

export type RutaDibujada = {
  puntos: ElkPoint[];
  rotulo?: ElkPoint & { width: number };
};
export type Disposicion = {
  posiciones: Map<string, ElkPoint>;
  rutas: Map<string, RutaDibujada>;
};
type Estado = "calculando" | "elk" | "pizarra";

const cache = new Map<string, Promise<Disposicion>>();
let elk: InstanceType<typeof ELK> | undefined;
let sonda: HTMLSpanElement | undefined;

function medir(texto: string, clase: string, ancho: number) {
  if (!sonda) {
    sonda = document.createElement("span");
    sonda.setAttribute("aria-hidden", "true");
    document.body.append(sonda);
  }
  sonda.className = clase + " sonda-elk";
  sonda.textContent = texto;
  sonda.style.maxWidth = ancho + "px";
  return { width: sonda.offsetWidth, height: sonda.offsetHeight };
}

const medidasNodo = new WeakMap<Paso, { texto: string; fuente: boolean; caja: ReturnType<typeof medir> }>();
const medidasRotulo = new WeakMap<Conexion, { texto: string; fuente: boolean; caja: ReturnType<typeof medir> }>();

export function medidaMapa(p: Paso) {
  if (p.tipo === "decision") return medida(p);
  const fuente = fuenteManuscrita(19);
  const ficha = proyeccion?.resumen;
  if (ficha?.id === p.id) {
    const titulo = medir(p.nombre, "titulo-ficha-breve", 260);
    const alto = (texto?: string) => medir(texto || tr("Por documentar","Not documented"), "texto-ficha-breve", 260).height;
    return {width: 300, height: 92 + titulo.height + alto(ficha.resumen?.entrada || ficha.entrada) +
      alto(ficha.resumen?.resultado || ficha.resultado)};
  }
  const responsabilidad = esNodoResponsabilidad(p.id);
  const texto = responsabilidad ? JSON.stringify([p.nombre, p.motivo]) : p.nombre;
  const anterior = medidasNodo.get(p);
  if (anterior?.texto === texto && anterior.fuente === fuente) return anterior.caja;
  const r = medir(p.nombre, "nodo", responsabilidad ? 202 : 250);
  const normal = medida(p);
  const detalle = responsabilidad && p.motivo ? medir(p.motivo, "proposito-tarjeta", 176) : null;
  const caja = {
    width: Math.max(responsabilidad ? 236 : normal.width, r.width),
    height: Math.max(normal.height, r.height + (detalle ? Math.min(detalle.height, 32) + 5 : 0)),
  };
  medidasNodo.set(p, { texto, fuente, caja });
  return caja;
}

function leerRotulo(c: Conexion) {
  const fuente = fuenteManuscrita(15);
  const anterior = medidasRotulo.get(c);
  if (anterior?.texto === c.etiqueta && anterior.fuente === fuente) return anterior.caja;
  const medida = medir(c.etiqueta, "edge", 190);
  const caja = { width: medida.width + 4, height: medida.height + 2 };
  medidasRotulo.set(c, { texto: c.etiqueta, fuente, caja });
  return caja;
}

function entradaELK(grafo: Grafo, inicio?: string): ElkNode {
  const children = grafo.pasos.map((p) => ({
    id: p.id,
    ...medidaMapa(p),
    ...(p.id === inicio && { layoutOptions: { "elk.layered.layering.layerConstraint": "FIRST" } }),
  }));
  const edges = grafo.conexiones.map((c) => ({
    id: c.id,
    sources: [c.desde],
    targets: [c.hasta],
    ...(c.etiqueta && {
      labels: [{ text: c.etiqueta, ...leerRotulo(c) }],
    }),
  }));
  return {
    id: "nivel-visible",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.padding": "[top=104,left=40,bottom=40,right=40]",
      "elk.spacing.nodeNode": "45",
      "elk.spacing.edgeLabel": "12",
      "elk.spacing.edgeNode": "24",
      "elk.layered.spacing.nodeNodeBetweenLayers": "78",
      "elk.layered.spacing.edgeNodeBetweenLayers": "20",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
      "elk.layered.edgeLabels.sideSelection": "SMART_DOWN",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      ...(children.length > 64 && { "elk.layered.wrapping.strategy": "MULTI_EDGE" }),
      "elk.aspectRatio": "1.4",
    },
    children,
    edges,
  };
}

async function distribuir(entrada: ElkNode): Promise<Disposicion> {
  elk ??= new ELK({ workerFactory: () => new Worker("/bundle/elk-worker.min.js") });
  const dibujo = await elk.layout(entrada);
  const posiciones = new Map<string, ElkPoint>();
  for (const p of dibujo.children ?? []) {
    const x = Math.round(p.x ?? 0), y = Math.round(p.y ?? 0);
    if (x < 0 || y < 0 || x > 20000 || y > 20000)
      throw new Error(tr("La disposición excede los límites de la pizarra.","The layout exceeds the board limits."));
    posiciones.set(p.id, { x, y });
  }
  const rutas = new Map<string, RutaDibujada>();
  for (const e of dibujo.edges ?? []) {
    const seccion = e.sections?.[0];
    if (!seccion) continue;
    const rotulo = e.labels?.[0];
    const puntos = [seccion.startPoint, ...(seccion.bendPoints ?? []), seccion.endPoint];
    rutas.set(e.id, {
      puntos,
      ...(rotulo?.x !== undefined && rotulo.y !== undefined && {
        rotulo: {
          x: rotulo.x + (rotulo.width ?? 0) / 2,
          y: rotulo.y + (rotulo.height ?? 0) / 2,
          width: rotulo.width ?? 0,
        },
      }),
    });
  }
  return { posiciones, rutas };
}

export function useDisposicion(d: Documento, activo: boolean, inicio?: string) {
  const firma = activo && d.pasos.length ? JSON.stringify(entradaELK(d, inicio)) : "";
  const [actual, setActual] = useState<{ firma: string; disposicion?: Disposicion }>();
  useEffect(() => {
    if (!firma) return;
    let visible = true;
    let peticion = cache.get(firma);
    if (!peticion) {
      peticion = distribuir(JSON.parse(firma));
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(firma, peticion);
    }
    void peticion.then((disposicion) => {
      if (!visible || !doc || vistaDocumento(doc) !== d) return;
      if (!nivelEditado(doc)) {
        for (const p of d.pasos) Object.assign(p, disposicion.posiciones.get(p.id));
      }
      setActual({ firma, disposicion });
    }, () => {
      cache.delete(firma);
      if (visible) setActual({ firma });
    });
    return () => { visible = false; };
  }, [d, firma]);
  const disposicion = actual?.firma === firma ? actual.disposicion : undefined;
  const estado: Estado = disposicion ? "elk" : firma && actual?.firma !== firma ? "calculando" : "pizarra";
  return { disposicion, estado };
}

function ajustarRombo(p: Paso, borde: ElkPoint, siguiente: ElkPoint): ElkPoint {
  if (p.tipo !== "decision") return borde;
  const { width, height } = medidaMapa(p);
  const x = p.x + width / 2, y = p.y + height / 2;
  const escala = (diferencia: number, lado: number) =>
    Math.max(0, 1 - (2 * Math.abs(diferencia)) / lado);
  if (Math.abs(borde.x - siguiente.x) < 0.5) {
    return { x: borde.x, y: y + Math.sign(siguiente.y - y) * (height / 2) * escala(borde.x - x, width) };
  }
  return { x: x + Math.sign(siguiente.x - x) * (width / 2) * escala(borde.y - y, height), y: borde.y };
}
export function rutaELK(d: Disposicion | undefined, id: string, desde: Paso, hasta: Paso) {
  if (!d) return;
  const ruta = d.rutas.get(id);
  if (!ruta || ![desde, hasta].every((p) => {
    const pos = d.posiciones.get(p.id);
    return p.x === pos?.x && p.y === pos?.y;
  })) return;
  if (desde.tipo !== "decision" && hasta.tipo !== "decision") return ruta;
  const puntos = [...ruta.puntos];
  const fin = puntos.length - 1;
  puntos[0] = ajustarRombo(desde, ruta.puntos[0], ruta.puntos[1]);
  puntos[fin] = ajustarRombo(hasta, ruta.puntos[fin], ruta.puntos[fin - 1]);
  return { ...ruta, puntos };
}

// Fuera del trazado de ELK, dos sentidos entre los mismos bloques tendrían
// un único punto medio. Dar a cada flecha su propio trazo y rótulo.
export function desviarParalelas(g: Grafo, dimensiones = medida) {
  const grupos=new Map<string,Conexion[]>();
  const rutas=new Map<string,RutaDibujada>();
  for(const c of g.conexiones){
    const clave=JSON.stringify([c.desde,c.hasta].sort());
    const grupo=grupos.get(clave)??[];
    grupo.push(c);
    grupos.set(clave,grupo);
  }
  const nodos=new Map(g.pasos.map(p=>[p.id,p]));
  function borde(p:Paso, r:ElkPoint){
    const {width,height}=dimensiones(p);
    const x=p.x+width/2,y=p.y+height/2;
    const u=Math.abs(r.x-x)*2/width, v=Math.abs(r.y-y)*2/height;
    const k=Math.max(1,p.tipo==="decision"?u+v:Math.max(u,v));
    return {x:x+(r.x-x)/k,y:y+(r.y-y)/k};
  }
  for(const grupo of grupos.values()){
    if(grupo.length<2)continue;
    const a=nodos.get(grupo[0].desde),b=nodos.get(grupo[0].hasta);
    if(!a||!b)continue;
    const inicio=centro(a,dimensiones),fin=centro(b,dimensiones);
    const dx=fin.x-inicio.x,dy=fin.y-inicio.y;
    const distancia=Math.hypot(dx,dy);
    if(!distancia)continue;
    const rotulos=grupo.map(leerRotulo);
    const espacio=Math.max(76,...rotulos.map(t=>Math.abs(dy/distancia)*t.width+Math.abs(dx/distancia)*(t.height+24)+16));
    grupo.forEach((c,i)=>{
      const desplazamiento=(i-(grupo.length-1)/2)*espacio;
      const medio={x:(inicio.x+fin.x)/2-dy/distancia*desplazamiento,
          y:(inicio.y+fin.y)/2+dx/distancia*desplazamiento};
      const puntos=[borde(a,medio),medio,borde(b,medio)];
      rutas.set(c.id,{puntos:c.desde===a.id?puntos:puntos.reverse(),rotulo:{...medio,width:rotulos[i].width}});
    });
  }
  return rutas;
}
