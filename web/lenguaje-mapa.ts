import { t as tr } from "./idioma";
import type { Documento, Paso } from "./beta";
import { nombreAccion, texto } from "./mapa";
import type { Ficha, Fuente, PasoFlujo } from "./mapa";

function simbolos(fuentes?: Fuente[]) {
  return [...new Set((fuentes ?? []).flatMap(f => f.simbolo ? [f.simbolo] : []))];
}

export function entradasHttp(mapa: Documento["mapa"], id: string) {
  return Object.entries(mapa?.entradas ?? {}).flatMap(([clave, destino]) => {
    const ruta = clave.match(/ (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|TRACE) (\/\S+)$/);
    return destino === id && ruta ? [ruta[1] + " " + ruta[2]] : [];
  });
}

// Los niveles editados prevalecen sobre el recorrido originalmente mapeado.
let cache: {mapa:Documento["mapa"]; version:string; datos:ReturnType<typeof construir>} | undefined;
export function invalidarIndice() { cache=undefined; }
export function indiceMapa(doc:Documento) {
  if(!cache || cache.mapa!==doc.mapa) {
    cache={mapa:doc.mapa,version:crypto.randomUUID(),datos:construir(doc)};
  }
  return cache;
}
function construir(doc:Documento) {
  return Object.values(doc.mapa?.acciones ?? {}).map(f => {
    const dibujo = doc.niveles?.["accion:" + f.id];
    const porId = dibujo && new Map(dibujo.pasos.map(p => [p.id, p]));
    const conexiones = dibujo && new Map(dibujo.conexiones.map(c => [c.id,c]));
    const registrados = f.flujo?.pasos ?? [];
    const conocidos = new Set(registrados.map(p => p.id));
    const locales: PasoFlujo[] = (dibujo?.pasos ?? []).filter(p =>
      !conocidos.has(p.id) && !p.id.startsWith("mapa:") && !doc.mapa?.acciones[p.id]
    );
    const pasos = [...registrados, ...locales].flatMap(p => {
      const figura = porId?.get(p.id);
      if (porId && !figura) return [];
      const t=texto(f,"paso:"+p.id);
      return [{
        id:p.id, tipo:figura?.tipo??p.tipo,
        original:figura && figura.nombre!==(t?.nombre??p.nombre) ? undefined : p.nombre,
        alias:t?.alias,explicacion:t?.explicacion,
        nombre: figura?.nombre ?? t?.nombre ?? p.nombre,
        accion: p.accion,
        actor: p.actor,
        limites: f.profundidad?.limites?.filter(l => l.desde === p.id).map(l => ({...l,fuentes:p.fuentes})),
        regla: figura?.regla ?? p.regla,
        fuentes: p.fuentes ?? [],
        simbolos: simbolos(p.fuentes),
        desenlaces: f.flujo?.desenlaces?.filter(d => d.paso === p.id) ?? [],
      }];
    });
    const ids = new Set(pasos.map(p => p.id));
    const limites = (f.profundidad?.limites ?? []).flatMap(l => {
      const ancla = pasos.find(p => p.id === l.desde);
      return ancla ? [{...l, fuentes:ancla.fuentes}] : [];
    });
    const relaciones = (f.flujo?.relaciones ?? []).flatMap(r => {
      const local = conexiones?.get("mapa:relacion:" + r.id);
      if (r.tipo !== "secuencia" || (conexiones && !local)) return [];
      if (local && (local.desde !== r.desde || local.hasta !== r.hasta)) return [];
      const t=texto(f,"relacion:"+r.id);
      const enlace = local ?? {...r,etiqueta:t?.nombre??r.etiqueta};
      return ids.has(enlace.desde) && ids.has(enlace.hasta)
        ? [{...r,alias:t?.alias,explicacion:t?.explicacion,original:r.etiqueta, desde:enlace.desde, hasta:enlace.hasta, etiqueta:enlace.etiqueta}] : [];
    });
    const t=texto(f);
    return { id:f.id, nombre:nombreAccion(doc.mapa!,f), original:f.nombre,
      alias:t?.alias, explicacion:t?.explicacion,
      consumidores:f.consumidores ?? (f as Ficha & {consumidores_base?:string[]}).consumidores_base, controles:f.controles ?? [],
      entrada:f.entrada ?? f.resumen?.entrada, resultado:f.resultado ?? f.resumen?.resultado,
      actor:f.profundidad?.actor, tipo_revision:f.profundidad?.tipo ?? (f.error_revision ? "por_reintentar" : undefined),
      limites:[...limites, ...(f.preguntas_abiertas ?? [])],
      estado_revision:f.error_revision ? "por_reintentar" : !f.profundidad ? "por_revisar"
        : limites.length || f.preguntas_abiertas?.length ? "revisada_con_limites" : "revisada",
      decisiones:f.decisiones, regla:f.resultado, fuentes:f.fuentes, simbolos:simbolos(f.fuentes), entradas_http:entradasHttp(doc.mapa, f.id),
      desenlaces:f.flujo?.desenlaces?.filter(d => !d.paso || ids.has(d.paso)), relaciones, pasos };
  });
}

export function lecturaDe(ficha: Ficha | undefined, dibujo: Paso[]) {
  const flujo = ficha?.flujo;
  if (!flujo?.lectura?.length) return [];
  const visibles = new Map(dibujo.map(p => [p.id, p.nombre]));
  const porId = new Map(flujo.pasos.map(p => [p.id, p]));
  return flujo.lectura.flatMap(id => {
    const p = porId.get(id);
    const nombre = visibles.get(id);
    return p?.actor && nombre ? [{id, actor:p.actor, nombre, fuentes:p.fuentes ?? []}] : [];
  });
}
export const clasesDesenlace = {get efecto(){return tr("Resultado","Outcome");}, error:"Error", get sin_cambio(){return tr("Sin cambio","No change");}};
