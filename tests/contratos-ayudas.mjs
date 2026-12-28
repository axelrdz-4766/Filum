// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";

const paso = {
  id: "guardar",
  nombre: "Guardar",
  tipo: "accion",
  x: 120,
  y: 150,
  regla: "Guardar la nota",
  fuente: "",
};
async function seleccionado(call, elemento) {
  for (let i = 0; i < 70; i++) {
    const q = JSON.parse(await call("contexto", { alcance: "cambio" }));
    if (q.origen?.elemento === elemento) return q;
    await esperar(70);
  }
  assert.fail("El MCP no confirmó la selección de " + elemento);
}
async function guardar(p) {
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
}
function identidad(q) {
  return { documento_id: q.documento_id, sesion: q.sesion, version: q.version };
}

async function conMapa(t) {
  const repo = await proyecto(t),
    archivo = join(repo, "filum-prueba.filum");
  await writeFile(archivo, mapaHistorico());
  const s = await abrir(t, archivo, "/"),
    p = s.pagina;
  await p
    .getByText("Pizarra MCP · filum-prueba.filum", { exact: true })
    .waitFor();
  p.setDefaultTimeout(10000);
  const call = await cliente(s.url);
  async function mostrar(accion, paso, texto) {
    const q = JSON.parse(await call("contexto", { alcance: "cambio" }));
    await call("mostrar_flujo", {
      documento_id: q.documento_id,
      version: q.version,
      consulta: texto,
      accion_id: accion,
      paso_id: paso,
    });
    return seleccionado(call, paso);
  }
  return { ...s, repo, archivo, p, call, mostrar };
}
const acuerdoSesion = {
  cambio: "Explicar cómo volver a compartir la sesión caducada",
  conservar: "Cuando nunca hubo un dibujo, pedir abrir un archivo.",
  criterios: [
    "A los 45 segundos de inactividad se explica cómo volver a compartir.",
    "Antes del límite se entrega el dibujo.",
  ],
  fase: "Colaborar con Codex",
  etapa: "Recuperar sesión",
  preguntas: [],
  salidas: [
    {
      etiqueta: "Nunca hubo dibujo",
      resultado: "Pedir que se abra un archivo",
      destino_id: "abrir-archivo",
    },
    {
      etiqueta: "Sesión caducada",
      resultado: "Explicar cómo volver a compartir",
    },
    {
      etiqueta: "Sigue vigente",
      resultado: "¿Se puede confirmar la rama compartida?",
      destino_id: "comprobar-rama",
    },
  ],
};

export {
  paso,
  seleccionado,
  guardar,
  identidad,
  conMapa,
  acuerdoSesion,
};
