// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, readdir, mkdir, symlink } from "node:fs/promises";
import { join, dirname, sep } from "node:path";
import { abrir, proyecto, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso } from "./contratos-ayudas.mjs";

async function abrirChat(t, viewport) {
  const repo = await proyecto(t);
  const f = join(repo, "Reserva.filum"),
    config = join(dirname(repo), "Configuración con espacios");
  await mkdir(config);
  await writeFile(
    f,
    JSON.stringify({ id: "cine", formato: 7, pasos: [paso], conexiones: [] }),
  );
  const sesion = await abrir(
    t,
    f,
    "/",
    { viewport, reducedMotion: "reduce" },
    { XDG_CONFIG_HOME: config },
  );
  const p = sesion.pagina;
  p.setDefaultTimeout(7000);
  await p.getByText(/Pizarra MCP/).waitFor();
  return { ...sesion, p, repo, config };
}
test("C-106 · sólo la vista activa prepara el espacio de Codex fuera del proyecto", async (t) => {
  const { p, url, repo, config } = await abrirChat(t, {
    width: 1240,
    height: 900,
  });
  const antes = git(repo, "status", "--porcelain");
  const pedir = (sesion) =>
    p.request.post(url + "/api/conexion/escritorio", {
      headers: sesion ? { "X-Filum-Sesion": sesion } : {},
      data: {},
    });
  assert.equal((await pedir()).status(), 409);
  assert.equal((await pedir("otra")).status(), 409);
  const chat = await cliente(url);
  const ctx = JSON.parse(await chat("contexto", { alcance: "orientacion" }));
  const preparar = async () => {
    const r = await pedir(ctx.sesion);
    assert.ok(r.ok(), await r.text());
    return (await r.json()).carpeta;
  };
  const [ruta, otra] = await Promise.all([preparar(), preparar()]);
  assert.equal(ruta, otra);
  assert.ok(ruta.startsWith(config + sep));
  assert.deepEqual((await readdir(ruta)).sort(), [".codex", "AGENTS.md"]);
  assert.deepEqual((await readdir(join(ruta, ".codex"))).sort(), [
    "config.toml",
    "hooks.json",
  ]);
  for (const nombre of ["AGENTS.md", "hooks.json", "config.toml"]) {
    const archivo = join(ruta, nombre === "AGENTS.md" ? "" : ".codex", nombre);
    const texto = await readFile(archivo, "utf8");
    const original = await readFile(
      join("src/codex/plantillas", nombre),
      "utf8",
    );
    assert.equal(texto, original.replace("http://127.0.0.1:4371", url));
    if (nombre === "AGENTS.md") {
      const [es, en] = texto.split("## English");
      for (const guia of [es, en]) {
        assert.ok(guia);
        for (const regla of ["contexto", "Computer Use", "mostrar_flujo", "proponer_contrato", "retomar", "guia_chat", "entregar_parche"])
          assert.ok(guia.includes(regla), regla);
      }
      assert.match(en, /human approval/);
    }
    for (const dato of [
      repo,
      "vinculo=",
      ctx.sesion,
      "trusted_hash",
      "auto_approve",
      "bearer_token",
    ])
      assert.ok(!texto.includes(dato));
  }
  const propio = join(ruta, ".codex", "config.toml");
  await writeFile(propio, "mi edición");
  const reemplazo = await preparar();
  assert.notEqual(ruta, reemplazo);
  assert.equal(await readFile(propio, "utf8"), "mi edición");
  if (process.platform !== "win32") {
    const anexo = join(reemplazo, ".codex", "ajeno");
    await symlink(repo, anexo);
    assert.notEqual(await preparar(), reemplazo);
  }
  assert.equal(git(repo, "status", "--porcelain"), antes);
});
for (const width of [1240, 390])
  test(
    "C-106 · conectar por teclado, ver actividad y retirar el chat a " +
      width +
      " px",
    async (t) => {
      const { p, url } = await abrirChat(t, {
        width,
        height: width === 390 ? 805 : 900,
      });
      if (width > 400)
        await p
          .context()
          .grantPermissions(["clipboard-read", "clipboard-write"], {
            origin: url,
          });
      const foto = async (nombre) => {
        if (process.env.FILUM_CAPTURAS)
          await p.screenshot({
            path: join(
              process.env.FILUM_CAPTURAS,
              nombre + "-" + width + ".png",
            ),
          });
      };
      const dialogo = p.locator("#conexionLocal");
      const sinDesborde = async () =>
        assert.ok(
          await dialogo.evaluate((n) => n.scrollWidth <= n.clientWidth),
        );
      await p.locator("#estadoMcp").click();
      const b = p.getByRole("button", { name: "Preparar Codex Desktop" });
      await dialogo.getByRole("button", { name: "Conectar mi agente" }).waitFor();
      assert.ok(await b.isHidden());
      await foto("inicio-proyecto");
      await dialogo.getByText(/Nuevo chat.*carpeta aparte/).press("Enter");
      await b.waitFor();
      await foto("elegir");
      await sinDesborde();
      await b.press("Enter");
      const ruta = dialogo.getByLabel("Carpeta de chat");
      await ruta.waitFor();
      assert.match(await ruta.inputValue(), /Filum/);
      await foto("ruta");
      await sinDesborde();
      await dialogo.getByRole("button", { name: "Copiar ruta" }).click();
      if (width > 400)
        assert.equal(
          await p.evaluate(() => navigator.clipboard.readText()),
          await ruta.inputValue(),
        );
      const call = await cliente(url, null, {
        autorizar: false,
        enlace: "?canal=codex",
      });
      const control = (evento, herramienta) =>
        call("turno_filum", { turno: "prueba", evento, herramienta });
      const bloqueado = JSON.parse(await control("mensaje"));
      const cap = JSON.parse(await call("capacidades"));
      assert.ok(bloqueado.reason.includes(cap.codigo));
      const tarjeta = p
        .locator("#clientesMcp article")
        .filter({ hasText: cap.codigo });
      await tarjeta.getByRole("button", { name: "Conectar" }).waitFor();
      await foto("conectar");
      await sinDesborde();
      await tarjeta.getByRole("button", { name: "Conectar" }).click();
      await tarjeta.getByText("Retirar acceso").waitFor();
      await control("mensaje");
      await control("herramienta", "mcp__filum__contexto");
      await call("contexto", { alcance: "orientacion" });
      await control("herramienta", "mcp__pantalla__abrir");
      await tarjeta.getByText("1 mensaje", { exact: true }).waitFor();
      await tarjeta.getByText("2 controles", { exact: true }).waitFor();
      await tarjeta.getByText("1 bloqueo", { exact: true }).waitFor();
      await tarjeta.getByText("El chat consultó la pizarra").waitFor();
      assert.ok(await p.locator("#actividadMcp").isHidden());
      await foto("activo");
      await sinDesborde();
      await tarjeta.getByRole("button", { name: "Retirar acceso" }).click();
      await tarjeta.waitFor({ state: "detached" });
      await assert.rejects(call("contexto"), /Falta permiso/);
      await p.keyboard.press("Escape");
      await dialogo.waitFor({ state: "hidden" });
    },
  );
