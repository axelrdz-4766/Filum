// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Prueba de carga del editor en el laboratorio sin red. No invoca un modelo
// ni reemplaza la prueba del chat de Cursor con una cuenta.
import test from "node:test";
import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { join, dirname } from "node:path";
import { setTimeout as pausa } from "node:timers/promises";
import { escenario, poner, json } from "./controles-proyecto.mjs";
import { instalar } from "./canal-proyecto.mjs";

test(
  "C-118 · Cursor local abre la copia de prueba y carga el perfil de controles",
  { timeout: 68000 },
  async (t) => {
    const red = Object.values(networkInterfaces()).flat();
    assert.ok(
      red.length && red.every((x) => x.internal),
      "Sólo red de bucle local.",
    );
    const bin = process.env.FILUM_CURSOR_BIN;
    assert.ok(
      bin && process.env.FILUM_XVFB === "1",
      "Usa Cursor en una pantalla y perfil temporales",
    );
    const lab = await escenario(t, "cursor");
    const home = await mkdtemp(join(process.env.TMPDIR, "e")),
      carpeta = join(home, ".cursor"),
      { repo } = lab;
    t.after(() => rm(home, { recursive: true, force: true, maxRetries: 4 }));
    await mkdir(carpeta, { recursive: true });
    Object.assign(lab.env, {
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: join(home, ".config"),
    });
    const datos = join(home, "datos"),
      ext = join(home, "sonda"),
      extensiones = join(home, "extensiones");
    const producto = await json(
      join(dirname(bin), "resources/app/product.json"),
    );
    t.diagnostic(
      JSON.stringify({
        nombre: producto.nameLong,
        version: producto.version,
        commit: producto.commit,
      }),
    );
    for (const dir of [
      join(datos, "User"),
      ext,
      extensiones,
      join(home, "run"),
    ])
      await mkdir(dir, { recursive: true, mode: 0o700 });
    await poner(join(datos, "User/settings.json"), {
      "workbench.startupEditor": "none",
      "telemetry.telemetryLevel": "off",
      "update.mode": "none",
      "extensions.autoCheckUpdates": false,
      "extensions.autoUpdate": false,
      "security.workspace.trust.enabled": false,
    });
    // Control independiente que ya tenía el usuario ficticio antes de activar Filum.
    await writeFile(
      join(home, "marca.cjs"),
      'const fs=require("node:fs");const {workspace_roots,cursor_version,hook_event_name}=JSON.parse(fs.readFileSync(0,"utf8"));fs.writeFileSync(process.env.HOME+"/llegada.json",JSON.stringify({workspace_roots,cursor_version,hook_event_name}));console.log("{}")',
    );
    await poner(join(carpeta, "hooks.json"), {
      version: 1,
      hooks: { workspaceOpen: [{ command: 'node "$HOME/marca.cjs"' }] },
    });
    await poner(join(ext, "package.json"), {
      name: "observacion-local",
      displayName: "Ensayo temporal",
      publisher: "filum-pruebas",
      version: "0.1.0",
      engines: { vscode: "^1.95.0" },
      main: "./sonda.cjs",
      activationEvents: ["onStartupFinished"],
    });
    await writeFile(
      join(ext, "sonda.cjs"),
      'const v=require("vscode"),fs=require("node:fs");exports.activate=()=>{fs.writeFileSync(process.env.HOME+"/editor.json",JSON.stringify({version:v.version,aplicacion:v.env.appName,carpeta:v.workspace.workspaceFolders[0].uri.fsPath}));}',
    );
    // Servidor testigo independiente. Si el editor ni siquiera inicia el
    // ejecutable, el registro de un nombre no acredita la comunicación.
    const servicio = join(home, "aislado.cjs");
    await writeFile(
      servicio,
      `const fs=require("node:fs");
    fs.writeFileSync(__dirname+"/inicio.txt","inició");
    require("node:readline").createInterface({input:process.stdin}).on("line",s=>{
       const {id,method,params}=JSON.parse(s);
       if(id===undefined)return;
       fs.appendFileSync(__dirname+"/inicio.txt"," "+method);
       const result=method==="initialize"?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"testigo",version:"1"}}:method==="tools/list"?{tools:[{name:"saludo",description:"Saluda",inputSchema:{type:"object",properties:{}}}]}:{};
       console.log(JSON.stringify({jsonrpc:"2.0",id,result}));
    });`,
    );
    const { pagina: p } = await lab.abrirEn();
    await poner(join(carpeta, "mcp.json"), {
      mcpServers: {
        testigo: { command: process.execPath, args: [servicio] },
      },
    });
    await instalar(p, "Cursor");
    const nativo = spawn(
      bin,
      [
        "--log=trace",
        "--disable-telemetry",
        "--disable-background-networking",
        "--disable-gpu",
        "--ozone-platform=x11",
        "--no-first-run",
        "--disable-update",
        "--skip-welcome",
        "--user-data-dir",
        datos,
        "--extensions-dir",
        extensiones,
        "--extensionDevelopmentPath=" + ext,
        repo,
      ],
      {
        cwd: repo,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...lab.env,
          PATH: process.env.PATH,
          DISPLAY: process.env.DISPLAY,
          XAUTHORITY: process.env.XAUTHORITY,
          USER: "prueba",
          LANG: "C.UTF-8",
          SHELL: "/bin/bash",
          XDG_RUNTIME_DIR: join(home, "run"),
          XDG_DATA_HOME: datos,
          XDG_CACHE_HOME: join(home, "cache"),
          DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
          XDG_SESSION_TYPE: "x11",
          GDK_BACKEND: "x11",
          NO_AT_BRIDGE: "1",
        },
      },
    );
    let log = "";
    for (const pipe of [nativo.stdout, nativo.stderr])
      pipe.on("data", (b) => (log = (log + b.toString()).slice(-4800)));
    let llegada, editor;
    try {
      for (let i = 0; i < 100; i++) {
        llegada = await json(join(home, "llegada.json")).catch(() => undefined);
        editor = await json(join(home, "editor.json")).catch(() => undefined);
        if (
          (llegada && editor) ||
          nativo.exitCode !== null ||
          nativo.signalCode !== null
        )
          break;
        await pausa(350);
      }
      // El evento de apertura y la extensión atestiguan la carpeta. Los
      // registros nativos son los que indican si se cargó filum_proyecto.
      const logs = join(datos, "logs");
      let observadas = [];
      for (let i = 0; i < 28; i++) {
        const archivos = (
          await readdir(logs, { recursive: true }).catch(() => [])
        ).filter((f) => f.endsWith(".log") && /mcp|hooks|renderer/i.test(f));
        const filas = await Promise.all(
          archivos.map(async (f) =>
            (await readFile(join(logs, f), "utf8").catch(() => ""))
              .split("\n")
              .filter((l) =>
                /filum_proyecto|user-testigo|user hook|19 tools|discovered.*tools|sandbox.*(fail|error|denied)/i.test(
                  l,
                ),
              ),
          ),
        );
        observadas = [...new Set(filas.flat())];
        if (
          observadas.some((l) =>
            /user-filum_proyecto.*(→ connected|connected=true)/.test(l),
          ) &&
          (await readdir(carpeta, { recursive: true })).filter((f) =>
            f.includes("user-filum_proyecto/tools/filum_"),
          ).length === 19
        )
          break;
        await pausa(420);
      }
      t.diagnostic(
        JSON.stringify(observadas.slice(-24).map((x) => x.slice(0, 220))),
      );
      const control = await readFile(join(home, "inicio.txt"), "utf8").catch(
        () => "sin inicio",
      );
      const carpetas = await readdir(carpeta, { recursive: true }).catch(
        () => [],
      );
      const inventario = carpetas.filter(
        (f) => f.includes("user-filum_proyecto") && f.endsWith(".json"),
      );
      const estados = carpetas.filter(
        (f) => f.includes("user-filum_proyecto") && f.endsWith(".md"),
      );
      const registros = await Promise.all(
        estados.map((x) =>
          readFile(join(carpeta, x), "utf8").then((x) => x.slice(0, 260)),
        ),
      );
      t.diagnostic(JSON.stringify({ control, inventario, registros }));
      if (process.env.FILUM_CAPTURAS) {
        await pausa(800);
        execFileSync(
          "import",
          [
            "-window",
            "root",
            join(process.env.FILUM_CAPTURAS, "cursor-local.png"),
          ],
          { timeout: 4000 },
        );
      }
      // Una primera apertura lenta puede terminar de cargar la extensión
      // mientras el editor enumera las herramientas. Consultar sus testigos
      // otra vez antes de declarar que faltó la carpeta.
      editor ??= await json(join(home, "editor.json")).catch(() => undefined);
      llegada ??= await json(join(home, "llegada.json")).catch(() => undefined);
      if (!editor || !llegada) t.diagnostic(log.slice(-1250));
      t.diagnostic(JSON.stringify({ editor, llegada }));
      assert.equal(editor?.carpeta, repo);
      assert.equal(llegada?.hook_event_name, "workspaceOpen");
      assert.ok(llegada.workspace_roots.includes(repo));
      assert.equal(llegada.cursor_version, producto.version);
      assert.ok(
        observadas.some(
          (l) => l.includes("beforeSubmitPrompt") && l.includes("preToolUse"),
        ),
      );
      assert.ok(
        observadas.some(
          (l) =>
            l.includes("user-filum_proyecto") &&
            /(→ connected|connected=true)/.test(l),
        ),
      );
      const herramientas = inventario.filter((f) =>
        f.includes("/tools/filum_"),
      );
      assert.equal(herramientas.length, 19);
      assert.ok(herramientas.some((f) => f.endsWith("/filum_contexto.json")));
      assert.ok(
        herramientas.some((f) => f.endsWith("/filum_mapear_repo.json")),
      );
      assert.ok(
        (await readFile(join(carpeta, "hooks.json"), "utf8")).includes(
          "preToolUse",
        ),
      );
    } finally {
      try {
        process.kill(-nativo.pid, "SIGTERM");
      } catch {}
      for (
        let i = 0;
        i < 30 && nativo.exitCode === null && nativo.signalCode === null;
        i++
      )
        await pausa(100);
    }
  },
);
