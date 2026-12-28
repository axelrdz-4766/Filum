// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { ejemplo, modo } from "./autonomia-ayudas.mjs";
import { saludo } from "./entrega-ayudas.mjs";
import { git } from "./ayudas.mjs";
import { setTimeout as pausa } from "node:timers/promises";
const caso = test.skip;
const linux = process.platform === "linux" ? test : caso;
const texto = (s, nombre = "saludo.js") =>
  readFile(join(s.repo, nombre), "utf8");

linux(
  "YOLO asistido · autorización local y prueba en copia, sin red, credenciales ni acceso al original",
  async (t) => {
    const caja = await mkdtemp(join(tmpdir(), "filum-oculto-"));
    t.after(() => rm(caja, { recursive: true, force: true }));
    const secreto = join(caja, "centinela");
    await writeFile(secreto, "no disponible");
    const s = await ejemplo(t, {
      entorno: { FILUM_API_TEST: "nunca", ENTORNO_PRIVADO: "centinela" },
      configurar: (repo) => writeFile(join(repo, ".env"), "excluido"),
      pruebaJS:
        "const fs=require('node:fs'),assert=require('node:assert/strict');require('node:test')('barrera',()=>{" +
        "assert.equal(process.cwd(),'/proyecto');assert.equal(process.env.ENTORNO_PRIVADO,undefined);" +
        "for(const ruta of ['.env','.git','/run/user'," +
        JSON.stringify(secreto) +
        "])assert.equal(fs.existsSync(ruta),false);" +
        "assert.deepEqual(fs.readFileSync('/proc/net/route','utf8').trim().split('\\n').slice(1),[]);" +
        "assert.match(fs.readFileSync('/proc/self/limits','utf8'),/^Max processes\\s+2048\\s+2048\\s/m);" +
        "assert.throws(()=>fs.writeFileSync('humano','alterado'));assert.equal(require('./saludo.js'),'hola');});\n",
    });
    await assert.rejects(
      s.activar("asistido", { confirmado: false }),
      /confirma/i,
    );
    await assert.rejects(
      s.activar("asistido", { rama: "otra" }),
      /cambi|revisa|rama/i,
    );
    await assert.rejects(s.arrancar(), /autoriz|modo|activ/i);
    assert.equal(s.peticiones.length, 0);
    const estado = await s.activar();
    assert.equal(estado.modo, "asistido");
    assert.equal(estado.alcance_modo.documento_id, "hola");
    const inicio = await s.arrancar();
    const r = await s.resultado();
    assert.equal(r.intento.estado, "comprobado", r.intento.detalle);
    assert.equal(r.intento.modo, "asistido");
    assert.equal(r.recibo.criterios[0].estado, "pasó");
    assert.equal(await texto(s), "module.exports = 'hola';\n");
    assert.ok(r.recibo.artefactos["aplicado.patch"]);
    assert.ok(r.recibo.artefactos["aislamiento.json"]);
    assert.equal((await s.arrancar()).intento.id, inicio.intento.id);
    assert.equal(s.peticiones.length, 1);
    await s.control({ accion: "elegir", id: "codex", confirmado: true });
    assert.equal(
      (await (await fetch(s.url + "/api/agentes")).json()).modo,
      "controlado",
    );
  },
);

linux(
  "YOLO asistido · una propuesta fallida conserva el archivo y la prueba, disponible para revisión",
  async (t) => {
    const s = await ejemplo(t, {
      propuesta: () => ({ cambios: [{ ...saludo, despues: "error" }] }),
    });
    await s.activar();
    await s.arrancar();
    const r = await s.resultado();
    assert.equal(r.intento.estado, "aislado_fallido", r.intento.detalle);
    assert.equal(r.recibo.criterios[0].estado, "falló");
    assert.ok(!r.recibo.artefactos["aplicado.patch"]);
    assert.ok(r.recibo.artefactos["primer.patch"]);
    assert.match(await texto(s), /anterior/);
    assert.match(
      await texto(
        s,
        ".git/filum-ejecuciones/" + r.intento.id + "/aislada/saludo.js",
      ),
      /error/,
    );
  },
);

linux(
  "YOLO asistido · no se puede sustituir la prueba aprobada aunque no se haya acotado el impacto",
  async (t) => {
    const s = await ejemplo(t, {
      propuesta: () => ({
        cambios: [
          saludo,
          { ruta: "prueba.cjs", antes: "saluda", despues: "falsa prueba" },
        ],
      }),
    });
    await s.activar();
    await s.arrancar();
    const r = await s.resultado();
    assert.notEqual(r.intento.estado, "comprobado");
    assert.match(await texto(s), /anterior/);
    assert.match(await texto(s, "prueba.cjs"), /saluda/);
    assert.notEqual(r.recibo.criterios[0].estado, "pasó");
  },
);

linux(
  "YOLO asistido · sin procedimiento la propuesta espera sin escribirse",
  async (t) => {
    const s = await ejemplo(t, { procedimientos: null });
    await s.activar();
    await s.arrancar();
    const { intento, recibo } = await s.resultado();
    assert.equal(intento.estado, "aislado_pendiente", intento.detalle);
    assert.equal(recibo.criterios[0].estado, "pendiente");
    assert.match(await texto(s), /anterior/);
  },
);

linux(
  "YOLO asistido · cambio compatible mientras corre la primera prueba obliga a comprobar la combinación",
  async (t) => {
    const antiguo = "// primero\n// otra línea\nmodule.exports = 'anterior';\n";
    const s = await ejemplo(t, {
      configurar: (repo) => writeFile(join(repo, "saludo.js"), antiguo),
      pruebaJS:
        "require('node:test')('saluda',async()=>{await new Promise(r=>setTimeout(r,850));require('node:assert/strict').equal(require('./saludo.js'),'hola')});\n",
    });
    await s.activar();
    const { intento: i } = await s.arrancar();
    const d = ".git/filum-ejecuciones/" + i.id + "/";
    for (let k = 0; k < 220; k++) {
      if (await texto(s, d + "aislada/saludo.js").catch(() => "")) break;
      await pausa(35);
    }
    assert.equal(await texto(s), antiguo);
    const humano = antiguo.replace("primero", "ajuste manual");
    await writeFile(join(s.repo, "saludo.js"), humano);
    const r = await s.resultado();
    assert.equal(r.intento.estado, "comprobado", r.intento.detalle);
    assert.equal(await texto(s), humano.replace("anterior", "hola"));
    assert.equal(JSON.parse(await texto(s, d + "aislamiento.json")).pasadas, 2);
  },
);

linux(
  "YOLO asistido · conflicto, cambio de rama y baja del modo detienen la aplicación",
  async (t) => {
    for (const tipo of ["conflicto", "rama", "desactivar"]) {
      const s = await ejemplo(t, {
        antesDeResponder: async (p) => {
          if (tipo === "conflicto")
            await writeFile(
              join(p.repo, "saludo.js"),
              "module.exports = 'mío';\n",
            );
          if (tipo === "rama") git(p.repo, "switch", "-qc", "otra");
          if (tipo === "desactivar") await modo(p.url, "controlado");
        },
      });
      await s.activar();
      const inicio = await s.arrancar();
      if (tipo === "rama") {
        const f =
          ".git/filum-ejecuciones/" + inicio.intento.id + "/recibo.json";
        for (let k = 0; k < 160; k++) {
          if (await texto(s, f).catch(() => "")) break;
          await pausa(50);
        }
        assert.notEqual(JSON.parse(await texto(s, f)).estado, "comprobado");
      } else {
        assert.notEqual((await s.resultado()).intento.estado, "comprobado");
      }
      assert.match(await texto(s), tipo === "conflicto" ? /mío/ : /anterior/);
    }
  },
);

for (const movil of [false, true])
  linux(
    "YOLO asistido · cambio visible y revocación al reabrir · " +
      (movil ? "tacto" : "teclado"),
    async (t) => {
      const s = await ejemplo(t, {
        opciones: movil
          ? {
              viewport: { width: 390, height: 850 },
              hasTouch: true,
              isMobile: true,
              reducedMotion: "reduce",
            }
          : {},
      });
      const { p } = s;
      const ver = p.locator("#configuracion");
      const abrir = async (boton) =>
        movil ? boton.tap() : boton.press("Enter");
      await abrir(ver);
      const ajustes = p.locator("#ajustes");
      await abrir(ajustes.getByRole("button", { name: "Permisos" }));
      const activar = ajustes.getByRole("button", { name: /YOLO asistido/ });
      const grupo = ajustes.getByRole("region", { name: "Autonomía" });
      assert.equal(await grupo.getByRole("checkbox").count(), 0);
      assert.equal(await activar.getAttribute("aria-pressed"), "false");
      await grupo
        .getByText(/por tu cuenta y riesgo/i)
        .waitFor({ timeout: 2000 });
      const envios = [];
      p.on("request", (r) => {
        if (r.url().endsWith("/api/agentes/autonomia"))
          envios.push(r.postDataJSON().modo);
      });
      const carpeta = process.env.FILUM_CAPTURAS_AUTONOMIA;
      if (carpeta)
        await p.screenshot({
          path: join(carpeta, movil ? "asistido-movil.png" : "asistido.png"),
        });
      const posicion = () =>
        activar.evaluate((b) => [
          b.offsetTop,
          b.offsetLeft,
          b.offsetWidth,
          b.offsetHeight,
        ]);
      const sitio = await posicion();
      const { promise: pendiente, resolve: continuar } =
        Promise.withResolvers();
      await p.route("**/api/agentes/autonomia", async (ruta) => {
        await pendiente;
        await ruta.continue();
      });
      await abrir(activar);
      try {
        await grupo.locator('[aria-busy="true"]').waitFor();
        if (!movil) {
          assert.ok(
            await activar.evaluate((b) => document.activeElement === b),
          );
          await p.keyboard.press("Enter");
        }
      } finally {
        continuar();
      }
      await ajustes.getByText(/YOLO asistido activo solo/).waitFor();
      assert.equal(await activar.getAttribute("aria-pressed"), "true");
      assert.deepEqual(await posicion(), sitio);
      if (!movil)
        assert.ok(await activar.evaluate((b) => document.activeElement === b));
      assert.equal(await grupo.getByRole("checkbox").count(), 0);
      assert.deepEqual(envios, ["asistido"]);
      if (movil) {
        await abrir(grupo.getByRole("button", { name: /Controlado/ }));
        await ajustes.getByText(/Controlado activado/).waitFor();
        await abrir(activar);
        await ajustes.getByText(/YOLO asistido activo solo/).waitFor();
        assert.deepEqual(envios, ["asistido", "controlado", "asistido"]);
      }
      assert.ok(await ajustes.evaluate((e) => e.scrollWidth <= e.clientWidth));
      await abrir(
        ajustes.getByRole("button", { name: "Cerrar configuración" }),
      );
      const testigo = p.locator("#modoActivo");
      await testigo.waitFor();
      assert.equal(await testigo.innerText(), "YOLO asistido");
      if (carpeta)
        await p.screenshot({
          path: join(carpeta, movil ? "activo-movil.png" : "activo.png"),
        });
      if (!movil) {
        const boton = p.getByRole("button", { name: /Ejecutar r1 en/ });
        await boton.waitFor();
        await abrir(boton);
        const final = await s.resultado();
        assert.equal(final.intento.modo, "asistido");
        assert.equal(final.intento.estado, "comprobado", final.intento.detalle);
      }
      await s.guardar();
      const portable = JSON.parse(await readFile(s.archivo, "utf8"));
      assert.equal(portable.autonomia, undefined);
      assert.equal(portable.modo, undefined);
      await p.reload();
      await p.getByText(/Pizarra MCP · taller.filum/).waitFor();
      await testigo.waitFor({ state: "hidden" });
      assert.equal(
        (await (await fetch(s.url + "/api/agentes")).json()).modo,
        "controlado",
      );
    },
  );
linux("YOLO asistido · el MCP conserva sus permisos controlados", async (t) => {
  const s = await ejemplo(t);
  await s.activar();
  await assert.rejects(
    s.call("iniciar_ejecucion", { ...s.q, modo: "asistido" }),
    /controlado/,
  );
  assert.equal(s.peticiones.length, 0);
  const { intento } = JSON.parse(await s.call("iniciar_ejecucion", s.q));
  assert.equal(intento.modo, "controlado");
  assert.equal(intento.estado, "esperando_parche");
});
linux(
  "YOLO asistido · cancelar durante la prueba impide publicar el cambio",
  async (t) => {
    const s = await ejemplo(t, {
      pruebaJS:
        "require('node:test')('lenta',async()=>{await new Promise(r=>setTimeout(r,30000))});\n",
    });
    await s.activar();
    const { intento } = await s.arrancar();
    const log = ".git/filum-ejecuciones/" + intento.id + "/K1.log";
    for (let i = 0; i < 180; i++) {
      if (
        await texto(s, log).then(
          () => true,
          () => false,
        )
      )
        break;
      await pausa(40);
    }
    await texto(s, log);
    const estado = await (await fetch(s.url + "/api/agentes")).json();
    await s.control({ accion: "detener", id: estado.operaciones[0].id });
    const r = await s.resultado();
    assert.match(r.intento.detalle, /cancel/);
    assert.notEqual(r.recibo.criterios[0].estado, "pasó");
    assert.match(await texto(s), /anterior/);
  },
);
