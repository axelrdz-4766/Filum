// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, access } from "node:fs/promises";
import { join } from "node:path";
import { taller, saludo } from "./entrega-ayudas.mjs";

const contenido = {
  impacto: [
    { ruta: "saludo.js", uso: "modificar", razon: "Cambiar el idioma" },
    { ruta: "prueba.cjs", uso: "comprobar", razon: "Conservar el test" },
  ],
};
for (const ruta of ["prueba.cjs", "fuera.js", "nuevo.js"]) {
  test("Un encargo acotado no permite cambiar " + ruta, async (t) => {
    const { repo, call, q } = await taller(t, {
      contenido,
      configurar: async (d) => {
        await writeFile(join(d, "fuera.js"), "anterior");
      },
    });
    const s = JSON.parse(
      await call("iniciar_ejecucion", { ...q, acotado: true }),
    );
    assert.deepEqual(s.encargo.permisos.escritura, ["saludo.js"]);
    await access(join(s.captura_de_lectura, "prueba.cjs"));
    await assert.rejects(access(join(s.captura_de_lectura, "fuera.js")));
    const antes = await readFile(join(repo, "prueba.cjs"), "utf8");
    const i = JSON.parse(
      await call("entregar_parche", {
        ...q,
        intento: s.intento.id,
        cambios: [saludo, { ruta, antes: null, despues: "nuevo" }],
      }),
    );
    assert.equal(i.estado, "fallo");
    assert.match(i.detalle, /alcance aprobado/);
    assert.equal(await readFile(join(repo, "prueba.cjs"), "utf8"), antes);
    assert.equal(await readFile(join(repo, "fuera.js"), "utf8"), "anterior");
    assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /anterior/);
    await assert.rejects(access(join(repo, "nuevo.js")));
  });
}
test("Una ruta de escritura permitida mantiene la prueba y el sello", async (t) => {
  const { repo, call, q } = await taller(t, { contenido });
  const { intento, encargo } = JSON.parse(
    await call("iniciar_ejecucion", { ...q, acotado: true }),
  );
  assert.equal(encargo.aprobacion.sello_verificado, intento.sello);
  const i = JSON.parse(
    await call("entregar_parche", {
      ...q,
      intento: intento.id,
      cambios: [saludo],
    }),
  );
  assert.equal(i.estado, "comprobado");
  assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /hola/);
});
test("MCP solo recibe el fragmento autorizado de la captura de ese intento", async (t) => {
  const { p, call, q, post, repo } = await taller(t, {
    contenido,
    configurar: async (d) =>
      await writeFile(join(d, "lector.js"), "const a=1;\nconst b=2;\n"),
  });
  await assert.rejects(
    post("alcance", { solicitud: q, lectura: [".env"], escritura: [] }),
  );
  await p.getByText("Acceso a los archivos", { exact: true }).click();
  await p.getByLabel("Lectura adicional").fill("lector.js");
  await p.getByRole("button", { name: "Confirmar acceso local" }).click();
  await p.getByText(/Próximo intento · lectura de/).waitFor();
  const { encargo, intento } = JSON.parse(
    await call("iniciar_ejecucion", { ...q, acotado: false }),
  );
  assert.deepEqual(encargo.permisos.escritura, ["saludo.js"]);
  const lectura = {
    ruta: "lector.js",
    sha256: encargo.fuentes["lector.js"],
    desde: 2,
    hasta: 2,
  };
  const leer = (extra = {}, solicitud = q) =>
    call("leer_fuente_intento", {
      solicitud,
      intento: intento.id,
      lectura: { ...lectura, ...extra },
    });
  await writeFile(join(repo, "lector.js"), "edición posterior");
  assert.equal(JSON.parse(await leer()).texto, "const b=2;\n");
  for (const extra of [
    { ruta: "../lector.js" },
    { ruta: ".env" },
    { sha256: "a".repeat(64) },
    { hasta: 256 },
    { permiso: "yolo" },
  ])
    await assert.rejects(leer(extra));
  await assert.rejects(leer({}, { ...q, sesion: "distinta" }));
  await call("entregar_parche", {
    ...q,
    intento: intento.id,
    cambios: [],
    pregunta: "¿Qué formato usamos?",
  });
  await assert.rejects(leer());
});
