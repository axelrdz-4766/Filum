// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Únicamente en una red de laboratorio que sólo tenga la interfaz de bucle local.
import { networkInterfaces } from "node:os";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import assert from "node:assert/strict";

export async function proveedor(t, handler) {
  const red = Object.values(networkInterfaces()).flat();
  assert.ok(
    red.length && red.every((x) => x.internal),
    "Usa un espacio de red de prueba con sólo lo.",
  );
  const server = createServer(async (req, res) => {
    let cuerpo = "";
    for await (const parte of req) cuerpo += parte;
    try {
      handler(req.url, cuerpo.startsWith("{") ? JSON.parse(cuerpo) : {}, res);
    } catch (e) {
      res.writeHead(500);
      res.end();
      t.diagnostic(e.message);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}

export async function local(t, lab, programa, args, opciones) {
  const env = {
    HOME: lab.home,
    USERPROFILE: lab.home,
    XDG_CONFIG_HOME: lab.env.XDG_CONFIG_HOME,
    PATH: process.env.PATH,
    LANG: "C.UTF-8",
    TERM: "dumb",
    SHELL: "/bin/bash",
    CI: "true",
    ...opciones,
  };
  const version = await promisify(execFile)(programa, ["--version"], {
    cwd: lab.repo,
    env,
    timeout: 15000,
  });
  t.diagnostic(version.stdout.trim());
  return new Promise((resolve, reject) => {
    const proc = execFile(
      programa,
      args,
      { cwd: lab.repo, env, timeout: 46000, maxBuffer: 12 * 1024 * 1024 },
      (err, out, stderr) => {
        if (err) {
          t.diagnostic(stderr.slice(-320));
          t.diagnostic(out.slice(-310));
          return reject(
            Error(
              "Falló el cliente " +
                programa +
                " (" +
                (err.code ?? err.signal) +
                ")",
            ),
          );
        }
        resolve(out);
      },
    );
    proc.stdin.end();
  });
}

export async function estadoCliente(p, cliente) {
  const r = await p.request.get(
    new URL("/api/conexion/clientes", p.url()).href,
  );
  return (await r.json()).clientes.find((c) => c.integracion === cliente);
}
