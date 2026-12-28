// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { ejemplo } from "./autonomia-ayudas.mjs";
import { saludo, prueba, taller } from "./entrega-ayudas.mjs";
const raiz = (s) => join(s.repo, ".git/filum-ejecuciones");
const leer = async (s, id, n) =>
  JSON.parse(await readFile(join(raiz(s), id, n + ".json"), "utf8"));
const registros = async (s) =>
  Promise.all(
    (await readdir(raiz(s)))
      .filter((n) => n.length === 36)
      .map((n) => leer(s, n, "intento")),
  );
const archivo = (s) => readFile(join(s.repo, "saludo.js"), "utf8");
const mal = { ...saludo, despues: "mal" };
const original = "module.exports = 'anterior';\n";

// Inspeccionar el reintento mientras está en curso, incluso si el primero
// necesita varios segundos para comprobar el parche y guardar el resultado.
function retenerSegundaPeticion(t) {
  const entrada = Promise.withResolvers();
  const salida = Promise.withResolvers();
  t.after(salida.resolve);
  return {
    recibir(_, n) {
      if (n !== 2) return;
      entrada.resolve();
      return salida.promise;
    },
    async esperar() {
      const limite = setTimeout(
        () => entrada.reject(new Error("No llegó la segunda petición al agente")),
        60_000,
      );
      try {
        await entrada.promise;
      } finally {
        clearTimeout(limite);
      }
    },
    continuar: salida.resolve,
  };
}

async function inicio(s, m = "directo") {
  await s.activar(m, { correcciones: 2 });
  return (await s.arrancar(m)).intento;
}
const modos =
  process.platform === "linux" ? ["asistido", "directo"] : ["directo"];
for (const m of modos)
  test(
    "Correcciones · primer fallo y recuperación con el mismo acuerdo · " + m,
    async (t) => {
      const antes = [];
      const segunda = retenerSegundaPeticion(t);
      const s = await ejemplo(t, {
        contenido: { criterios: ["Saluda", "Deja intacto el número"] },
        procedimientos: {
          K1: prueba,
          K2: [...prueba.slice(0, -1), "numero.cjs"],
        },
        configurar: (repo) =>
          writeFile(
            join(repo, "numero.cjs"),
            "require('node:test')('testigo',()=>require('node:assert/strict').equal(2+2,4));\n",
          ),
        propuesta: (_, n) => ({
          cambios: [
            n === 1
              ? mal
              : { ...saludo, antes: m === "asistido" ? "anterior" : "mal" },
          ],
        }),
        antesDeResponder: async (x, n) => {
          const i = (await registros(x)).find((a) => a.estado === "codex");
          const cuota = await leer(x, i.serie.inicio, "presupuesto");
          antes.push([
            i.serie.numero,
            cuota.llamadas,
            cuota.limite,
            cuota.vence_ms >= Date.now(),
            cuota.intento === i.id,
          ]);
          await segunda.recibir(x, n);
        },
      });
      const i = await inicio(s, m);
      assert.equal(i.serie.limite, 3);
      assert.equal(i.serie.numero, 1);
      await segunda.esperar();
      assert.equal(s.peticiones.length, 2);
      const otro = (await s.arrancar(m)).intento;
      assert.notEqual(otro.id, i.id);
      assert.equal(otro.serie.numero, 2);
      assert.equal(
        (await s.arrancar(m, { reintentar: i.id })).intento.id,
        otro.id,
      );
      segunda.continuar();
      const r = await s.resultado();
      assert.equal(r.intento.estado, "comprobado", r.intento.detalle);
      assert.equal(r.intento.id, otro.id);
      const reservas = await Promise.all(
        [1, 2].map((n) => leer(s, i.id, "presupuesto." + n)),
      );
      assert.deepEqual(
        reservas.map((x) => x.intento),
        [i.id, otro.id],
      );
      assert.equal(reservas[0].vence_ms, reservas[1].vence_ms);
      assert.equal(reservas[0].sello, i.sello);
      assert.equal(reservas[1].sello, i.sello);
      assert.equal(reservas[0].base === reservas[1].base, m === "asistido");
      assert.equal(r.intento.sello, i.sello);
      assert.deepEqual(antes, [
        [1, 1, 8, true, true],
        [2, 2, 8, true, true],
      ]);
      assert.equal((await registros(s)).length, 2);
      assert.deepEqual(
        (await leer(s, i.id, "recibo")).criterios.map((x) => x.estado),
        ["falló", "pasó"],
      );
      assert.deepEqual(
        r.recibo.criterios.map((x) => x.estado),
        ["pasó", "pasó"],
      );
      assert.equal(
        (await leer(s, i.id, "primer-envio")).cambios[0].despues,
        "mal",
      );
      assert.equal(
        (await leer(s, otro.id, "primer-envio")).cambios[0].despues,
        "hola",
      );
      assert.equal(await leer(s, otro.id, "anterior"), i.id);
      assert.equal(r.recibo.captura.anterior, i.id);
      const contrato = await leer(s, otro.id, "encargo");
      assert.equal(contrato.correccion.anterior, i.id);
      assert.deepEqual(contrato.correccion.fallaron, ["K1"]);
      assert.equal(await archivo(s), "module.exports = 'hola';\n");
      assert.equal(s.peticiones.length, 2);
      assert.match(JSON.stringify(s.peticiones[1]), /correccion/);
    },
  );
for (const m of modos)
  test(
    "Correcciones · agotar tres intentos y mantener las tres evidencias · " + m,
    async (t) => {
      const s = await ejemplo(t, {
        propuesta: (_, n) => ({
          cambios: [
            {
              ...saludo,
              antes: m === "asistido" || n === 1 ? "anterior" : "mal" + (n - 1),
              despues: "mal" + n,
            },
          ],
        }),
      });
      await inicio(s, m);
      const r = await s.resultado();
      assert.equal(
        r.intento.estado,
        m === "asistido" ? "aislado_fallido" : "pruebas_fallidas",
        r.intento.detalle,
      );
      assert.equal(r.intento.serie.numero, 3);
      assert.match(r.intento.detalle, /límite/i);
      assert.equal(s.peticiones.length, 3);
      assert.equal(
        await archivo(s),
        m === "asistido" ? original : "module.exports = 'mal3';\n",
      );
      const todos = await registros(s);
      assert.equal(todos.length, 3);
      for (const i of todos) {
        assert.equal(i.corrigiendo, false);
        assert.equal(
          (await leer(s, i.id, "recibo")).criterios[0].estado,
          "falló",
        );
        assert.equal(
          (await leer(s, i.id, "primer-envio")).cambios[0].despues,
          "mal" + i.serie.numero,
        );
      }
    },
  );
test("Correcciones · el presupuesto de llamadas es de toda la serie", async (t) => {
  const s = await ejemplo(t, {
    maxLlamadas: 1,
    propuesta: () => ({ cambios: [mal] }),
  });
  const i = await inicio(s);
  const r = await s.resultado();
  assert.equal(s.peticiones.length, 1);
  assert.equal((await registros(s)).length, 1);
  assert.equal((await leer(s, i.id, "presupuesto")).llamadas, 1);
  assert.match(r.intento.detalle, /llamadas/i);
});
for (const [motivo, opciones] of [
  ["comando inexistente", { procedimientos: { K1: ["comando-inexistente"] } }],
  ["dependencia ausente", { pruebaJS: "require('paquete-que-no-existe')\n" }],
  ["pregunta pendiente", { propuesta: () => ({ cambios: [], pregunta: "¿Cambiar la regla?" }) }],
  ["entrega inválida", { propuesta: () => ({ clave_invalida: false }) }],
  ["sin procedimiento", { procedimientos: null }],
]) {
  test("Correcciones · sin reintento automático · " + motivo, async (t) => {
    const s = await ejemplo(t, opciones);
    await inicio(s);
    const r = await s.resultado();
    assert.notEqual(r.intento.estado, "comprobado");
    assert.equal(s.peticiones.length, 1, r.intento.detalle);
    assert.equal((await registros(s)).length, 1);
  });
}
test("Correcciones · detener la segunda petición no pierde el primer fallo ni lanza una tercera", async (t) => {
  const segunda = retenerSegundaPeticion(t);
  const s = await ejemplo(t, {
    propuesta: () => ({ cambios: [mal] }),
    antesDeResponder: segunda.recibir,
  });
  const i = await inicio(s);
  await segunda.esperar();
  assert.equal(s.peticiones.length, 2);
  await s.control({ accion: "detener", id: i.operacion });
  segunda.continuar();
  const r = await s.resultado();
  assert.equal(r.intento.serie.numero, 2);
  assert.equal((await leer(s, i.id, "recibo")).criterios[0].estado, "falló");
  assert.equal(s.peticiones.length, 2);
  assert.match(await archivo(s), /mal/);
});
test("Correcciones · el modo controlado no concede una cadena ni un cuarto intento automático", async (t) => {
  const s = await ejemplo(t, { propuesta: () => ({ cambios: [mal] }) });
  await assert.rejects(
    s.activar("directo", { correcciones: 3 }),
    /correccion/i,
  );
  await assert.rejects(
    s.activar("controlado", { correcciones: 2 }),
    /correccion/i,
  );
  await s.arrancar("controlado", { correcciones: 2 });
  const r = await s.resultado();
  assert.equal(r.intento.estado, "pruebas_fallidas");
  assert.equal(s.peticiones.length, 1);
});
test("El botón y MCP nunca mezclan un intento en curso con su recibo posterior", async (t) => {
  const s = await taller(t);
  const { intento } = JSON.parse(await s.call("iniciar_ejecucion", s.q));
  const ruta = join(raiz(s), intento.id, "intento.json");
  const previo = await readFile(ruta);
  const solicitud = {
    sesion: s.q.sesion,
    documento_id: s.q.documento_id,
    intento: intento.id,
  };
  await s.call("entregar_parche", {
    ...s.q,
    intento: intento.id,
    cambios: [mal],
  });
  const final = await readFile(ruta);
  const consultar = async () =>
    JSON.parse(await s.call("consultar_ejecucion", s.q));

  // Reproducir las dos lecturas a ambos lados de la publicación del recibo.
  await writeFile(ruta, previo);
  for (const vista of [await s.post("estado", s.q), await consultar()]) {
    assert.equal(vista.intento.estado, "esperando_parche");
    assert.equal(vista.recibo, null);
  }
  assert.deepEqual(await s.post("recibos", s.q), []);
  assert.deepEqual((await s.post("actividad", s.q)).recibos, []);
  for (const operacion of ["exportar", "contrastar"])
    await assert.rejects(
      s.post(operacion, solicitud),
      /aún no está disponible/,
    );

  await writeFile(ruta, final);
  for (const vista of [await s.post("estado", s.q), await consultar()]) {
    assert.equal(vista.intento.estado, "pruebas_fallidas");
    assert.equal(vista.recibo.estado, vista.intento.estado);
    assert.equal(vista.recibo.intento, intento.id);
    assert.equal(vista.recibo.criterios[0].estado, "falló");
  }
  assert.equal((await s.post("recibos", s.q)).length, 1);
  assert.equal((await s.post("actividad", s.q)).recibos.length, 1);
  assert.equal((await registros(s)).length, 1);
  const recibo = await leer(s, intento.id, "recibo");
  await writeFile(
    join(raiz(s), intento.id, "recibo.json"),
    JSON.stringify({ ...recibo, revision: recibo.revision + 1 }),
  );
  await assert.rejects(consultar(), /no corresponde/);
  await assert.rejects(s.post("recibos", s.q), /no corresponde/);
});
test("Correcciones · el botón muestra el contador y la pizarra conserva los dos resultados tras reabrir", async (t) => {
  const segunda = retenerSegundaPeticion(t);
  const s = await ejemplo(t, {
    antesDeResponder: segunda.recibir,
    propuesta: (_, n) => ({
      cambios: [n === 1 ? mal : { ...saludo, antes: "mal" }],
    }),
  });
  await s.p.locator("#configuracion").click();
  const panel = s.p.locator("#ajustes");
  await panel.getByRole("button", { name: "Permisos" }).click();
  await panel.getByRole("button", { name: /YOLO directo/ }).click();
  await panel.getByText(/YOLO directo activo solo/).waitFor();
  await panel.getByRole("button", { name: "Cerrar configuración" }).click();
  await s.p.getByRole("button", { name: /Ejecutar r1 en/ }).click();
  const seccion = s.p.getByRole("region", { name: "Ejecución del contrato" });
  await segunda.esperar();
  await seccion.getByText("Intento 2 de 3").waitFor();
  assert.equal(s.peticiones.length, 2);
  await seccion.getByText(/Intentos anteriores · 1/).waitFor();
  await seccion.getByRole("button", { name: "Detener ejecución" }).waitFor();
  if (process.env.FILUM_CAPTURAS_AUTONOMIA)
    await s.p.screenshot({
      path: join(process.env.FILUM_CAPTURAS_AUTONOMIA, "segundo.png"),
    });
  segunda.continuar();
  const r = await s.resultado();
  assert.equal(r.intento.estado, "comprobado");
  assert.equal(r.anteriores.length, 1);
  await s.guardar();
  await s.p.reload();
  await s.p.getByText(/Pizarra MCP · taller.filum/).waitFor();
  const d = JSON.parse(await readFile(s.archivo, "utf8"));
  assert.equal(d.ejecuciones.length, 2);
  assert.deepEqual(d.ejecuciones.map((r) => r.estado).sort(), [
    "comprobado",
    "pruebas_fallidas",
  ]);
  assert.equal(s.peticiones.length, 2);
});
test("Correcciones · la segunda entrega no puede reescribir la prueba y darla por buena", async (t) => {
  const s = await ejemplo(t, {
    propuesta: (_, n) => ({
      cambios:
        n === 1
          ? [mal]
          : [{ ruta: "prueba.cjs", antes: "hola", despues: "mal" }],
    }),
  });
  const i = await inicio(s);
  const r = await s.resultado();
  assert.equal(r.intento.estado, "fallo", r.intento.detalle);
  assert.equal(s.peticiones.length, 2);
  assert.equal(r.anteriores[0].intento, i.id);
  assert.equal(r.anteriores[0].criterios[0].estado, "falló");
  assert.equal(r.recibo.criterios[0].estado, "pendiente");
  assert.match(await readFile(join(s.repo, "prueba.cjs"), "utf8"), /hola/);
});
test("Correcciones · una lectura y una entrega agotan dos llamadas, sin tercer envío", async (t) => {
  const s = await ejemplo(t, {
    maxLlamadas: 2,
    propuesta: (_, n, b) => {
      if (n === 1) {
        const datos = JSON.parse(b.messages.at(-1).content.split("\n").at(-1));
        const f = datos.indice.find((x) => x.ruta === "saludo.js");
        return { leer: { ...f, desde: 1, hasta: 1 } };
      }
      return { cambios: [mal] };
    },
  });
  const i = await inicio(s);
  const r = await s.resultado();
  assert.equal(s.peticiones.length, 2);
  assert.equal(r.intento.id, i.id);
  assert.equal((await leer(s, i.id, "presupuesto")).llamadas, 2);
  assert.match(r.intento.detalle, /llamadas/);
});
