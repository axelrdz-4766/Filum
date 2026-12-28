// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { setTimeout as pausa } from "node:timers/promises";
import { taller, saludo } from "./entrega-ayudas.mjs";
import { perfilLocal, agenteHTTP, respuesta } from "./conexion-ayudas.mjs";

export async function modo(url, valor, extra = {}) {
  const e = await (await fetch(url + "/api/agentes")).json();
  const r = await fetch(url + "/api/agentes/autonomia", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...e.alcance_modo,
      modo: valor,
      confirmado: true,
      ...extra,
    }),
  });
  const cuerpo = await r.text();
  assert.ok(r.ok, "Error " + r.status + " " + cuerpo);
  return JSON.parse(cuerpo);
}
export async function ejemplo(t, opciones = {}) {
  const { propuesta, antesDeResponder, maxLlamadas = 8, ...config } = opciones;
  const s = await taller(t, config);
  const { base, peticiones } = await agenteHTTP(t, async (req, res, b, n) => {
    await antesDeResponder?.(s, n);
    respuesta(
      res,
      propuesta ? await propuesta(s, n, b) : { cambios: [saludo] },
    );
  });
  const { id, control } = await perfilLocal(s.url, {
    tipo: "api",
    nombre: "Agente de ensayo",
    modelo: "modelo",
    max_llamadas: maxLlamadas,
    destino: base + "/v1/chat/completions",
  });
  return {
    ...s,
    id,
    control,
    peticiones,
    activar: (m = "asistido", extra) => modo(s.url, m, extra),
    arrancar: (m = "asistido", extra) =>
      s.post("iniciar", { ...s.q, modo: m, ...extra }),
    resultado: async () => {
      let r;
      for (let i = 0; i < 500; i++) {
        r = await s.post("estado", s.q);
        if (r.recibo && !r.intento.corrigiendo) return r;
        await pausa(70);
      }
      assert.fail("No terminó el intento " + r.intento?.estado);
    },
  };
}
