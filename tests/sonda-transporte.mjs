// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Doble MCP sin acceso al proyecto. Sólo informa de los eventos que envía
// el cliente. El destino simulado se vuelve disponible al crear un testigo.
import { createInterface } from "node:readline";
import { existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2],
  transporte = crypto.randomUUID();
let ultimo;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id == null) continue;
  let result = {};
  if (method === "initialize")
    result = {
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "filum", version: "1" },
    };
  if (method === "tools/list")
    result = {
      tools: ["contexto", "turno_filum"].map((name) => ({
        name,
        description: "Sonda local",
        inputSchema: { type: "object", properties: {} },
      })),
    };
  if (method === "tools/call") {
    const { name, arguments: a } = params;
    const abierto = existsSync(join(dir, "activo"));
    if (name === "turno_filum") ultimo = a;
    appendFileSync(
      join(dir, "sonda"),
      JSON.stringify({
        transporte,
        abierto,
        proceso: process.cwd(),
        hilo: params._meta?.threadId,
        nombre: name,
        ...ultimo,
      }) + "\n",
    );
    result = {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            name === "turno_filum"
              ? {}
              : { abierto, conversacion: ultimo?.conversacion },
          ),
        },
      ],
    };
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}
