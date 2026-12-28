// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {
  ensayoTerminal,
  falloTerminal,
  cancelarTerminal,
} from "./terminal-ayudas.mjs";
const perfil = {
  tipo: "claude",
  nombre: "Claude Code",
  modelo: "ensayo",
  contexto: 65536,
};
const sesion =
  'if(args[0]==="auth"){assert.equal(args[1],"status");console.log(JSON.stringify({loggedIn:true}));process.exit(0)}';
test("Claude Code · terminal aislada de la configuración del proyecto", async (t) => {
  await ensayoTerminal(
    t,
    perfil,
    sesion +
      `
    assert.ok(args.includes("--print")&&args.includes("--safe-mode")&&args.includes("--no-session-persistence"));
    assert.equal(valor("--model"),"ensayo");
    assert.equal(valor("--output-format"),"json");
    assert.equal(valor("--tools"),"");
    assert.equal(valor("--permission-mode"),"dontAsk");
    assert.ok(args.includes("--strict-mcp-config"));
    assert.deepEqual(JSON.parse(valor("--mcp-config")),{mcpServers:{}});
    assert.equal(process.env.FILUM_API_TEST,undefined);
    assert.equal(process.env.GEMINI_API_KEY,undefined);
    assert.deepEqual(fs.readdirSync("."),[]);
    assert.ok(!texto.includes("privado-del-cine"));
    registro("inferencia");
    console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,result:JSON.stringify(contestar(texto))}));
 `,
  );
});
test("Claude Code · sin sesión no recibe el prompt", async (t) => {
  const log = await falloTerminal(
    t,
    perfil,
    'registro(args[0]);assert.equal(texto,"");console.log(JSON.stringify({loggedIn:false}))',
    /auth login/,
  );
  assert.equal(log, "auth\n");
});
test("Claude Code · un mensaje de éxito sin una entrega no modifica nada", async (t) => {
  await falloTerminal(
    t,
    perfil,
    sesion +
      'registro("inferencia"); console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,result:"Terminado"}))',
    /incompleta|inesperado/,
  );
});
test("Claude Code · una denegación no se convierte en parche por el código de salida", async (t) => {
  await falloTerminal(
    t,
    perfil,
    sesion +
      `registro("inferencia");console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,permission_denials:[{tool_name:"Write"}],structured_output:{cambios:[{ruta:"saludo.js",antes:"anterior",despues:"hola"}]}}))`,
    /denegación de permisos/,
  );
});
test("Claude Code · detener finaliza el proceso que seguía esperando", (t) =>
  cancelarTerminal(t, perfil, sesion));
test("Claude Code · salida declarada por encima del límite queda pendiente", async (t) => {
  await falloTerminal(
    t,
    perfil,
    sesion +
      `registro("inferencia");console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,usage:{input_tokens:85,output_tokens:4500},structured_output:{cambios:[{ruta:"saludo.js",antes:"anterior",despues:"hola"}]}}))`,
    /superó la salida/,
  );
});
