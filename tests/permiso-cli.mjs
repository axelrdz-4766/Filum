// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Para el cliente de las pruebas optativas en un servidor efímero. La persona
// simulada autoriza una identidad concreta antes de empezar el turno sin UI.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cliente } from "./cliente-mcp.mjs";

export const opcionesDeVinculo = [
  "-c",
  'mcp_servers.filum.bearer_token_env_var="FILUM_VINCULO_ENSAYO"',
];

export async function entornoDeEnsayo(url, permiso = "explorar") {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const bearer = randomBytes(32).toString("hex");
  const lector = await cliente(url, undefined, {
    bearer,
    nombre: "codex-mcp-client",
    autorizar: false,
  });
  const cap = JSON.parse(await lector("capacidades"));
  assert.equal(cap.permiso, null);
  const r = await fetch(url + "/api/conexion/clientes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: cap.id, permiso }),
  });
  assert.ok(r.ok);
  assert.equal((await r.json()).permiso, permiso);
  return { ...process.env, FILUM_VINCULO_ENSAYO: bearer };
}
