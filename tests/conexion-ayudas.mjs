// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as esperar } from "node:timers/promises";

export async function sinOperaciones(url) {
  const signal = AbortSignal.timeout(12000);
  for (;;) {
    const r = await fetch(url + "/api/agentes", { signal });
    assert.equal(r.status, 200, "Consultar el estado de los agentes");
    const { operaciones } = await r.json();
    assert.ok(Array.isArray(operaciones));
    if (!operaciones.length) return;
    await esperar(60, undefined, { signal });
  }
}

export async function perfilLocal(url, perfil, clave) {
  const control = async (data) => {
    const r = await fetch(url + "/api/agentes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const txt = await r.text();
    assert.ok(r.ok, txt.slice(0, 200));
    return JSON.parse(txt);
  };
  const alta = await control({ accion: "agregar", perfil, clave });
  const id = alta.perfiles.at(-1).id;
  await control({ accion: "elegir", confirmado: true, id });
  return { id, control };
}
export async function agenteHTTP(t, responder) {
  const peticiones = [];
  const errores = [];
  const server = createServer(async (req, res) => {
    try {
      const subido = [];
      for await (const chunk of req) subido.push(chunk);
      const body = JSON.parse(Buffer.concat(subido).toString("utf8") || "{}");
      peticiones.push(body);
      await responder(req, res, body, peticiones.length);
    } catch (e) {
      errores.push(e);
      res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
    if (errores.length) throw errores[0];
  });
  return { base: "http://127.0.0.1:" + server.address().port, peticiones };
}
export async function finalizado(post, q) {
  let r;
  for (let i = 0; i < 280; i++) {
    r = await post("estado", q);
    if (
      r.intento &&
      ![
        "preparando",
        "codex",
        "aplicando",
        "verificando",
        "aplicado",
        "parche_recibido",
      ].includes(r.intento.estado)
    )
      return r;
    await esperar(90);
  }
  assert.fail(
    "El intento no terminó. Último estado observado " + r?.intento?.estado,
  );
}
export function respuesta(res, contenido, op = {}) {
  const content =
    typeof contenido === "string" ? contenido : JSON.stringify(contenido);
  const uso = { prompt_tokens: 36, completion_tokens: 28, total_tokens: 64 };
  if (op.fragmentos) {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const emitir = (v) => res.write("data: " + JSON.stringify(v) + "\r\n\r\n");
    for (const v of [content.slice(0, 13), content.slice(13)])
      emitir({
        choices: [{ index: 0, delta: { content: v }, finish_reason: null }],
      });
    emitir({
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: uso,
    });
    if (!op.truncada) res.write("data: [DONE]\n\n");
    return res.end();
  }
  res.setHeader("content-type", "application/json");
  res.end(
    JSON.stringify({
      choices: [
        { finish_reason: "stop", message: { role: "assistant", content } },
      ],
      usage: uso,
    }),
  );
}
