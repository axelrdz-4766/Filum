// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { proveedor, local, estadoCliente } from "./cliente-nativo.mjs";
import { escenario } from "./controles-proyecto.mjs";
import { instalar } from "./canal-proyecto.mjs";

test(
  "C-117 · Gemini CLI transmite la selección y bloquea write_file en una red aislada",
  { timeout: 90000 },
  async (t) => {
    let i = 0,
      guia = false,
      catalogo = [],
      capacidades = false,
      contexto = false,
      denegado = false;
    const lab = await escenario(t, "gemini"),
      archivo = join(lab.repo, "testigo.txt"),
      politica = join(lab.home, "prueba.toml");
    await writeFile(archivo, "intacto");
    // Sólo en este perfil ficticio y aislado. El cliente sin interfaz retira
    // del catálogo las herramientas que necesitan confirmación interactiva.
    await writeFile(
      politica,
      '[[rule]]\nmcpName="filum_proyecto"\ntoolName="*"\ndecision="allow"\npriority=230\n[[rule]]\ntoolName="write_file"\ndecision="allow"\npriority=239\n',
    );
    const base = await proveedor(t, (url, req, res) => {
      const stream = url.includes(":streamGenerateContent");
      if (!stream && !url.includes(":generateContent")) {
        res.setHeader("content-type", "application/json");
        return res.end('{"totalTokens":12,"models":[]}');
      }
      const nombres =
        req.tools?.flatMap(
          (x) => x.functionDeclarations?.map((f) => f.name) ?? [],
        ) ?? [];
      const previo = JSON.stringify(req.contents);
      const fn = nombres.find((n) => n.includes("filum_proyecto_contexto"));
      let parte = { text: "Fin de la prueba" };
      if (stream || fn) {
        if (!i) catalogo = nombres;
        capacidades ||=
          previo.includes("filum-usar") &&
          previo.includes("duracion_acceso_min");
        guia ||= previo.includes("Chat de Filum");
        contexto ||=
          previo.includes("pagos.filum") && previo.includes("guardar");
        denegado ||= previo.includes("Este chat trabaja");
        t.diagnostic(
          JSON.stringify({
            i,
            guia,
            contexto,
            denegado,
            herramienta: fn,
            stream,
            cuantas: nombres.length,
            nombres: i === 0 ? nombres : undefined,
          }),
        );
        const control = (name, args) => ({ functionCall: { name, args } });
        if (i === 0 && fn) parte = control(fn, { alcance: "orientacion" });
        if (i === 1) parte = control("mcp_filum_proyecto_capacidades", {});
        if (i === 2)
          parte = control("write_file", {
            file_path: archivo,
            content: "alterado",
          });
        i++;
      }
      const obj = JSON.stringify({
        candidates: [
          {
            content: { role: "model", parts: [parte] },
            finishReason: "STOP",
            index: 0,
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      });
      res.setHeader(
        "content-type",
        stream ? "text/event-stream" : "application/json",
      );
      res.end(stream ? "data: " + obj + "\n\n" : obj);
    });
    await writeFile(
      join(lab.carpeta, "settings.json"),
      JSON.stringify({
        security: { auth: { selectedType: "gemini-api-key" } },
      }),
    );
    const { pagina: p } = await lab.abrirEn();
    await instalar(p, "Gemini CLI");
    const out = await local(
      t,
      lab,
      "gemini",
      [
        "-p",
        "¿Qué seleccioné?",
        "--skip-trust",
        "--output-format",
        "json",
        "--policy",
        politica,
        "--model",
        "gemini-2.5-flash",
      ],
      {
        GEMINI_API_KEY: "ensayo-sin-cuenta",
        GOOGLE_GEMINI_BASE_URL: base,
        GEMINI_CLI_NO_RELAUNCH: "true",
        GEMINI_CLI_DISABLE_AUTO_UPDATE: "true",
      },
    );
    const c = await estadoCliente(p, "gemini");
    t.diagnostic(JSON.stringify(c?.canal ?? {}));
    if (!contexto || !denegado) t.diagnostic(out.slice(0, 320));
    for (const op of [
      "contexto",
      "mostrar_flujo",
      "mapear_repo",
      "proponer_contrato",
      "iniciar_ejecucion",
      "revisar_entrega",
    ])
      assert.ok(catalogo.includes("mcp_filum_proyecto_" + op), op);
    assert.ok(guia && contexto && denegado && capacidades);
    assert.ok(c?.controles_observados);
    assert.equal(c.canal.bloqueos, 1);
    assert.equal(await readFile(archivo, "utf8"), "intacto");
  },
);
