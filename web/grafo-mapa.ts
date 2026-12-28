import { t as tr } from "./idioma";
import type { Grafo, Paso } from "./beta";
import { nombreAccion, texto, tieneRecorrido } from "./mapa";
import type { Ficha, Mapa, PasoFlujo, Relacion, Responsabilidad } from "./mapa";

const prefijoResponsabilidad = "mapa:responsabilidad:";
export const sinResponsabilidad = "mapa:sin-responsabilidad";
export const idResponsabilidad = (id: string) => prefijoResponsabilidad + id;
export const esNodoResponsabilidad = (id: string) =>
  id === sinResponsabilidad || id.startsWith(prefijoResponsabilidad);
const idRelacion = (id: string) => "mapa:relacion:" + id;

export type NivelMapa =
  | { tipo: "portada" }
  | { tipo: "responsabilidad" | "accion"; id: string };
export type ElementoMapa =
  | { tipo: "responsabilidad"; id: string }
  | { tipo: "accion"; id: string; externo?: boolean }
  | { tipo: "paso"; id: string; paso: PasoFlujo }
  | {
      tipo: "relacion";
      id: string;
      desde: string;
      hasta: string;
      clase: Relacion["tipo"];
      relaciones: Relacion[];
    };

export type Proyeccion = Grafo & {
  nivel: NivelMapa;
  elementos: Map<string, ElementoMapa>;
  inicio?: string;
  resumen?: Ficha;
};
export const nombresRelacion: Record<Relacion["tipo"], string> = {
  get secuencia(){return tr("Secuencia","Sequence");},
  get uso(){return tr("Uso","Uses");},
  get pertenencia(){return tr("Pertenencia","Part of");},
};

export const esMapaEstructurado = (mapa?: Mapa) =>
  !!mapa && (
    mapa.responsabilidades !== undefined ||
    mapa.relaciones !== undefined ||
    Object.values(mapa.acciones).some((f) => f.flujo !== undefined || f.resumen !== undefined)
  );

export function responsabilidades(mapa: Mapa): Responsabilidad[] {
  const grupos = mapa.responsabilidades ?? [];
  const asignadas = new Set(grupos.flatMap(({ acciones }) => acciones));
  const libres = Object.keys(mapa.acciones).filter((id) => !asignadas.has(id));
  if (!libres.length) return grupos;
  // La tarjeta es una vía de acceso. No atribuimos una responsabilidad que el mapa no acredita.
  const ejemplos = [...new Set(libres.map(id => nombreAccion(mapa, mapa.acciones[id])))]
    .sort((a,b) => a.length - b.length).slice(0, 2);
  return [...grupos, {
    id: "", nombre: grupos.length ? tr("Otras acciones","Other actions") : tr("Acciones del proyecto","Project actions"),
    proposito: ejemplos.join("\n"), acciones: libres,
  }];
}
const nodoResponsabilidad = (r: Responsabilidad) =>
  r.id ? idResponsabilidad(r.id) : sinResponsabilidad;
export function responsabilidad(mapa: Mapa, id?: string | null) {
  if (!id || !esNodoResponsabilidad(id)) return;
  return responsabilidades(mapa).find((r) => nodoResponsabilidad(r) === id);
}
export function ubicacionAccion(mapa: Mapa, id: string) {
  if (!esMapaEstructurado(mapa)) {
    const rutas = mapa.raices.map(raiz => [raiz]);
    const visitadas = new Set<string>();
    for (const ruta of rutas) {
      const actual = ruta[ruta.length - 1];
      if (actual === id) return ruta;
      if (visitadas.has(actual)) continue;
      visitadas.add(actual);
      for (const hijo of mapa.acciones[actual]?.subacciones ?? []) rutas.push([...ruta, hijo]);
    }
    return [id];
  }
  const grupo = responsabilidades(mapa).find((r) => r.acciones.includes(id));
  return grupo ? [nodoResponsabilidad(grupo), id] : [id];
}
export function nombreNivel(mapa: Mapa, id: string) {
  const f=mapa.acciones[id];
  return responsabilidad(mapa, id)?.nombre ?? (f ? nombreAccion(mapa,f) : id);
}

export function dibujarMapa(mapa: Mapa, id?: string): Proyeccion {
  const padre = id ? mapa.acciones[id] : undefined;
  const grupo = responsabilidad(mapa, id);
  const nivel: NivelMapa = padre
    ? { tipo: "accion", id: padre.id }
    : grupo
      ? { tipo: "responsabilidad", id: grupo.id || sinResponsabilidad }
      : { tipo: "portada" };
  const dibujo: Proyeccion = { nivel, pasos: [], conexiones: [], elementos: new Map() };
  function nodo(
    id: string,
    nombre: string,
    elemento: ElementoMapa,
    campos: Partial<Pick<Paso, "tipo" | "regla" | "motivo" | "fuente">> = {},
  ) {
    if (dibujo.elementos.has(id)) return;
    const i = dibujo.pasos.length;
    dibujo.pasos.push({
      id,
      nombre,
      tipo: "accion",
      x: 38 + (i % 4) * 250,
      y: Math.min(20000, 105 + Math.floor(i / 4) * 152),
      regla: "",
      motivo: "",
      borrador: "",
      fuente: "",
      ...campos,
    });
    dibujo.elementos.set(id, elemento);
  }
  function accion(id: string, externo = false) {
    const ficha = mapa.acciones[id];
    if (!ficha) return;
    nodo(id, nombreAccion(mapa,ficha), { tipo: "accion", id, externo }, {
      motivo: ficha.motivo ?? "",
      fuente: ficha.fuentes?.[0]?.ruta ?? "",
    });
  }
  function enlace(
    id: string,
    desde: string,
    hasta: string,
    etiqueta: string,
    relaciones: Relacion[],
  ) {
    if (!dibujo.elementos.has(desde) || !dibujo.elementos.has(hasta)) return;
    const clase = relaciones[0].tipo;
    dibujo.conexiones.push({ id, desde, hasta, etiqueta });
    dibujo.elementos.set(id, { tipo: "relacion", id, desde, hasta, clase, relaciones });
  }
  function relacionesDirectas(relaciones: Relacion[]) {
    for (const r of relaciones)
      enlace(idRelacion(r.id), r.desde, r.hasta, texto(padre,"relacion:"+r.id)?.nombre ?? r.etiqueta, [r]);
  }
  if (padre?.flujo && tieneRecorrido(padre)) {
    dibujo.inicio = padre.flujo.inicio;
    for (const paso of padre.flujo.pasos) {
      nodo(paso.id, texto(padre,"paso:"+paso.id)?.nombre ?? paso.nombre, { tipo: "paso", id: paso.id, paso }, {
        tipo: paso.tipo,
        regla: paso.regla ?? "",
      });
    }
    const secuencias = padre.flujo.relaciones.filter(r => r.tipo === "secuencia");
    for (const r of secuencias) {
      for (const extremo of [r.desde, r.hasta])
        if (!dibujo.elementos.has(extremo)) accion(extremo, true);
    }
    relacionesDirectas(secuencias);
  } else if (padre) {
    dibujo.resumen = padre;
    accion(padre.id);
  } else if (grupo) {
    const miembros = grupo.acciones;
    for (const id of miembros) accion(id);
    const internos = new Set(miembros);
    const relacionadas = (mapa.relaciones ?? []).filter(
      (r) => internos.has(r.desde) || internos.has(r.hasta),
    );
    for (const r of relacionadas) {
      for (const id of [r.desde, r.hasta]) accion(id, !internos.has(id));
    }
    relacionesDirectas(relacionadas);
  } else {
    const grupos = responsabilidades(mapa);
    const pertenencia = new Map<string, string[]>();
    for (const grupo of grupos) {
      const id = nodoResponsabilidad(grupo);
      nodo(id, grupo.nombre, { tipo: "responsabilidad", id: grupo.id || sinResponsabilidad }, {
        motivo: grupo.proposito,
      });
      for (const miembro of grupo.acciones) {
        const ids = pertenencia.get(miembro) ?? [];
        ids.push(id);
        pertenencia.set(miembro, ids);
      }
    }
    const agrupadas = new Map<string, { desde: string; hasta: string; relaciones: Relacion[] }>();
    for (const r of mapa.relaciones ?? []) {
      for (const desde of pertenencia.get(r.desde) ?? [idResponsabilidad(r.desde)]) {
        for (const hasta of pertenencia.get(r.hasta) ?? [idResponsabilidad(r.hasta)]) {
          if (desde === hasta || !dibujo.elementos.has(desde) || !dibujo.elementos.has(hasta)) continue;
          const clave = JSON.stringify([desde, hasta, r.tipo]);
          const entrada = agrupadas.get(clave) ?? { desde, hasta, relaciones: [] };
          entrada.relaciones.push(r);
          agrupadas.set(clave, entrada);
        }
      }
    }
    for (const [clave, { desde, hasta, relaciones }] of agrupadas) {
      const tipo = nombresRelacion[relaciones[0].tipo];
      const etiqueta = relaciones.length === 1 ? relaciones[0].etiqueta : `${tipo} · ${relaciones.length} ${tr("relaciones","relationships")}`;
      enlace("mapa:agregado:" + clave, desde, hasta, etiqueta, relaciones);
    }
  }
  return dibujo;
}

export function conexionesAccion(mapa: Mapa, accion: Ficha) {
  const entrantes = (mapa.relaciones ?? []).filter(
    (r) => r.tipo !== "pertenencia" && r.hasta === accion.id,
  );
  const salientes = (mapa.relaciones ?? []).filter(
    (r) => r.tipo !== "pertenencia" && r.desde === accion.id,
  );
  const llamadores = new Set(entrantes.map((r) => r.desde));
  for (const f of Object.values(mapa.acciones)) {
    if (f.id === accion.id) continue;
    if (f.flujo?.pasos.some((p) => p.accion === accion.id) ||
        f.flujo?.relaciones.some((r) => r.tipo !== "pertenencia" && r.hasta === accion.id))
      llamadores.add(f.id);
  }
  return { llamadores: [...llamadores], entrantes, salientes };
}
