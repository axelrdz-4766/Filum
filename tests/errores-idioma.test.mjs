// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

async function preparar(t) {
  const repo = await proyecto(t);
  const archivo = join(repo, "example.filum");
  await writeFile(archivo, JSON.stringify({
    formato: 8, id: "cine", pasos: [], conexiones: [],
  }));
  await writeFile(join(repo, "ilegible.filum"), "{");
  const estado = await abrir(t, archivo, "/", { locale: "en-CA" });
  await estado.pagina.getByText("MCP board · example.filum", { exact: true }).waitFor();
  return estado;
}

test("Cada petición recibe el diagnóstico en su idioma sin cambiar el estado HTTP", async t => {
  const {url} = await preparar(t);
  async function pedir([idioma, patron, nombre="archivo.cpp"]) {
    const r = await fetch(url+"/api/documentos/abrir", {
      method: "POST",
      body: JSON.stringify({ nombre, rama: "main" }),
      headers: { "Content-Type": "application/json", ...(idioma ? {"X-Filum-Idioma":idioma} : {}) },
    });
    assert.equal(r.status, 400);
    assert.match(await r.text(), patron);
  }
  await Promise.all([
    ["en",/^Choose a filename/], ["es",/^Elige un nombre/],
    ["en",/^Unreadable document: .*line 1/, "ilegible.filum"],
    ["es",/^Documento ilegible: .*line 1/, "ilegible.filum"],
    [null,/^Elige un nombre/], ["fr",/^Elige un nombre/],
  ].map(pedir));
});

test("MCP conserva el código del error, el nombre de la herramienta y la autorización", async t => {
  const {url,pagina:p} = await preparar(t);
  const llamar = await cliente(url, null, { autorizar: false });
  const {id} = JSON.parse(await llamar("capacidades"));
  const argumento = {documento_id:"otro", version:"vieja", elemento_id:"ruta"};
  await assert.rejects(llamar("detalle_mapa", argumento), e =>
    e.message.includes("-32602") && e.message.includes("Permission missing for detalle_mapa") && e.message.includes(id.slice(0,6)));
  assert.ok((await p.request.post(url+"/api/conexion/clientes",{data:{id,permiso:"trabajar"}})).ok());
  await assert.rejects(llamar("detalle_mapa", argumento), /The context changed\. Query contexto again\./);
  await p.locator("#configuracion").click();
  await p.locator("#idioma").selectOption("es");
  await p.waitForFunction(()=>document.documentElement.matches(":lang(es)"));
  await p.keyboard.press("Escape");
  for (let i=0;i<50;i++) {
    const datos=JSON.parse(await llamar("contexto"));
    if (datos.idioma==="es") break;
    await new Promise(r=>setTimeout(r,50));
  }
  await assert.rejects(llamar("detalle_mapa", argumento), /Cambió el contexto\. Vuelve a consultar contexto\./);
});

test("La vista reconstruye los avisos del motor sin alterar literales ni preguntas", async t => {
  const { avisoMotor } = await import("../web/diagnostico.ts");
  const motor = (await import("../src/idioma/motor.json", { with: {type:"json"} })).default;
  t.mock.getter(globalThis, "navigator", () => ({language:"en-US"}));
  const campo = /\{[a-z_]*(?::\?)?\}/g;
  for (const [original, traducido] of Object.entries(motor)) {
    const muestra = s => s.replace(campo,"«Guardar»/💡.rs");
    const entrada = muestra(original);
    assert.equal(avisoMotor(entrada), muestra(traducido), original);
    assert.equal(avisoMotor(entrada, "decision_pendiente"), entrada);
  }
  assert.equal(avisoMotor("Mi programa escribió «Falta una prueba»"), "Mi programa escribió «Falta una prueba»");
  t.mock.getter(globalThis, "navigator", () => ({language:"es-MX"}));
  assert.equal(avisoMotor("Pruebas de Node superadas · 1 de 1."), "Pruebas de Node superadas · 1 de 1.");
});
