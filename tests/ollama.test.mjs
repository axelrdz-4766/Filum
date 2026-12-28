// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { taller } from "./entrega-ayudas.mjs";
import { agenteHTTP, perfilLocal, finalizado } from "./conexion-ayudas.mjs";
import { contestar, recorrido } from "./banco-agentes.mjs";

const config = (base) => ({
  tipo: "ollama",
  nombre: "Modelo en este equipo",
  modelo: "modelo:local",
  destino: base + "/api/chat",
  contexto: 65536,
});
const show = {
  capabilities: ["completion", "tools", "thinking"],
  model_info: { "fam.context_length": 32768 },
};
test("Ollama · un modelo local declara su contexto, mapea y entrega un parche", async (t) => {
  const { base, peticiones } = await agenteHTTP(t, (req, res, b) => {
    assert.equal(b.model, "modelo:local");
    assert.equal(req.headers.authorization, undefined);
    if (req.url === "/api/show") return res.end(JSON.stringify(show));
    assert.equal(req.url, "/api/chat");
    const r = contestar(b.messages[1].content);
    res.end(
      JSON.stringify({
        message: { content: JSON.stringify(r) },
        done: true,
        done_reason: "stop",
        prompt_eval_count: 43,
        eval_count: 11,
      }),
    );
  });
  await recorrido(t, config(base));
  const envios = peticiones.filter((b) => b.messages);
  assert.ok(envios.length >= 4);
  for (const b of envios) {
    assert.equal(b.options.num_ctx, 32768);
    assert.equal(b.think, false);
    assert.equal(b.stream, false);
    assert.ok(!JSON.stringify(b).includes("privado-del-cine"));
    const meta = JSON.parse(b.messages[1].content.split("\n").at(-1));
    if (meta.operacion === "mapear") {
      const lote = b.messages[1].content;
      if (
        lote.includes('"fase":"fuentes"') &&
        lote.includes('"fichas_previas":{}')
      ) {
        assert.equal(b.format.properties.entradas, undefined);
        assert.equal(b.format.additionalProperties, false);
        assert.deepEqual(b.format.properties.cobertura.required.sort(), [
          "aviso.cjs",
          "prueba.cjs",
        ]);
        assert.ok(!lote.includes("### Lote de profundidad"));
        assert.match(lote, /responsabilidades/);
      }
      if (lote.includes('"fase":"profundidad"')) {
        assert.ok(!lote.includes("En la fase portada"));
        assert.match(lote, /Lote de profundidad/);
        assert.deepEqual(b.format.properties.acciones.required, ["aviso"]);
      }
    }
    if (meta.operacion === "ejecutar") {
      assert.match(b.messages[0].content, /tramo.*null/);
      const [literal, porLinea] = b.format.properties.cambios.items.anyOf;
      assert.deepEqual(literal.properties.tramo, { type: "null" });
      assert.deepEqual(porLinea.properties.antes, { type: "null" });
      assert.equal(porLinea.properties.tramo.type, "object");
    }
  }
});

test("Ollama · modelo ausente, remoto, contexto corto o contenido parcial", async (t) => {
  const { repo, url, post, q } = await taller(t);
  let modo = "ausente";
  const { base, peticiones } = await agenteHTTP(t, (req, res, b) => {
    if (req.url === "/api/show") {
      if (modo === "ausente") {
        res.writeHead(404);
        return res.end("{}");
      }
      if (modo === "remoto")
        return res.end(
          JSON.stringify({ ...show, remote_host: "https://ejemplo.invalid" }),
        );
      if (modo === "corto")
        return res.end(
          JSON.stringify({
            ...show,
            model_info: { "fam.context_length": 2048 },
          }),
        );
      return res.end(JSON.stringify(show));
    }
    res.end(JSON.stringify({ message: { content: "{}" }, done: false }));
  });
  const { control, id } = await perfilLocal(url, config(base));
  for (const [caso, mensaje] of [
    ["ausente", /ollama pull/],
    ["remoto", /remoto/],
    ["corto", /contexto/],
  ]) {
    modo = caso;
    await assert.rejects(control({ accion: "probar", id }), mensaje);
  }
  assert.equal(peticiones.length, 3);
  modo = "parcial";
  const prueba = await control({ accion: "probar", id });
  assert.match(prueba.mensaje, /32768/);
  await post("iniciar", q);
  const fin = await finalizado(post, q);
  assert.equal(fin.intento.estado, "fallo");
  assert.match(fin.intento.detalle, /parcial/);
  assert.equal(peticiones.filter((b) => b.messages).length, 1);
  assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /anterior/);
});
