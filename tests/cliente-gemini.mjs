// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { json, poner, escenario, evento } from "./controles-proyecto.mjs";
import { boton, instalar, stdio } from "./canal-proyecto.mjs";
import { git } from "./ayudas.mjs";
test("C-117 · el mismo perfil de Gemini instala y retira servidor y eventos sin cambiar confianza", async (t) => {
  const lab = await escenario(t, "gemini"),
    perfil = join(lab.carpeta, "settings.json");
  const antes = {
    mcpServers: { otro: { command: "mio" } },
    security: { auth: { selectedType: "gemini-api-key" } },
    hooks: { BeforeTool: [{ matcher: "code", hooks: [] }] },
  };
  await poner(perfil, antes);
  const { pagina: p } = await lab.abrirEn();
  await instalar(p, "Gemini CLI");
  const datos = await json(perfil),
    filum = datos.mcpServers.filum_proyecto;
  assert.deepEqual(datos.security, antes.security);
  assert.deepEqual(filum.args, ["--mcp", "gemini"]);
  assert.equal(filum.trust, undefined);
  assert.equal(datos.hooks.BeforeTool.length, 2);
  assert.deepEqual(datos.hooks.BeforeTool[0], antes.hooks.BeforeTool[0]);
  assert.ok(datos.hooks.BeforeAgent[0].hooks[0].timeout >= 1000);
  await poner(perfil, { ...datos, tema: "azul" });
  await p.locator("#estadoMcp").click();
  await boton(p, "Desconectar proyecto").click();
  await boton(p, "Conectar mi agente").waitFor();
  assert.deepEqual(await json(perfil), { ...antes, tema: "azul" });
  assert.equal(git(lab.repo, "status", "--short"), "");
});
test(
  "C-117 · el cierre protege el turno de Gemini y al volver recupera sólo esa pizarra",
  { timeout: 44000 },
  async (t) => {
    const lab = await escenario(t, "gemini"),
      { repo, env, otro } = lab;
    const s = await lab.abrirEn();
    await instalar(s.pagina, "Gemini CLI", "indefinida");
    const { hooks } = await json(join(lab.carpeta, "settings.json"));
    const mando = (h, cwd, extra = {}) =>
      evento(hooks[h].at(-1).hooks[0].command, cwd, env, {
        session_id: "sesion-real",
        cwd,
        hook_event_name: h,
        ...extra,
      });
    const mensaje = (cwd = repo) =>
      mando("BeforeAgent", cwd, { prompt: "¿Qué señalé?" });
    const herramienta = (tool_name, cwd = repo, mcp_context) =>
      mando("BeforeTool", cwd, {
        tool_name,
        tool_input: { alcance: "orientacion" },
        mcp_context,
      });
    const operacion = () =>
      herramienta("mcp_filum_proyecto_contexto", repo, {
        server_name: "filum_proyecto",
        tool_name: "contexto",
      });
    const call = await stdio(t, repo, env, "gemini");
    const leer = () =>
      call(
        "contexto",
        {
          alcance: "orientacion",
          ...operacion().hookSpecificOutput.tool_input,
        },
        null,
      );
    assert.match(
      mensaje().hookSpecificOutput.additionalContext,
      /filum_proyecto/,
    );
    assert.equal((await leer()).seleccion, "guardar");
    assert.equal(herramienta("write_file").decision, "deny");
    assert.equal(
      herramienta("mcp_filum_proyecto_contexto", repo, {
        server_name: "otro",
        tool_name: "contexto",
      }).decision,
      "deny",
    );
    assert.deepEqual(mensaje(otro), {});
    assert.deepEqual(herramienta("write_file", otro), {});
    await s.cerrar();
    assert.equal(herramienta("write_file").decision, "deny");
    assert.deepEqual(mensaje(), {});
    assert.deepEqual(herramienta("write_file"), {});
    const clon = await lab.abrirEn(otro);
    assert.deepEqual(mensaje(otro), {});
    await lab.abrirEn();
    assert.match(
      mensaje().hookSpecificOutput.additionalContext,
      /filum_proyecto/,
    );
    assert.equal((await leer()).archivo, "pagos.filum");
    const datos = await (
      await clon.pagina.request.get(clon.url + "/api/conexion/clientes")
    ).json();
    assert.equal(datos.clientes.length, 0);
  },
);
