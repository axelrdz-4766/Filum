// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, carpetaTemporal, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado, identidad } from "./contratos-ayudas.mjs";

for (const conRepo of [false, true]) {
  test(
    "C-090 · leer y esperar ante un borrador " +
      (conRepo ? "en Git" : "sin proyecto"),
    async (t) => {
      const raiz = conRepo
        ? await proyecto(t)
        : await carpetaTemporal(t, "filum-local-");
      const archivo = join(raiz, "sala.filum");
      const original = JSON.stringify({
        formato: 1,
        id: "sala",
        pasos: [paso],
        conexiones: [],
      });
      await writeFile(archivo, original);
      const { pagina: p, url } = await abrir(t, archivo, "/");
      const call = await cliente(url, null, { autorizar: false });
      await p.locator("[data-paso=guardar]").click();
      await p.getByText("Pizarra MCP · sala.filum").waitFor();
      const { id } = JSON.parse(await call("capacidades"));
      const permitir = async (permiso) =>
        assert.ok(
          (
            await p.request.post(url + "/api/conexion/clientes", {
              data: { id, permiso },
            })
          ).ok(),
        );
      await permitir("dibujar");
      const q = await seleccionado(call, "guardar");
      if (!conRepo) {
        const guia = JSON.parse(
          await call("contexto", {
            alcance: "cambio",
            peticion: "Repara esto",
          }),
        ).guia_chat;
        assert.equal(guia.paso, "vincular_repositorio");
        assert.equal(guia.argumentos, undefined);
      }
      const req = {
        ...identidad(q),
        operacion: "prueba",
        contenido: {
          cambio: "Indicar el nombre",
          criterios: ["Mostrar sala.filum"],
        },
      };
      const resultado = JSON.parse(await call("proponer_contrato", req));
      assert.equal(resultado.estado, "en_entrega");
      assert.equal(resultado.control.paso, "confirmar_recepcion");
      assert.equal(resultado.control.escritura_directa, false);
      await p.getByRole("heading", { name: "Indicar el nombre" }).waitFor();
      const ctx = await seleccionado(call, "guardar");
      assert.equal(ctx.repositorio_disponible, conRepo);
      assert.equal(
        ctx.contratos[0].control.paso,
        conRepo ? "esperar_aprobacion" : "vincular_repositorio",
      );
      assert.deepEqual(ctx.vigentes, {});
      assert.deepEqual(ctx.ejecuciones, []);
      const r = { ...identidad(ctx), contrato_id: "prueba", revision: 1 };
      const lectura = JSON.parse(
        await call("revisar_contrato", { ...r, solicitar_aprobacion: false }),
      );
      assert.equal(lectura.aprobada, false);
      assert.deepEqual(lectura.faltan, []);
      assert.equal(lectura.control.escritura_directa, false);
      assert.equal(
        JSON.parse(await call("proponer_contrato", req)).estado,
        "incorporado",
      );
      await assert.rejects(call("iniciar_ejecucion", r), /Falta permiso/);
      await permitir("trabajar");
      await assert.rejects(call("iniciar_ejecucion", r), /revisión vigente/);
      assert.equal(await readFile(archivo, "utf8"), original);
      if (conRepo) {
        const lector = await cliente(url, null, {
          autorizar: false,
          nombre: "Otro",
        });
        await assert.rejects(lector("revisar_contrato", r), /Falta permiso/);
        await permitir("dibujar");
        const acuse = JSON.parse(
          await call("revisar_contrato", { ...r, solicitar_aprobacion: true }),
        );
        assert.equal(acuse.estado, "revision_en_el_pizarron");
        await p.getByRole("button", { name: "Aprobar r1" }).waitFor();
        assert.deepEqual((await seleccionado(call, "guardar")).vigentes, {});
      }
    },
  );
}
