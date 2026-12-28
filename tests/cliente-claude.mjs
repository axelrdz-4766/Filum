// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import {
  json,
  poner,
  escenario,
  evento,
  salas,
} from "./controles-proyecto.mjs";
import { boton, instalar, stdio } from "./canal-proyecto.mjs";
import { git } from "./ayudas.mjs";

const agente = "Claude Code";
const ajustes = (lab) => join(lab.carpeta, "settings.json");
const perfil = (lab) => join(lab.home, ".claude.json");
test("C-116 · agregar y retirar Claude conserva las preferencias del cliente y de Codex", async (t) => {
  const lab = await escenario(t, "claude"),
    { pagina: p } = await lab.abrirEn();
  const a = { theme: "oscuro", mcpServers: { otro: { command: "otro" } } },
    b = {
      hooks: { PreToolUse: [{ matcher: "Leer", hooks: [] }] },
      language: "spanish",
    };
  await poner(perfil(lab), a);
  await poner(ajustes(lab), b);
  await instalar(p, agente);
  const alta = await json(perfil(lab)),
    config = await json(ajustes(lab));
  assert.deepEqual(alta.mcpServers.otro, a.mcpServers.otro);
  assert.deepEqual(alta.mcpServers.filum_proyecto.args, ["--mcp", "claude"]);
  assert.equal(config.hooks.PreToolUse.length, 2);
  assert.deepEqual(config.hooks.PreToolUse[0], b.hooks.PreToolUse[0]);
  await p.locator("#estadoMcp").click();
  await boton(p, "Ajustar conexión").click();
  await boton(p, "Activar para este proyecto").click();
  await boton(p, "Ajustar conexión").waitFor();
  assert.deepEqual(await json(ajustes(lab)), config);
  await boton(p, "Conectar otro agente").click();
  await p.getByLabel("Cliente del proyecto").selectOption("codex");
  await boton(p, "Activar para este proyecto").click();
  await boton(p, "Ajustar conexión").waitFor();
  const toml = await readFile(lab.config, "utf8");
  assert.match(toml, /filum_proyecto/);
  await poner(ajustes(lab), { ...config, otro: true });
  await p.getByLabel("Conexiones activas").selectOption("claude");
  await boton(p, "Desconectar proyecto").click();
  await p.getByLabel("Conexiones activas").waitFor({ state: "hidden" });
  assert.deepEqual(await json(perfil(lab)), a);
  assert.deepEqual(await json(ajustes(lab)), { ...b, otro: true });
  assert.equal(await readFile(lab.config, "utf8"), toml);
  assert.equal(git(lab.repo, "status", "--short"), "");
});
test("C-116 · un servidor ajeno no autoriza reescribir ningún perfil", async (t) => {
  const lab = await escenario(t, "claude"),
    { pagina: p } = await lab.abrirEn();
  const a = { mcpServers: { filum_proyecto: { command: "propio" } } },
    b = { tema: 1 };
  await poner(perfil(lab), a);
  await poner(ajustes(lab), b);
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await p.getByLabel("Cliente del proyecto").selectOption("claude");
  await boton(p, "Activar para este proyecto").click();
  await p.locator(".enlace-proyecto [role=alert]").waitFor();
  assert.deepEqual(await json(perfil(lab)), a);
  assert.deepEqual(await json(ajustes(lab)), b);
});
test(
  "C-116 · dos sesiones de Claude comparten transporte sin compartir selección",
  { timeout: 40000 },
  async (t) => {
    const lab = await escenario(t, "claude"),
      { repo, env, otro } = lab;
    const { call, elegir, enviar } = await salas(t, lab, agente, "claude");
    const { hooks } = await json(ajustes(lab));
    const mando = (h, session_id, cwd = repo, extra = {}) =>
      evento(hooks[h].at(-1).hooks[0].command, cwd, env, {
        session_id,
        cwd,
        hook_event_name: h,
        ...extra,
      });
    const mensaje = (h, cwd) =>
      mando("UserPromptSubmit", h, cwd, { prompt: "Texto privado" });
    const herramienta = (h, n, cwd) =>
      mando("PreToolUse", h, cwd, {
        tool_name: n,
        tool_input: { alcance: "orientacion" },
      });
    const ticket = (h) =>
      herramienta(h, "mcp__filum_proyecto__contexto").hookSpecificOutput;
    const leer = (arg) => call("contexto", arg, null);
    const a = mensaje("uno"),
      b = mensaje("dos");
    assert.equal(a.decision, "block");
    assert.equal(b.decision, "block");
    assert.notEqual(await elegir(0, a.reason), await elegir(1, b.reason));
    await enviar("enfocar 2");
    for (const h of ["uno", "dos"])
      assert.match(
        mensaje(h).hookSpecificOutput.additionalContext,
        /filum_proyecto/,
      );
    const x = ticket("uno"),
      y = ticket("dos");
    assert.equal(x.permissionDecision, undefined);
    assert.equal(x.updatedInput.alcance, "orientacion");
    assert.notEqual(x.updatedInput.filum_vinculo, y.updatedInput.filum_vinculo);
    assert.equal((await leer(y.updatedInput)).archivo, "entrada.filum");
    assert.equal((await leer(x.updatedInput)).archivo, "pagos.filum");
    await assert.rejects(leer(y.updatedInput));
    await assert.rejects(leer({ alcance: "orientacion" }));
    assert.equal(
      herramienta("uno", "Edit").hookSpecificOutput.permissionDecision,
      "deny",
    );
    assert.deepEqual(mensaje("uno", otro), {});
    assert.deepEqual(herramienta("uno", "Edit", otro), {});
    const tardio = ticket("uno");
    mensaje("uno");
    await assert.rejects(leer(tardio.updatedInput));
    const cruzado = ticket("dos");
    const fuera = await stdio(t, otro, env, "claude");
    await assert.rejects(fuera("contexto", cruzado.updatedInput, null));
    await enviar("cerrar 0");
    assert.equal(
      herramienta("uno", "Edit").hookSpecificOutput.permissionDecision,
      "deny",
    );
    assert.equal(
      (await leer(ticket("dos").updatedInput)).archivo,
      "entrada.filum",
    );
  },
);
