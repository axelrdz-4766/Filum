import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { guardar, paso, seleccionado, identidad } from "./contratos-ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

test("Rechazar una revisión queda en el historial y se recupera su paso al reabrir", async t => {
  const repo = await proyecto(t), archivo = join(repo, "historial.filum");
  await writeFile(archivo, JSON.stringify({id:"doc",formato:5,pasos:[paso],conexiones:[]}));
  const s = await abrir(t, archivo, "/"), p=s.pagina, call=await cliente(s.url);
  await p.locator("[data-paso=guardar]").click();
  await call("proponer_contrato",{...identidad(await seleccionado(call,"guardar")),operacion:"c1",contenido:{cambio:"Cambiar el saludo",conservar:"La despedida",fase:"Documento",etapa:"Saludo",criterios:["Dice hola"]}});
  await p.getByText("Administrar contrato",{exact:true}).click();
  await p.getByRole("button",{name:"Rechazar borrador"}).click();
  await guardar(p);
  assert.equal(JSON.parse(await readFile(archivo)).contratos[0].revisiones[0].rechazada,true);
  await p.reload();
  await p.getByRole("button",{name:"Historial",exact:true}).click();
  const panel=p.getByRole("dialog",{name:"Historial de cambios"});
  await panel.getByText("r1 · Rechazada").waitFor();
  await panel.getByRole("button",{name:"Ir a Guardar"}).click();
  await seleccionado(call,"guardar");
});
