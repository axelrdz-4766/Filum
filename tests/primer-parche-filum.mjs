// Ensayo completo en un clon desechable. El productor predeterminado entrega un primer parche fijado.
import { entornoDeEnsayo, opcionesDeVinculo } from "./permiso-cli.mjs";
import assert from "node:assert/strict";
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { mkdtemp, rm, copyFile, symlink, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as esperar } from "node:timers/promises";
import { abrir, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";
import { identidad, seleccionado } from "./contratos-ayudas.mjs";

test(
  "Del paso de Actualizar mapa al primer parche comprobado en un clon de Filum",
  { timeout: 600000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "filum-primer-parche-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const repo = join(dir, "Filum");
    execFileSync("git", ["clone", "-q", "--no-hardlinks", resolve("."), repo]);
    git(repo, "switch", "-q", "-C", "ensayo");
    await symlink(resolve("node_modules"), join(repo, "node_modules"), "dir");
    await copyFile(
      resolve("tests/criterio-aviso-mapa.mjs"),
      join(repo, "tests/criterio-aviso-mapa.mjs"),
    );
    const archivo = join(repo, "ensayo-aviso.filum");
    await writeFile(archivo, mapaHistorico("actualizar"));
    const previo = process.env.FILUM_BIN;
    process.env.FILUM_BIN = resolve(previo ?? "target/debug/filum");
    const s = await abrir(t, archivo, "/");
    if (previo) process.env.FILUM_BIN = previo;
    else delete process.env.FILUM_BIN;
    const p = s.pagina,
      call = await cliente(s.url);
    await p
      .getByText("Pizarra MCP · ensayo-aviso.filum", {
        exact: true,
      })
      .waitFor();
    let ctx = JSON.parse(await call("contexto", { alcance: "cambio" }));
    await call("mostrar_flujo", {
      documento_id: ctx.documento_id,
      version: ctx.version,
      consulta: "Conservar el dibujo sin pedir que se guarde",
      accion_id: "avance",
      paso_id: "mismo-mapa",
    });
    ctx = await seleccionado(call, "mismo-mapa");
    const c = {
      cambio:
        "Al pulsar Actualizar mapa sobre un mapa equivalente, mostrar El mapa ya está al día una sola vez.",
      conservar:
        "El sondeo periódico equivalente queda silencioso. Un mapa distinto sí llega al pizarrón y puede guardarse.",
      fase: "Entender el mapa",
      etapa: "Confirmar el clic",
      criterios: [
        "El clic informa una vez, dos sondeos equivalentes conservan el guardado y una actualización real se guarda.",
      ],
    };
    await call("proponer_contrato", {
      ...identidad(ctx),
      operacion: "ensayo-aviso",
      contenido: c,
    });
    const panel = p.getByRole("article", { name: "Contrato · " + c.cambio });
    await panel.getByRole("button", { name: "Revisar para aprobar" }).click();
    await panel.getByRole("button", { name: "Aprobar r1" }).click();
    await panel.getByText("Aprobado · por implementar · r1").waitFor();
    const q = {
      ...identidad(ctx),
      contrato_id: "ensayo-aviso",
      revision: 1,
      rama: "ensayo",
    };
    await panel.getByText("Procedimientos de prueba", { exact: true }).click();
    await panel
      .getByRole("textbox")
      .fill("node\n--test\ntests/criterio-aviso-mapa.mjs");
    const guardado = p.waitForResponse((r) =>
      r.url().endsWith("/procedimientos"),
    );
    await panel
      .getByRole("button", { name: "Guardar procedimientos locales" })
      .click();
    assert.equal((await guardado).status(), 200);
    // Una cita de un mapa antiguo puede requerir revisión. Se contrasta la función actual en el clon.
    const fuente = await readFile(join(repo, "web/mapa.ts"), "utf8");
    assert.match(fuente, /function mostrarTrabajo/);
    const entrada = process.env.FILUM_CODEX_REAL;
    if (entrada === "chat") {
      const herramientas = [
        "contexto",
        "comparar_fuente",
        "consultar_ejecucion",
        "iniciar_ejecucion",
        "leer_fuente_intento",
        "entregar_parche",
      ];
      const args = [
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--json",
        "-s",
        "workspace-write",
        "-C",
        repo,
        "-c",
        "mcp_servers.filum.required=true",
        "-c",
        "mcp_servers.filum.url=" + JSON.stringify(s.url + "/mcp"),
        ...opcionesDeVinculo,
        "-c",
        "mcp_servers.filum.enabled_tools=" + JSON.stringify(herramientas),
        ...herramientas.flatMap((n) => [
          "-c",
          `mcp_servers.filum.tools.${n}.approval_mode="approve"`,
        ]),
        "Usa el MCP de Filum. Ejecuta el contrato ensayo-aviso vigente en la rama ensayo de este clon de pruebas. Te autorizo a ejecutar en este clon desechable tras comprobar las diferencias de las fuentes, incluso a confirmar la huella de esa comparación si Filum la solicita. Lee la captura que indique Filum y entrega el primer parche por MCP. Filum aplica el parche y ejecuta las pruebas en este clon. Conserva tus ediciones dentro de la entrega por MCP. El criterio observable está en el contrato.",
      ];
      const turno = promisify(execFile)("codex", args, {
        env: await entornoDeEnsayo(s.url, "trabajar"),
        cwd: repo,
        timeout: 360000,
        maxBuffer: 8 * 1024 * 1024,
      });
      turno.child.stdin.end();
      const { stdout } = await turno;
      const items = stdout.trim().split("\n").map(linea => JSON.parse(linea))
        .filter(e => e.type === "item.completed").map(e => e.item);
      const llamadas = items.filter(item => item.type === "mcp_tool_call");
      t.diagnostic("MCP de Codex: " + llamadas.map(item => item.tool + " (" + item.status + ")").join(", "));
      const mensaje = items.filter(item => item.type === "agent_message").at(-1)?.text;
      assert.ok(llamadas.some(item => item.tool === "entregar_parche"),
        mensaje || "Codex no entregó el primer parche.");
      const estado = JSON.parse(await call("consultar_ejecucion", q));
      assert.ok(estado.intento?.primer_envio || estado.recibo,
        mensaje || "Filum no recibió el primer parche de Codex.");
    } else if (entrada === "1" || entrada === "boton") {
      const respuesta = p.waitForResponse((r) =>
        r.url().endsWith("/api/ejecuciones/iniciar"),
      );
      await panel
        .getByRole("button", { name: "Ejecutar r1 en ensayo" })
        .click();
      const confirmar = panel.getByRole("button", {
        name: "Revisé las diferencias · ejecutar",
      });
      if ((await respuesta).status() === 409) await confirmar.click();
    } else {
      let inicio;
      try {
        inicio = await call("iniciar_ejecucion", q);
      } catch (e) {
        const h = String(e).match(/comparación: ([0-9a-f]{64})/)?.[1];
        if (!h) throw e;
        inicio = await call("iniciar_ejecucion", {
          ...q,
          fuentes_revisadas: h,
        });
      }
      const { intento } = JSON.parse(inicio);
      const reemplazos = [
        [
          "let estadoVisita = 0;",
          "let estadoVisita = 0;\nlet avisoManual: Documento | null = null;",
        ],
        ["  estadoVisita++;", "  estadoVisita++;\n  avisoManual = null;"],
        [
          "if (estable(d.mapa) === estable(nuevo)) return;",
          "if (estable(d.mapa) === estable(nuevo)) return true;",
        ],
        [
          "    actualizarMapa(d, mapa);",
          "    const igual = actualizarMapa(d, mapa);\n    if (igual && avisoManual === d && trabajo.estado === 'listo') aviso('El mapa ya está al día');",
        ],
        ["  const titulo = {", "  if (!ocupado) avisoManual = null;\n  const titulo = {"],
        ["  iniciando = d;", "  iniciando = d;\n  avisoManual = d;"],
        [
          "    const mensaje = error instanceof Error ? error.message : String(error);",
          "    avisoManual = null;\n    const mensaje = error instanceof Error ? error.message : String(error);",
        ],
      ];
      const r = JSON.parse(
        await call("entregar_parche", {
          ...q,
          intento: intento.id,
          cambios: reemplazos.map(([antes, despues]) => ({
            ruta: "web/mapa.ts",
            antes,
            despues,
          })),
        }),
      );
      assert.equal(r.estado, "comprobado", r.detalle);
    }
    let recibo;
    for (let n = 0; n < 450; n++) {
      const r = JSON.parse(await call("consultar_ejecucion", q));
      if (r.recibo) {
        recibo = r.recibo;
        break;
      }
      if (["fallo", "interrumpido"].includes(r.intento?.estado))
        assert.fail(r.intento.detalle);
      await esperar(700);
    }
    assert.equal(recibo?.criterios[0].estado, "pasó", JSON.stringify(recibo));
    assert.ok(recibo.artefactos["primer.patch"]);
    t.diagnostic("Huella del primer parche: " + recibo.artefactos["primer.patch"]);
    await p.locator("#save").click();
    await p.getByText("Documento guardado.", { exact: true }).waitFor();
    assert.equal(
      JSON.parse(await readFile(archivo)).ejecuciones.at(-1).sello,
      recibo.sello,
    );
  },
);
