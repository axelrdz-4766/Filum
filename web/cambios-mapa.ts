// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t as tr } from "./idioma";
import type { Mapa, Ficha } from "./mapa";

type Detalle =
  | { tipo: "nueva" | "retirada" }
  | { tipo: "alta" | "baja"; valor: string }
  | { tipo: "cambio"; antes: string; ahora: string };

function textoDetalle(d: Detalle): string {
  switch (d.tipo) {
    case "nueva": return tr("Nueva acción", "New action");
    case "retirada": return tr("Acción retirada", "Action removed");
    case "alta": return tr("Se añadió · ", "Added · ") + d.valor;
    case "baja": return tr("Se retiró · ", "Removed · ") + d.valor;
    case "cambio":
      return tr("Antes · ", "Before · ") + d.antes + tr("\nAhora · ", "\nNow · ") + d.ahora;
  }
}

type Diferencia = {
  id: string;
  nombre: string;
  detalles: Detalle[];
  retirada: boolean;
};
type Campo = [string, string];
type Lectura = { nombre: string; campos: Map<string, string> };

function leer(f: Ficha, enlaces: Campo[]): Lectura {
  const campos = new Map<string, string>();
  const pasos = new Map(f.flujo?.pasos.map((p) => [p.id, p.nombre]));
  const anotar = (k: string, v?: string) => {
    if (v) campos.set(k, v);
  };
  anotar("Acción", f.nombre);
  anotar("Entrada", f.entrada);
  anotar("Resultado", f.resultado);
  anotar("Actor", f.profundidad?.actor);
  if (f.flujo) anotar("Inicio", f.flujo.inicio);
  for (const x of f.decisiones ?? []) anotar("Decisión " + x, x);
  for (const x of f.subacciones ?? []) anotar("Subacción " + x, x);
  for (const p of f.flujo?.pasos ?? []) {
    anotar("Paso " + p.id, p.nombre);
    anotar("Regla " + p.id, p.regla);
    anotar("Responsable " + p.id, p.actor);
    anotar("Tipo " + p.id, p.tipo);
    anotar("Destino " + p.id, p.accion);
  }
  for (const r of f.flujo?.relaciones ?? []) {
    anotar("Conexión " + r.id, r.etiqueta);
    anotar("Enlace " + r.id, JSON.stringify([r.desde, r.hasta, r.tipo]));
  }
  for (const r of f.flujo?.desenlaces ?? []) {
    anotar(
      "Salida " + JSON.stringify([r.paso, r.condicion, r.clase]),
      r.condicion + " · " + (pasos.get(r.paso ?? "") ?? r.clase),
    );
  }
  for (const [k, v] of enlaces) anotar(k, v);
  return { nombre: f.nombre, campos };
}

// Sólo se comparan descripciones y recorridos. Los números de línea y las
// huellas pueden cambiar aunque la decisión siga siendo la misma.
function captura(m: Mapa) {
  const enlaces = new Map<string, Campo[]>();
  for (const r of m.relaciones ?? []) {
    const v = enlaces.get(r.desde) ?? [];
    v.push(["Relación " + r.id, [r.tipo, r.etiqueta, r.hasta].join(" · ")]);
    enlaces.set(r.desde, v);
  }
  return {
    version: m.version,
    acciones: new Map(
      Object.values(m.acciones).map((f) => [
        f.id,
        leer(f, enlaces.get(f.id) ?? []),
      ]),
    ),
  };
}
function comparar(base: ReturnType<typeof captura>, m: Mapa): Diferencia[] {
  const actual = captura(m);
  const salida: Diferencia[] = [];
  for (const id of new Set([
    ...base.acciones.keys(),
    ...actual.acciones.keys(),
  ])) {
    const a = base.acciones.get(id),
      b = actual.acciones.get(id);
    if (!a || !b) {
      salida.push({
        id,
        nombre: (b ?? a)!.nombre,
        detalles: [{ tipo: b ? "nueva" : "retirada" }],
        retirada: !b,
      });
      continue;
    }
    const detalles: Detalle[] = [];
    for (const k of new Set([...a.campos.keys(), ...b.campos.keys()])) {
      const x = a.campos.get(k),
        y = b.campos.get(k);
      if (x === y || (k.startsWith("Salida ") && x && y)) continue;
      const [etiqueta] = k.split(" ");
      const idCampo = k.slice(etiqueta.length + 1);
      if (
        ["Tipo", "Responsable"].includes(etiqueta) &&
        (!a.campos.has("Paso " + idCampo) || !b.campos.has("Paso " + idCampo))
      )
        continue;
      const presentar = (valor: string, lectura: Lectura) => {
        const nombre = (id: string) => lectura.campos.get("Paso " + id) ?? id;
        if (etiqueta === "Inicio") return nombre(valor);
        if (etiqueta === "Enlace") {
          const [desde, hasta] = JSON.parse(valor);
          return [
            nombre(desde),
            lectura.campos.get("Conexión " + idCampo),
            nombre(hasta),
          ]
            .filter(Boolean)
            .join(" → ");
        }
        return valor;
      };
      if (
        etiqueta === "Conexión" &&
        a.campos.get("Enlace " + idCampo) !== b.campos.get("Enlace " + idCampo)
      )
        continue;
      detalles.push(
        !x
          ? { tipo: "alta", valor: presentar(y!, b) }
          : !y
            ? { tipo: "baja", valor: presentar(x, a) }
            : { tipo: "cambio", antes: presentar(x, a), ahora: presentar(y, b) },
      );
    }
    if (detalles.length)
      salida.push({ id, nombre: b.nombre, detalles, retirada: false });
  }
  return salida;
}

const barra = document.getElementById("cambiosMapa")!;
const panel = document.getElementById(
  "detalleCambiosMapa",
) as HTMLDialogElement;
const resumen = barra.querySelector("span")!;
let base: ReturnType<typeof captura> | undefined;
let manual = false;
let revisionVista = "";
export let comparacionMapa:
  | {
      antes: string;
      despues: string;
      estado: "pendiente" | "recorrido" | "codigo" | "sin_diferencias";
      resumen: string;
      rutas: string[];
      acciones: string[];
      parcial: boolean;
    }
  | undefined;
export function limpiarComparacion() {
  comparacionMapa = undefined;
  base = undefined;
  manual = false;
  revisionVista = "";
  barra.hidden = true;
  panel.close();
  panel.querySelector("section")!.replaceChildren();
  barra.querySelector("button")!.onclick = null;
}
export function compararDesde(m: Mapa | undefined, porBoton = false) {
  if (!m) return;
  if (porBoton) {
    manual = true;
    barra.hidden = true;
  }
  base ??= captura(m);
}

type Fin = {
  estado: string;
  revision?: string;
  chat?: unknown;
  publicable?: boolean;
  progreso?: { total: number; revisadas: number; fallidas?: number };
};
export function compararHasta(
  m: Mapa | undefined,
  t: Fin,
  abrir: (id: string) => void,
) {
  if (
    !base ||
    !m ||
    t.chat ||
    t.estado === "en_curso" ||
    t.estado === "disponible"
  )
    return;
  if (!manual && t.revision && t.revision === revisionVista) return;
  const p = t.progreso;
  const incompleto = t.estado !== "listo";
  if (
    incompleto &&
    t.estado !== "interrumpido" &&
    (!t.publicable || (p && p.revisadas + (p.fallidas ?? 0) < p.total))
  )
    return;
  const difs = comparar(base, m);
  const otrasFuentes = base.version !== m.version;
  const rutas = otrasFuentes ? Object.keys(m.actualizacion?.cambios ?? {}) : [];
  const antes = base.version;
  base = undefined;
  revisionVista = t.revision ?? "";
  if (!manual && !otrasFuentes && !difs.length) return;
  manual = false;
  const describir = () => incompleto
    ? tr("Revisión incompleta · Quedan puntos por comprobar","Incomplete review · Some points still need checking")
    : difs.length
      ? difs.length === 1
        ? tr("Cambió un recorrido","One flow changed")
        : tr("Cambiaron " + difs.length + " recorridos", difs.length + " flows changed")
      : rutas.length
        ? tr("Cambió el código · Sin diferencias en el flujo mapeado","Code changed · No differences in the mapped flow")
        : otrasFuentes
          ? tr("Nueva revisión · Sin diferencias en el flujo mapeado","New revision · No differences in the mapped flow")
          : tr("El mapa ya está al día","The map is up to date");
  comparacionMapa = {
    antes,
    despues: m.version,
    estado: incompleto
      ? "pendiente"
      : difs.length
        ? "recorrido"
        : rutas.length
          ? "codigo"
          : "sin_diferencias",
    get resumen() { return describir(); },
    rutas: rutas.slice(0, 64),
    acciones: difs.slice(0, 24).map((d) => d.id),
    parcial: incompleto || rutas.length > 64 || difs.length > 24,
  };
  resumen.textContent = comparacionMapa.resumen;
  const ver = barra.querySelector("button")!;
  ver.hidden = !difs.length && !rutas.length && !incompleto;
  ver.onclick = () => {
    const cuerpo = panel.querySelector("section")!;
    cuerpo.replaceChildren();
    const agregar = (tipo: string, texto: string) => {
      const n = document.createElement(tipo);
      n.textContent = texto;
      cuerpo.append(n);
      return n;
    };
    agregar("p", resumen.textContent!);
    for (const dif of difs) {
      const fila = agregar(dif.retirada ? "h3" : "button", dif.nombre);
      if (!dif.retirada)
        fila.onclick = () => {
          panel.close();
          abrir(dif.id);
        };
      const ul = agregar("ul", "");
      for (const detalle of dif.detalles) {
        const li = document.createElement("li");
        li.textContent = textoDetalle(detalle);
        ul.append(li);
      }
    }
    if (incompleto) {
      for (const f of Object.values(m.acciones)) {
        const notas = [
          ...(f.preguntas_abiertas ?? []),
          ...(f.profundidad?.limites ?? []),
        ].map((x) => x.pregunta);
        if (f.error_revision) notas.push(f.error_revision);
        if (notas.length) agregar("p", f.nombre + " · " + notas.join(" · "));
      }
    }
    if (rutas.length) {
      agregar("h3", tr("Archivos de la última actualización","Files from the latest update"));
      for (const ruta of rutas) agregar("code", ruta);
    }
    agregar(
      "small",
      tr("Esta comparación describe el mapa. Para comprobar el comportamiento real, revisa las pruebas de la entrega.","This comparison describes the map. To check actual behavior, review the delivery tests."),
    );
    panel.showModal();
  };
  barra.hidden = false;
  return true;
}
window.addEventListener("filum-idioma", () => {
  if (comparacionMapa) resumen.textContent = comparacionMapa.resumen;
});
barra.querySelector("button:last-child")!.addEventListener("click", () => {
  barra.hidden = true;
});
