import type { Documento, Paso } from "./beta";
import type { RevisionContrato } from "./contratos";
import { medida } from "./geometria";
import { proyeccion } from "./mapa";
import { medidaMapa } from "./disposicion-mapa";

// Proyecta solo las salidas del origen. El resto del lienzo conserva sus coordenadas.
export function proyectarRevision(
  d: Documento,
  revision: RevisionContrato,
): Documento | undefined {
  const salidas = revision.contenido.salidas;
  if (!salidas) return;
  const origen = revision.origenes[0];
  const conexion = d.conexiones.find((c) => c.id === origen.elemento);
  const idPaso =
    conexion?.desde ??
    (d.pasos.some((p) => p.id === origen.elemento)
      ? origen.elemento
      : proyeccion?.inicio);
  const paso = d.pasos.find((p) => p.id === idPaso);
  if (!paso) return;
  const pasos = [...d.pasos];
  const conexiones = d.conexiones.filter((c) =>
    conexion ? c.id !== conexion.id : c.desde !== paso.id,
  );
  const ids = new Set([...pasos, ...d.conexiones].map((e) => e.id));
  function identificador(tipo: string, indice: number) {
    let id = "contrato:" + tipo + ":" + indice;
    while (ids.has(id)) id += "-";
    ids.add(id);
    return id;
  }
  const medir = proyeccion ? medidaMapa : medida;
  const origenMedido = medir(paso);
  for (const [i, salida] of salidas.entries()) {
    let destino = salida.destino_id
      ? pasos.find((p) => p.id === salida.destino_id)
      : undefined;
    if (!destino) {
      const nueva: Paso = {
        id: identificador("resultado", i),
        tipo: "resultado",
        nombre: salida.resultado,
        x: paso.x + origenMedido.width + 112,
        y: paso.y,
        regla: "",
        motivo: "",
        borrador: "",
        fuente: "",
      };
      const caja = medir(nueva);
      while (
        pasos.some((p) => {
          const m = medir(p);
          return (
            nueva.x < p.x + m.width + 20 &&
            nueva.x + caja.width + 20 > p.x &&
            nueva.y < p.y + m.height + 20 &&
            nueva.y + caja.height + 20 > p.y
          );
        })
      )
        nueva.y += caja.height + 55;
      pasos.push(nueva);
      destino = nueva;
    }
    conexiones.push({
      id: identificador("salida", i),
      desde: paso.id,
      hasta: destino.id,
      etiqueta: salida.etiqueta,
    });
  }
  return { ...d, pasos, conexiones };
}
