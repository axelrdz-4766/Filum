import { api, doc, ErrorLocal } from "./beta";
import { indiceMapa } from "./lenguaje-mapa";
import { camino } from "./mapa";
import { sesionActual } from "./compartir";

export type Candidato = {
  nombre: string;
  clase?: "accion" | "paso" | "decision" | "resultado" | "salida";
  motivo: string;
  accion_nombre: string;
  accion_id: string;
  paso_id?: string;
  relacion_id?: string;
  decision?: string;
  consecuencia?: string;
  destino: { relaciones?: string[]; accion_id: string; origen_id?: string; paso_id?: string };
  fuentes: { ruta: string; linea: number; simbolo?: string; rol?: string }[];
  entrada_http?: string;
  entradas_http?: string[];
};

export type ResultadoBusqueda = {
  resultados: Candidato[];
  destino?: Candidato["destino"];
  estado?: string;
  total?: number;
  sugerencias?: string[];
  siguiente?: number;
};
export function buscarDestinos(consulta: string, desde?: number): Promise<ResultadoBusqueda> {
  if (!doc) return Promise.resolve({ resultados: [] as Candidato[] });
  const actual = camino?.at(-1);
  const nivel = actual && doc.mapa?.acciones[actual] ? actual : undefined;
  const indice = indiceMapa(doc);
  return api<ResultadoBusqueda>("/api/mapa/buscar", {
    consulta,
    nivel,
    desde,
    sesion: sesionActual(),
    indice_version: indice.version,
  }).catch((e) => {
    if (!(e instanceof ErrorLocal) || e.recuperar !== "indice") throw e;
    return api<ResultadoBusqueda>("/api/mapa/buscar", {
      consulta,
      nivel,
      desde,
      indice: indice.datos,
    });
  });
}
