import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

test("El panel y Codex resuelven dos acciones Guardar por identidad y versión", async (t) => {
  const repo = await proyecto(t);
  const { url } = await abrir(t, repo, "/");
  const call = await cliente(url);
  const post = async (r, v) => {
    const res = await fetch(url + r, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(v),
    });
    assert.ok(res.ok, await res.clone().text());
    return res.json();
  };
  const consulta = "¿Dónde se cambia la salida?";
  const seleccion = async (id, archivo, version) => {
    const codigo = "export const guardar = () => true;\n";
    await writeFile(join(repo, archivo), codigo);
    const ficha = {
      id,
      nombre: "Guardar",
      entrada: "Confirmación",
      resultado: "Guardado",
      decisiones: [],
      fuentes: [
        {
          ruta: archivo,
          simbolo: "guardar",
          linea: 1,
          rol: "responsable",
          huella: createHash("sha256").update(codigo).digest("hex"),
        },
      ],
    };
    const documento = { formato: 2, id: "mapa", pasos: [], conexiones: [] };
    await post("/api/sesion", {
      activar: true,
      vista: {
        sesion: "s",
        nombre: "mapa.filum",
        rama: "main",
        version,
        seleccion: id,
        documento,
        ficha,
        accion: { id, consulta },
        version_fuentes: "snapshot",
      },
    });
    const ctx = JSON.parse(await call("contexto"));
    const peticion = {
      version: ctx.version,
      documento_id: ctx.documento.id,
      consulta,
    };
    const a = JSON.parse(await call("localizar_cambio", peticion));
    const b = await post("/api/mapa/consultar", {
      ficha,
      version: "snapshot",
      consulta,
    });
    assert.deepEqual(a, b);
    assert.equal(a.id, id);
    assert.equal(a.fuentes[0].ruta, archivo);
    assert.equal(a.fuentes[0].estado, "vigente");
    return peticion;
  };
  const viejo = await seleccion("clasico", "registro.ts", "primera");
  await seleccion("actual", "documentos.ts", "segunda");
  await assert.rejects(call("localizar_cambio", viejo));
  await assert.rejects(
    call("localizar_cambio", {
      ...viejo,
      version: "segunda",
      documento_id: "otro",
    }),
  );
});
