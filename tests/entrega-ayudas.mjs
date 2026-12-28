// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado, identidad } from "./contratos-ayudas.mjs";
export const prueba = ["node", "--test", "--test-reporter=tap", "prueba.cjs"];
export const saludo = { ruta: "saludo.js", antes: "anterior", despues: "hola" };
export async function taller(
  t,
  {
    opciones = {},
    entorno = {},
    contenido = {},
    configurar,
    procedimientos = { K1: prueba },
    pruebaJS = "require('node:test')('saluda',()=>require('node:assert/strict').equal(require('./saludo.js'),'hola'));\n",
  } = {},
) {
  const repo = await proyecto(t),
    archivo = join(repo, "taller.filum");
  await writeFile(
    archivo,
    JSON.stringify({
      id: "hola",
      formato: 7,
      pasos: [{ ...paso, nombre: "Mostrar el saludo" }],
      conexiones: [],
    }),
  );
  await writeFile(join(repo, "saludo.js"), "module.exports = 'anterior';\n");
  await writeFile(join(repo, "prueba.cjs"), pruebaJS);
  await configurar?.(repo);
  git(repo, "add", "saludo.js", "prueba.cjs");
  git(repo, "commit", "-qm", "Inicio");
  const s = await abrir(t, archivo, "/", opciones, entorno),
    p = s.pagina,
    call = await cliente(s.url);
  p.setDefaultTimeout(10000);
  await p.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(call, "guardar");
  await call("proponer_contrato", {
    ...identidad(ctx),
    operacion: "prueba",
    contenido: {
      cambio: "Decir hola al abrir",
      conservar: "El resto del mensaje",
      motivo: "Dar la bienvenida",
      fase: "Saludo",
      etapa: "Inicio",
      criterios: ["El saludo dice hola."],
      ...contenido,
    },
  });
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  await p.getByRole("button", { name: "Aprobar r1" }).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const q = {
    documento_id: "hola",
    sesion: ctx.sesion,
    contrato_id: "prueba",
    revision: 1,
    rama: "main",
  };
  async function post(endpoint, data) {
    const res = await fetch(s.url + "/api/ejecuciones/" + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await res.text();
    assert.equal(res.status, 200, body);
    return JSON.parse(body);
  }
  if (procedimientos) await post("procedimientos", { ...q, procedimientos });
  const ejecutar = async (cambios = [saludo], reintentar = undefined) => {
    const { intento } = JSON.parse(
      await call("iniciar_ejecucion", { ...q, reintentar }),
    );
    await call("entregar_parche", { ...q, intento: intento.id, cambios });
    const { recibo } = JSON.parse(await call("consultar_ejecucion", q));
    return {
      recibo,
      req: {
        sesion: q.sesion,
        documento_id: q.documento_id,
        intento: intento.id,
      },
    };
  };
  async function guardar() {
    await p.locator("#save").click();
    await p.getByText("Documento guardado.", { exact: true }).waitFor();
  }
  return { ...s, p, call, repo, archivo, q, post, ejecutar, guardar };
}
