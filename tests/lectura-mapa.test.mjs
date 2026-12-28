// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { writeFile, readFile, symlink, unlink } from "node:fs/promises";
import { abrir, proyecto, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const inicio = JSON.stringify({
  formato: 7,
  id: "cine",
  pasos: [],
  conexiones: [],
});
async function preparar(t) {
  const repo = await proyecto(t),
    archivo = join(repo, "cine.filum"),
    ruta = join(repo, "sala.ts");
  const src =
    "export const reservar = (n: number) =>\r\n  n > 0 ? 'Reserva' : 'Sala llena';\r\n";
  await Promise.all([
    writeFile(archivo, inicio),
    writeFile(join(repo, "otra.filum"), inicio),
    writeFile(ruta, src),
    writeFile(join(repo, ".env"), "DATO_INTERNO=valor-prueba"),
    writeFile(join(repo, "secreto.local.md"), "privado"),
  ]);
  const s = await abrir(t, archivo, "/");
  await s.pagina.getByText(/Pizarra MCP/).waitFor();
  const f = await cliente(s.url, null, { autorizar: false });
  const cap = JSON.parse(await f("capacidades"));
  assert.ok(
    (
      await s.pagina.request.post(s.url + "/api/conexion/clientes", {
        data: { id: cap.id, permiso: "trabajar" },
      })
    ).ok(),
  );
  return { ...s, repo, ruta, archivo, src, f };
}
function pedido(lote) {
  const ruta = "sala.ts";
  return {
    lectura_id: lote.lectura.id,
    fuente: { ruta, sha256: lote.lectura.fuentes[ruta], desde: 2, hasta: 2 },
  };
}
test("C-105 · las fuentes de un lote se leen por el canal sin terminal y caducan al entregar", async (t) => {
  const { repo, url, archivo, src } = await preparar(t);
  const call = await cliente(url, null, { enlace: "?canal=codex" });
  await assert.rejects(call("contexto"), /controles/);
  const turno = "mapear";
  const h = (nombre, params = {}) =>
    call("turno_filum", {
      turno,
      evento: "herramienta",
      herramienta: "mcp__filum__" + nombre,
    })
      .then((v) => {
        assert.deepEqual(JSON.parse(v), {});
        return call(nombre, params);
      })
      .then(JSON.parse);
  const saludo = await call("turno_filum", { turno, evento: "mensaje" });
  assert.ok(!saludo.includes("Sala llena"));
  await h("contexto", { alcance: "orientacion" });
  const lote = await h("mapear_repo");
  assert.equal(lote.fase, "fuentes");
  assert.deepEqual(Object.keys(lote.lectura.fuentes), ["sala.ts"]);
  assert.ok(
    !JSON.stringify(lote).includes("Sala llena") &&
      !JSON.stringify(lote).includes(repo),
  );
  const q = pedido(lote);
  assert.equal(q.fuente.sha256, createHash("sha256").update(src).digest("hex"));
  const trozo = await h("leer_fuente_mapa", q);
  assert.equal(trozo.texto, "  n > 0 ? 'Reserva' : 'Sala llena';\r\n");
  assert.equal(trozo.desde, 2);
  assert.equal(trozo.hasta, 2);
  const ficha = {
    id: "reservar",
    nombre: "Reservar",
    entrada: "Pedir asientos",
    resultado: "Reserva o Sala llena",
    decisiones: [],
    subacciones: [],
    certeza: "observado",
    fuentes: [
      { ruta: trozo.ruta, linea: 2, simbolo: "reservar", rol: "responsable" },
    ],
  };
  const { documento_id, version, lote_id } = lote;
  await h("entregar_mapa", {
    documento_id,
    version,
    lote_id,
    contenido: {
      acciones: { reservar: ficha },
      raices: ["reservar"],
      cobertura: { "sala.ts": "Atiende la reserva" },
    },
  });
  await assert.rejects(h("leer_fuente_mapa", q), /lote/i);
  const siguiente = await h("mapear_repo");
  assert.ok(siguiente.lectura.fuentes["sala.ts"]);
  assert.equal(
    (await h("leer_fuente_mapa", pedido(siguiente))).texto,
    trozo.texto,
  );
  assert.equal(await readFile(archivo, "utf8"), inicio);
});
test("C-105 · un fragmento exige el mismo cliente, proyecto, archivo, rama, lote y autorización", async (t) => {
  const { repo, ruta, src, pagina: p, url, f } = await preparar(t);
  const lote = JSON.parse(await f("mapear_repo"));
  const q = pedido(lote);
  const leer = (datos = {}) =>
    f("leer_fuente_mapa", { ...q, fuente: { ...q.fuente, ...datos } });
  const otro = await cliente(url);
  await otro("mapear_repo");
  await assert.rejects(otro("leer_fuente_mapa", q), /lote/i);
  for (const ruta of [
    ".env",
    "secreto.local.md",
    "otra.filum",
    "../sala.ts",
    "/sala.ts",
    ".git/config",
    "sala.ts/../sala.ts",
  ]) {
    await assert.rejects(leer({ ruta }), /alcance|fuente|ruta/i);
  }
  for (const prueba of [
    { desde: 0 },
    { hasta: 202 },
    { hasta: 1 },
    { sha256: "f".repeat(64) },
  ])
    await assert.rejects(leer(prueba));
  git(repo, "switch", "-qc", "aparte");
  await assert.rejects(leer(), /en main.*en aparte/i);
  git(repo, "switch", "-q", "main");
  await writeFile(ruta, "export const nueva = true;\n");
  await assert.rejects(leer(), /cambi|captura/i);
  await writeFile(ruta, src);
  if (process.platform !== "win32") {
    await unlink(ruta);
    await writeFile(join(repo, "igual.txt"), src);
    await symlink(join(repo, "igual.txt"), ruta);
    await assert.rejects(leer());
    await unlink(ruta);
    await writeFile(ruta, src);
  }
  const nuevo = JSON.parse(await f("mapear_repo"));
  await assert.rejects(leer(), /lote/i);
  const { id } = JSON.parse(await f("capacidades"));
  const dar = async (permiso) =>
    assert.ok(
      (
        await p.request.post(url + "/api/conexion/clientes", {
          data: { id, permiso },
        })
      ).ok(),
    );
  await dar("dibujar");
  await assert.rejects(f("leer_fuente_mapa", pedido(nuevo)), /Falta permiso/);
  assert.equal(JSON.parse(await f("mapear_repo")).lectura, undefined);
  await dar("trabajar");
  await assert.rejects(f("leer_fuente_mapa", pedido(nuevo)), /lote/i);
  const ultimo = JSON.parse(await f("mapear_repo"));
  await p.locator("#menuArchivos").click();
  await p.getByRole("button", { name: "otra.filum" }).click();
  await p.getByText("Pizarra MCP · otra.filum").waitFor();
  await assert.rejects(f("leer_fuente_mapa", pedido(ultimo)), /lote|permiso/i);
});

test("C-105 · un cliente convencional puede pedir páginas y reconstruir una línea larga sin perder acentos", async (t) => {
  const { f, ruta } = await preparar(t);
  const linea =
    "export const titulo = '" + "Función 🎟, mañana. ".repeat(575) + "';\n";
  await writeFile(ruta, "// Referencia\n" + linea);
  const lote = JSON.parse(await f("mapear_repo", { compacto: true }));
  assert.ok(lote.secciones.guia.paginas > 1);
  const q = pedido(lote);
  const parte = (numero, seccion = "guia") =>
    f("mapear_repo", { pagina: { lectura_id: q.lectura_id, seccion, numero } });
  assert.ok(JSON.parse(await parte(1)).texto.startsWith("---"));
  await assert.rejects(parte(0), /fuera de rango/);
  await assert.rejects(parte(1, "otra"), /índice/);
  const tramos = [];
  let pagina = 1;
  while (pagina !== null) {
    const trozo = JSON.parse(await f("leer_fuente_mapa", { ...q, pagina }));
    assert.equal(trozo.pagina.numero, pagina);
    assert.ok(trozo.pagina.total < 6);
    tramos.push(trozo.texto);
    pagina = trozo.pagina.siguiente;
  }
  assert.ok(tramos.length > 1);
  assert.equal(tramos.join(""), linea);
  const normal = JSON.parse(await f("mapear_repo"));
  assert.ok(normal.skill && normal.formato);
  await assert.rejects(parte(2), /lote/);
});
