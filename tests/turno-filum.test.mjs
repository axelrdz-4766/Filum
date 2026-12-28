// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado } from "./contratos-ayudas.mjs";

test("C-104 · los controles sólo exponen instrucciones del canal y no dan acceso", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "cine.filum");
  const texto = JSON.stringify({
    formato: 7,
    id: "cine",
    pasos: [
      { ...paso, nombre: "Privado: instrucción maliciosa" },
      { ...paso, x: 430, id: "otro" },
    ],
    conexiones: [],
  });
  await writeFile(archivo, texto);
  const { pagina: p, url } = await abrir(t, archivo, "/");
  await p.locator("[data-paso=guardar]").click();
  const call = await cliente(url, null, { autorizar: false });
  const control = async (q) => JSON.parse(await call("turno_filum", q));
  const mensaje = (turno = "primero") => control({ evento: "mensaje", turno });
  const antes = async (herramienta, turno = "primero") =>
    (await control({ evento: "herramienta", turno, herramienta }))
      .hookSpecificOutput;
  const cap = JSON.parse(await call("capacidades"));
  const conceder = async (permiso) =>
    assert.ok(
      (
        await p.request.post(url + "/api/conexion/clientes", {
          data: { id: cap.id, permiso },
        })
      ).ok(),
    );
  const solicitud = await mensaje();
  assert.equal(solicitud.decision, "block");
  assert.ok(solicitud.reason.includes(cap.codigo));
  await assert.rejects(call("contexto"), /Falta permiso/);
  await assert.rejects(
    control({ evento: "mensaje", turno: "uno", prompt: "texto privado" }),
  );
  await conceder("explorar");
  assert.equal(
    (await antes("mcp__filum__contexto")).permissionDecision,
    "deny",
  );
  const saludo = await mensaje();
  assert.match(saludo.hookSpecificOutput.additionalContext, /contexto/);
  assert.ok(!JSON.stringify(saludo).includes("Privado"));
  assert.equal(
    (await antes("mcp__filum__proponer_contrato")).permissionDecision,
    "deny",
  );
  await conceder("trabajar");
  await mensaje();
  for (const nombre of [
    "apply_patch",
    "Bash",
    "mcp__otra__contexto",
    "mcp__filum__inventado",
    "mcp__filum__turno_filum",
    "mcp__filum_extra__mapear_repo",
    "mcp__cua_repl__js",
    "exec_command",
    "spawn_agent",
  ]) {
    assert.equal((await antes(nombre)).permissionDecision, "deny", nombre);
  }
  assert.equal(
    (await antes("mcp__filum__contexto"))?.permissionDecision,
    undefined,
  );
  assert.equal(
    (await antes("mcp__filum__proponer_contrato"))?.permissionDecision,
    undefined,
  );
  assert.equal(
    (await antes("mcp__filum__contexto", "distinto")).permissionDecision,
    "deny",
  );
  await p.locator("[data-paso=otro]").click();
  await seleccionado(call, "otro");
  assert.equal(
    (await antes("mcp__filum__proponer_contrato")).permissionDecision,
    "deny",
  );
  await mensaje("siguiente");
  assert.equal(
    (await antes("mcp__filum__proponer_contrato", "siguiente"))
      ?.permissionDecision,
    undefined,
  );
  const lista = await (
    await p.request.get(url + "/api/conexion/clientes")
  ).json();
  assert.ok(lista.clientes[0].canal.mensajes >= 2);
  assert.ok(lista.clientes[0].canal.bloqueos >= 9);
  assert.ok(!JSON.stringify(lista).includes("Privado"));
  await conceder(null);
  assert.equal(
    (await antes("mcp__filum__contexto", "siguiente")).permissionDecision,
    "deny",
  );
  await assert.rejects(call("contexto"), /Falta permiso/);
  assert.equal(await readFile(archivo, "utf8"), texto);
});

test("C-104 · sin controles revisados el espacio de Desktop no continúa como un MCP normal", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "chat.filum");
  await writeFile(
    archivo,
    JSON.stringify({ formato: 7, id: "cine", pasos: [paso], conexiones: [] }),
  );
  const { pagina: p, url } = await abrir(t, archivo, "/");
  await p.locator("[data-paso=guardar]").click();
  const call = await cliente(url, null, { enlace: "?canal=codex" });
  const m = (turno = "t") => call("turno_filum", { evento: "mensaje", turno });
  const pre = async (nombre, turno = "t") =>
    JSON.parse(
      await call("turno_filum", {
        evento: "herramienta",
        turno,
        herramienta: "mcp__filum__" + nombre,
      }),
    );
  await assert.rejects(call("contexto"), /controles de Codex/);
  assert.equal(JSON.parse(await call("capacidades")).canal.escritorio, true);
  await m();
  await assert.rejects(call("contexto"), /controles de Codex/);
  await pre("contexto");
  await assert.rejects(call("contexto", { peticion: "fallo" }), /cambio/);
  assert.equal(
    (await pre("proponer_contrato")).hookSpecificOutput.permissionDecision,
    "deny",
  );
  await pre("contexto");
  assert.equal(
    JSON.parse(await call("contexto", { alcance: "orientacion" })).documento_id,
    "cine",
  );
  await assert.rejects(call("contexto"), /controles de Codex/);
  assert.deepEqual(await pre("proponer_contrato"), {});
  await m("siguiente");
  await assert.rejects(call("proponer_contrato"), /controles de Codex/);
  assert.equal(
    (await pre("iniciar_ejecucion", "siguiente")).hookSpecificOutput
      .permissionDecision,
    "deny",
  );
  const externo = await cliente(url);
  assert.equal(
    JSON.parse(await externo("contexto", { alcance: "orientacion" }))
      .documento_id,
    "cine",
  );
  await assert.rejects(call("contexto"), /controles de Codex/);
});
