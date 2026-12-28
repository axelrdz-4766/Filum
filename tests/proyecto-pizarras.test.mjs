// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, readFile, symlink, rm, rmdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto, git } from "./ayudas.mjs";
import { paso } from "./contratos-ayudas.mjs";

const plano = JSON.stringify({
  formato: 1,
  id: "mismo-id",
  pasos: [paso],
  conexiones: [],
});
const anidado = "equipo de Mau/pagos.filum";
const catalogo = async (f) => (await fetch(f.url + "/api/documentos")).json();
const boton = (p, name) => p.getByRole("button", { name, exact: true });
async function inicio(t, r) {
  const f = await abrir(t, r, "/");
  f.pagina.setDefaultTimeout(6500);
  return f;
}
test("C-110 · raíz, registro opcional y reapertura en otra copia", async (t) => {
  const r = await proyecto(t),
    sub = join(r, "equipo de Mau");
  await mkdir(sub);
  await mkdir(join(r, ".filum"));
  const metodo = '{"contratos": {}}';
  await writeFile(join(r, ".filum/indice.json"), metodo);
  await writeFile(join(r, ".gitignore"), "borrador.filum\n");
  await writeFile(join(r, anidado), plano);
  const f = await inicio(t, sub),
    p = f.pagina;
  const raizF = await realpath(r);
  assert.equal(await realpath((await catalogo(f)).repo), raizF);
  assert.equal(await f.pagina.locator("#repo").textContent(), raizF);
  assert.deepEqual((await catalogo(f)).archivos, []);
  await boton(p, "Crear documento").waitFor();
  await p.getByText("Añadir pizarra de otra carpeta").click();
  await p.getByLabel("Ruta dentro del proyecto").fill(anidado);
  await boton(p, "Añadir al proyecto").click();
  await boton(p, anidado).waitFor();
  const registro = await readFile(join(r, ".filum/proyecto.json"), "utf8");
  assert.deepEqual(JSON.parse(registro), { formato: 1, pizarras: [anidado] });
  await p.reload();
  await p.getByText("Pizarra MCP · " + anidado, { exact: true }).waitFor();
  await f.cerrar();
  assert.equal(await readFile(join(r, anidado), "utf8"), plano);
  await writeFile(join(r, "borrador.filum"), plano);
  await writeFile(join(r, "iniciar.filum"), plano);
  const s = await inicio(t, r);
  const c = await catalogo(s);
  assert.deepEqual(c.archivos, ["borrador.filum", anidado, "iniciar.filum"]);
  assert.deepEqual(c.ignorados, ["borrador.filum"]);
  await s.pagina.getByText(/Git ignora.*borrador/).waitFor();
  if (process.env.FILUM_CAPTURAS)
    await s.pagina.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "heredado.png"),
    });
  await boton(s.pagina, anidado).click();
  await s.pagina
    .getByText("Pizarra MCP · " + anidado, { exact: true })
    .waitFor();
  await s.cerrar();
  assert.equal(await readFile(join(r, ".filum/indice.json"), "utf8"), metodo);
  git(r, "add", ".");
  git(r, "commit", "-qm", "Registro de dibujos");
  const b = r + " copia";
  git(r, "clone", "-q", r, b);
  const g = await inicio(t, join(b, anidado));
  const raizG = await realpath(b);
  assert.equal(await realpath((await catalogo(g)).repo), raizG);
  assert.equal(await g.pagina.locator("#repo").textContent(), raizG);
  await g.pagina
    .getByText("Pizarra MCP · " + anidado, { exact: true })
    .waitFor();
  assert.equal(await readFile(join(b, anidado), "utf8"), plano);
  assert.equal(git(b, "status", "--porcelain"), "");
  const a = await (
    await fetch(g.url + "/api/documentos/abrir", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: anidado, rama: "main" }),
    })
  ).json();
  a.documento.pasos[0].regla = "Nueva regla local";
  const cambio = await g.pagina.request.post(
    g.url + "/api/documentos/guardar",
    { data: { nombre: anidado, rama: "main", ...a } },
  );
  assert.ok(cambio.ok());
  assert.equal(
    JSON.parse(await readFile(join(b, anidado))).pasos[0].regla,
    "Nueva regla local",
  );
  assert.equal(await readFile(join(r, anidado), "utf8"), plano);
  assert.equal(await readFile(join(b, "iniciar.filum"), "utf8"), plano);
  assert.equal(
    await readFile(join(b, ".filum/proyecto.json"), "utf8"),
    registro,
  );
});

test("C-110 · el catálogo nunca atraviesa enlaces, dependencias ni otra copia", async (t) => {
  const r = await proyecto(t);
  await mkdir(join(r, ".filum"));
  const fuera = r + " ajeno";
  await mkdir(fuera);
  await writeFile(join(fuera, "otro.filum"), plano);
  const windows = process.platform === "win32";
  await symlink(fuera, join(r, "enlace"), windows ? "junction" : "dir");
  await mkdir(join(r, "node_modules"));
  await writeFile(join(r, "node_modules/a.filum"), plano);
  await mkdir(join(r, "fuente"));
  await writeFile(join(r, "fuente/suelta.filum"), plano);
  git(r, "clone", "-q", r, "copia");
  await writeFile(join(r, "copia/pagos.filum"), plano);
  const mal = [
    "../Proyecto de prueba ajeno/otro.filum",
    "enlace/otro.filum",
    "copia/pagos.filum",
    "node_modules/a.filum",
    "c:\\x.filum",
    "/tmp/otro.filum",
    "fuente/./suelta.filum",
    "fuente//suelta.filum",
  ];
  const indice = join(r, ".filum/proyecto.json");
  const datos = JSON.stringify({ formato: 1, pizarras: mal });
  await writeFile(indice, datos);
  await writeFile(join(r, "real.filum"), plano);
  const f = await inicio(t, r);
  assert.deepEqual((await catalogo(f)).archivos, ["real.filum"]);
  assert.ok((await catalogo(f)).avisos.length);
  for (const nombre of [...mal, "fuente/suelta.filum"]) {
    const q = await f.pagina.request.post(f.url + "/api/documentos/abrir", {
      data: { nombre, rama: "main" },
    });
    assert.ok(!q.ok(), nombre);
  }
  await writeFile(indice, "{}");
  const v = await f.pagina.request.post(f.url + "/api/documentos/registrar", {
    data: { nombre: "fuente/suelta.filum", rama: "main" },
  });
  assert.equal(v.status(), 400);
  assert.equal(await readFile(indice, "utf8"), "{}");
  await rm(indice);
  // En Windows sin privilegios se enlaza la carpeta con una unión NTFS.
  // El registro externo sí es válido. Leerlo añadiría una pizarra extra.
  const externo = join(fuera, "proyecto.json");
  const contenido = JSON.stringify({ formato: 1, pizarras: ["fuente/suelta.filum"] });
  await writeFile(externo, contenido);
  if (windows) {
    await rmdir(join(r, ".filum"));
    await symlink(fuera, join(r, ".filum"), "junction");
  } else {
    await symlink(externo, indice);
  }
  const aislado = await catalogo(f);
  assert.ok(aislado.avisos.length);
  assert.deepEqual(aislado.archivos, ["real.filum"]);
  assert.equal(await readFile(externo, "utf8"), contenido);
  assert.equal(await readFile(join(fuera, "otro.filum"), "utf8"), plano);
  const libre = await inicio(t, join(fuera, "otro.filum"));
  assert.equal((await catalogo(libre)).con_repo, false);
  await libre.pagina
    .getByText("Pizarra MCP · otro.filum", { exact: true })
    .waitFor();
  assert.equal(
    await libre.pagina.getByText("Añadir pizarra de otra carpeta").isVisible(),
    false,
  );
});
