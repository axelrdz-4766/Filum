// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  mkdir,
  writeFile,
  readFile,
  rename,
  symlink,
  unlink,
  link,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { prueba, taller } from "./entrega-ayudas.mjs";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import {
  identidad,
  seleccionado,
  paso,
  guardar as guardarDocumento,
} from "./contratos-ayudas.mjs";
const ruta = "dist/objetivo.txt";
const contenido = {
  criterios: ["Saluda según el archivo generado.", "El módulo exporta texto."],
  entradas: { K1: [ruta] },
};
const pruebaJS = `const fs = require("node:fs");
require("node:test")("compara",()=>require("node:assert/strict").equal(require("./saludo.js"),fs.readFileSync("dist/objetivo.txt","utf8").split("|")[0]));
`;
const opciones = {
  contenido,
  pruebaJS,
  procedimientos: { K1: prueba, K2: [...prueba.slice(0, -1), "otra.test.cjs"] },
  configurar: async (repo) => {
    await mkdir(join(repo, "dist"));
    await writeFile(join(repo, ".gitignore"), "dist/\n");
    await writeFile(join(repo, ruta), "hola|UN_VALOR_QUE_NO_VIAJA");
    await writeFile(
      join(repo, "otra.test.cjs"),
      'require("node:test")("tipo",()=>require("node:assert/strict").equal(typeof require("./saludo.js"),"string"));',
    );
    git(repo, "add", ".gitignore", "otra.test.cjs");
  },
};
test("Una dependencia ignorada cambia, desaparece y se recupera sin contaminar el otro criterio", async (t) => {
  const { repo, archivo, post, call, ejecutar, guardar, cerrar } = await taller(
    t,
    opciones,
  );
  const { req, recibo } = await ejecutar();
  await guardar();
  assert.deepEqual(
    recibo.criterios.map((k) => k.estado),
    ["pasó", "pasó"],
  );
  const huella = recibo.criterios[0].entradas[ruta];
  assert.match(huella, /^[a-f0-9]{64}$/);
  const bytes = await readFile(archivo, "utf8");
  assert.ok(!bytes.includes("UN_VALOR_QUE_NO_VIAJA"));
  const file = join(repo, ruta);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const pruebaReal = () =>
    spawnSync(prueba[0], prueba.slice(1), { env, cwd: repo, encoding: "utf8" });
  async function revisar(estado, resultado) {
    const v = JSON.parse(await call("revisar_entrega", req));
    assert.equal(v.destinos.carpeta.estado, "coincide");
    const [k1, k2] = v.criterios;
    assert.equal(k1.estado, "pasó");
    assert.equal(v.destinos.carpeta.entradas.K1[0].estado, estado);
    assert.equal(v.destinos.carpeta.entradas.K2, undefined);
    assert.equal(k2.estado, "pasó");
    assert.deepEqual(
      v.destinos.carpeta.cobertura.map((k) => k.estado),
      [estado === "coincide" ? "coincide" : "revisar_entrada", "coincide"],
    );
    assert.equal(
      v.destinos.carpeta.balance,
      estado === "coincide" ? "coincide" : "revisar",
    );
    const anterior = await post("contrastar", req);
    assert.equal(anterior.vigente, estado === "coincide");
    assert.equal(anterior.copia_coincide, true);
    assert.ok(!JSON.stringify(v).includes("UN_VALOR_QUE_NO_VIAJA"));
    if (resultado !== undefined) {
      const r = pruebaReal();
      assert.match(r.stdout, /# tests 1\b/);
      assert.equal(r.status, resultado);
      t.diagnostic(
        estado + " · prueba separada " + r.status + " · original " + k1.estado,
      );
    }
  }
  await revisar("coincide", 0);
  await writeFile(file, "adiós");
  await revisar("difiere", 1);
  await unlink(file);
  await revisar("ausente");
  await symlink("../saludo.js", file);
  await revisar("inaccesible");
  await unlink(file);
  await link(join(repo, "saludo.js"), file);
  await revisar("inaccesible");
  await unlink(file);
  await writeFile(file, "hola|UN_VALOR_QUE_NO_VIAJA");
  await revisar("coincide", 0);
  git(repo, "add", "saludo.js");
  git(repo, "commit", "-qm", "Producto sin dist");
  const comparado = await post("revisar", req);
  assert.equal(comparado.destinos.commit.estado, "coincide");
  assert.equal(comparado.destinos.commit.entradas.K1[0].estado, "ausente");
  assert.equal(await readFile(archivo, "utf8"), bytes);
  await cerrar();
  const copia = await abrir(t, archivo, "/"),
    m = await cliente(copia.url);
  await copia.pagina.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(m, "guardar");
  const r = JSON.parse(
    await m("revisar_entrega", { ...req, sesion: ctx.sesion }),
  );
  assert.equal(r.sello, recibo.sello);
  const alterado = JSON.parse(bytes);
  delete alterado.ejecuciones[0].criterios[0].entradas;
  const aviso = await fetch(copia.url + "/api/documentos/guardar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre: "taller.filum",
      rama: "main",
      documento: alterado,
      base: bytes,
    }),
  });
  assert.equal(aviso.status, 400);
  assert.match(await aviso.text(), /recibo/);
  assert.equal(await readFile(archivo, "utf8"), bytes);
  assert.equal(r.destinos.carpeta.entradas.K1[0].estado, "coincide");
  assert.ok(!JSON.stringify(r).includes("UN_VALOR_QUE_NO_VIAJA"));
});
test("Una prueba que cambia su propia entrada no obtiene crédito por el resultado", async (t) => {
  const { ejecutar, post } = await taller(t, {
    ...opciones,
    pruebaJS: pruebaJS + 'fs.writeFileSync("dist/objetivo.txt","otro")',
  });
  const { recibo, req } = await ejecutar();
  assert.deepEqual(
    recibo.criterios.map((k) => k.estado),
    ["pendiente", "pasó"],
  );
  assert.match(recibo.criterios[0].detalle, /entrada/i);
  assert.notEqual(
    (await post("revisar", req)).destinos.carpeta.entradas.K1[0].estado,
    "coincide",
  );
});
test("Si falta la entrada al empezar queda pendiente y el procedimiento no se ejecuta", async (t) => {
  const { repo, ejecutar } = await taller(t, opciones);
  await rename(join(repo, ruta), join(repo, "dist/ausente"));
  const { recibo } = await ejecutar();
  assert.equal(recibo.criterios[0].estado, "pendiente");
  assert.ok(!Object.hasOwn(recibo.artefactos, "K1.log"));
  assert.equal(recibo.criterios[1].estado, "pasó");
});
test("MCP no admite rutas sensibles ni referencias a criterios inexistentes", async (t) => {
  const { call } = await taller(t);
  const ctx = await seleccionado(call, "guardar");
  for (const entradas of [
    { K3: [ruta] },
    { K1: [ruta, ruta] },
    ...[
      "../../fuera",
      "/etc/passwd",
      "dist/../.git/config",
      "dist/.env",
      "dist/.secreto/archivo.txt",
      "dist/credenciales.json",
      "dist/id_rsa",
      "dist/token.txt",
      "dist/key.pem",
      "saludo.js",
      "dist/objeto\u0000.txt",
    ].map((p) => ({ K1: [p] })),
  ]) {
    await assert.rejects(
      call("proponer_contrato", {
        ...identidad(ctx),
        operacion: crypto.randomUUID(),
        contenido: { ...contenido, cambio: "Nueva comprobación", entradas },
      }),
      /entrada|generado|criterio/i,
    );
  }
});
test("El dibujo conserva lo declarado por la persona y lo muestra antes de aprobar", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "paso.filum");
  await writeFile(
    archivo,
    JSON.stringify({
      formato: 7,
      id: "practica",
      pasos: [paso],
      conexiones: [],
    }),
  );
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(7500);
  const call = await cliente(url);
  await p.locator("[data-paso=guardar]").click();
  await p.getByRole("button", { name: "Proponer cambio" }).click();
  await p.getByLabel("Qué cambia").fill("Actualizar el saludo");
  await p.getByText("Detalles del acuerdo", { exact: true }).click();
  await p.getByLabel("Cómo lo comprobaremos").fill("El archivo dice hola.");
  await p
    .getByText("Archivos que necesitan las pruebas", { exact: true })
    .click();
  await p.getByLabel("Archivos generados de K1").fill(ruta);
  await p.getByText("Alcance y preguntas", { exact: true }).click();
  await p.getByLabel("Fase", { exact: true }).fill("Saludo");
  await p.getByLabel("Etapa", { exact: true }).fill("Palabras");
  await p.getByRole("button", { name: "Crear borrador" }).click();
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  // La ficha de borrador puede seguir visible durante la petición HTTP.
  // Comprobar la revisión que realmente se está a punto de aprobar.
  const revision = p.getByRole("region", { name: "Revisar r1" });
  await revision.getByRole("button", { name: "Aprobar r1" }).waitFor();
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({ path: join(process.env.FILUM_CAPTURAS, "revisar-entradas.png") });
  await revision
    .getByText("Depende de", { exact: false })
    .filter({ has: p.locator("code", { hasText: ruta }) })
    .first()
    .waitFor();
  await revision.getByRole("button", { name: "Aprobar r1" }).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  await guardarDocumento(p);
  const d = JSON.parse(await readFile(archivo));
  assert.equal(d.formato, 8);
  const r = d.contratos[0].revisiones[0];
  assert.deepEqual(r.contenido.entradas, { K1: [ruta] });
  const ctx = await seleccionado(call, "guardar");
  assert.equal(ctx.contratos[0].revisiones[0].sello, r.sello);
  assert.deepEqual(ctx.contratos[0].revisiones[0].contenido.entradas, {
    K1: [ruta],
  });
});
