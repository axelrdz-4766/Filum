// Ensayo explícito. Necesita una sesión autenticada de Codex y Chrome.
import { entornoDeEnsayo, opcionesDeVinculo } from "./permiso-cli.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { promisify } from "node:util";
import test from "node:test";
import { abrir, git, proyecto } from "./ayudas.mjs";

test(
  "Reconocer una biblioteca, guardar su mapa y explicarlo desde otro clon",
  { timeout: 600000 },
  async (t) => {
    const repo = await proyecto(t);
    const archivo = "biblioteca.filum";
    await writeFile(
      join(repo, "prestamos.mjs"),
      [
        "export function prestar(ejemplares, titulo) {",
        "  const disponibles = ejemplares.get(titulo) ?? 0;",
        "  if (disponibles === 0) return 'En espera';",
        "  ejemplares.set(titulo, disponibles - 1);",
        "  return 'Préstamo registrado';",
        "}",
        "",
      ].join("\n"),
    );
    git(repo, "add", "prestamos.mjs");
    git(repo, "commit", "-qm", "Registrar el préstamo de un ejemplar");
    await writeFile(
      join(repo, archivo),
      JSON.stringify({
        formato: 2,
        id: "biblioteca",
        pasos: [],
        conexiones: [],
      }),
    );
    const taller = await abrir(t, join(repo, archivo), "/");
    await taller.pagina
      .getByRole("button", { name: "Mapear repo", exact: true })
      .click();
    let estado;
    for (let i = 0; i < 180; i++) {
      await esperar(1500);
      estado = await (
        await fetch(taller.url + "/api/mapa/estado?documento_id=biblioteca")
      ).json();
      assert.notEqual(estado.estado, "interrumpido", estado.detalle);
      if (estado.estado === "listo") break;
    }
    assert.equal(estado.estado, "listo", estado.detalle);
    await taller.pagina
      .getByRole("button", { name: "Actualizar mapa", exact: true })
      .waitFor();
    const guardado = taller.pagina.waitForResponse(
      (r) => r.url().endsWith("/api/documentos/guardar") && r.ok(),
    );
    await taller.pagina.locator("#save").click();
    await guardado;
    const bytes = await readFile(join(repo, archivo));
    const { formato, mapa } = JSON.parse(bytes);
    assert.equal(formato, 7);
    assert.ok(
      mapa.responsabilidades.some((g) =>
        /pr[eé]st|prestar|biblioteca|ejemplar/i.test(
          g.nombre + " " + g.proposito,
        ),
      ),
    );
    const accion = Object.values(mapa.acciones).find((a) =>
      a.flujo?.pasos.some((p) => p.tipo === "decision"),
    );
    assert.ok(accion, "El mapa necesita la decisión de disponibilidad");
    const decision = accion.flujo.pasos.find((p) => p.tipo === "decision");
    const ramas = accion.flujo.relaciones.filter(
      (r) => r.desde === decision.id && r.tipo === "secuencia",
    );
    assert.ok(
      ramas.length >= 2 &&
        ramas.every((r) =>
          r.fuentes.some((f) => f.ruta === "prestamos.mjs" && f.huella),
        ),
    );
    await taller.cerrar();
    git(repo, "add", archivo);
    git(repo, "commit", "-qm", "Guardar las responsabilidades y el recorrido");
    const clon = join(dirname(repo), "otra copia");
    git(dirname(repo), "clone", "-q", basename(repo), clon);
    const nuevo = await abrir(t, join(clon, archivo), "/");
    const pagina = nuevo.pagina;
    await pagina.getByRole("searchbox").fill(accion.nombre);
    await pagina
      .getByLabel("Resultados de búsqueda")
      .getByRole("button")
      .filter({ has: pagina.getByText(accion.nombre, { exact: true }) })
      .first()
      .click();
    await pagina
      .getByRole("button", { name: "Abrir recorrido", exact: true })
      .click();
    await pagina
      .locator(".papel .nodo")
      .filter({ hasText: decision.nombre })
      .first()
      .click();
    const tools = ["contexto", "detalle_mapa"];
    const proceso = promisify(execFile)(
      "codex",
      [
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--json",
        "-s",
        "read-only",
        "-C",
        clon,
        "-c",
        "mcp_servers.filum.url=" + JSON.stringify(nuevo.url + "/mcp"),
        ...opcionesDeVinculo,
        "-c",
        "mcp_servers.filum.enabled_tools=" + JSON.stringify(tools),
        ...tools.flatMap((k) => [
          "-c",
          "mcp_servers.filum.tools." + k + '.approval_mode="approve"',
        ]),
        "Usa contexto y detalle_mapa de Filum. Dime qué pregunta he seleccionado, el ID del paso y qué sucede en cada salida. Contrasta con la fuente de la relación.",
      ],
      { env: await entornoDeEnsayo(nuevo.url), cwd: clon, timeout: 180000, maxBuffer: 8 * 1024 * 1024 },
    );
    proceso.child.stdin.end();
    const { stdout } = await proceso;
    const eventos = stdout
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const items = eventos
      .filter((e) => e.type === "item.completed")
      .map((e) => e.item);
    const llamadas = items
      .filter((i) => i.type === "mcp_tool_call" && i.status === "completed")
      .map((i) => i.tool);
    const respuesta =
      items.filter((i) => i.type === "agent_message").at(-1)?.text ?? "";
    const evidencia = {
      origen: mapa.origen,
      grupos: mapa.responsabilidades,
      accion: accion.nombre,
      paso: decision,
      ramas,
      llamadas,
      respuesta,
    };
    t.diagnostic(JSON.stringify(evidencia));
    if (process.env.FILUM_EVIDENCIA_BIBLIOTECA) {
      await mkdir(process.env.FILUM_EVIDENCIA_BIBLIOTECA, { recursive: true });
      await writeFile(
        join(process.env.FILUM_EVIDENCIA_BIBLIOTECA, archivo),
        bytes,
      );
      await writeFile(
        join(process.env.FILUM_EVIDENCIA_BIBLIOTECA, "respuesta.json"),
        JSON.stringify(evidencia, null, 2) + "\n",
      );
    }
    assert.ok(tools.every((k) => llamadas.includes(k)));
    assert.ok(
      respuesta.includes(decision.id) &&
        /espera/i.test(respuesta) &&
        /pr[eé]stamo/i.test(respuesta),
    );
    assert.deepEqual(await readFile(join(clon, archivo)), bytes);
  },
);
