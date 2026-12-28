// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function ventanas(t, base, archivos, entorno = {}) {
  const config = join(base, "perfil de Filum");
  await mkdir(config, { recursive: true });
  const proc = spawn(
    process.env.FILUM_VENTANAS ?? "target/debug/examples/ventanas",
    archivos,
    {
      env: { ...process.env, XDG_CONFIG_HOME: config, ...entorno },
      stdio: ["pipe", "pipe", "inherit"],
    },
  );
  const fin = once(proc, "exit");
  const lineas = createInterface({ input: proc.stdout });
  const [primera] = await Promise.race([
    once(lineas, "line"),
    fin.then(() => {
      throw Error("Compila con cargo build --example ventanas");
    }),
  ]);
  const { mcp, urls } = JSON.parse(primera);
  const browser = await chromium.launch({
    executablePath: process.env.FILUM_CHROMIUM || undefined,
  });
  t.after(async () => {
    await browser.close();
    proc.stdin.end();
    await fin;
  });
  const paginas = await Promise.all(
    urls.map(async (url) => {
      const p = await browser.newPage({
        locale: "es-MX",
        viewport: { width: 1190, height: 844 },
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(6500);
      await p.goto(url);
      await p.getByText(/Pizarra MCP/).waitFor();
      return p;
    }),
  );
  const enviar = async (op) => {
    const ok = once(lineas, "line");
    proc.stdin.write(op + "\n");
    assert.deepEqual(await ok, ["ok"]);
  };
  return { paginas, urls, mcp, config, enviar };
}
