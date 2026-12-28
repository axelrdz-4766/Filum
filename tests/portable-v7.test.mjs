import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, git, proyecto } from "./ayudas.mjs";

const huella = s => createHash("sha256").update(s).digest("hex");
const ordenar = v => !v || typeof v !== "object" ? v : Array.isArray(v) ? v.map(ordenar) :
    Object.fromEntries(Object.keys(v).sort().map(k => [k,ordenar(v[k])]));
const contenido = {cambio:"Saludar", conservar:"Idioma", criterios:["Dice hola"], preguntas:[], fase:"P", etapa:"E", motivo:""};
const origenes = [{nivel:"accion:leer", elemento:"p", tipo:"accion", nombre:"Leer", hoy:"Lee", fuentes:[], salidas:[]}];
const sello = huella(JSON.stringify(ordenar({contrato:"C", revision:1, peticion_original:"Saludar", origenes, acuerdo:contenido}),null,2)+"\n");
const contrato = {id:"C", peticion:"Saludar", revisiones:[{numero:1, contenido, origenes, sello}], operaciones:{C:1}};
const probado = {rama:"main",commit:null};
const recibo = {intento:crypto.randomUUID(),contrato:"C",revision:1,sello,partida:probado,probado,arbol:null,estado:"probado",
    criterios:[{id:"K1", criterio:"Dice hola", procedimiento:["prueba"], estado:"pasó", detalle:"hola"}],artefactos:{}};
const ficha = {id:"leer", nombre:"Leer", subacciones:[]};
const mapa = {version:"v", acciones:{leer:ficha}, raices:["leer"]};
const post = (url, op, nombre, datos={}) => fetch(url+"/api/documentos/"+op,{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({rama:"main", nombre,...datos})});
async function ok(resp) {const texto=await resp.text(); assert.equal(resp.status,200,texto); return JSON.parse(texto);}

test("v1 a v6 · sólo Guardar convierte a v7 y un clon recupera la revisión y el recibo", async t=>{
    const repo=await proyecto(t);
    const {url}=await abrir(t,repo,"/");
    const esperados=new Map();
    for(let formato=1;formato<=6;formato++){
        const nombre=formato+".filum", archivo=join(repo,nombre);
        const doc={id:"id"+formato, formato,pasos:[],conexiones:[],...(formato>=3&&{mapa}),
            ...(formato>=5&&{contratos:[contrato]}), ...(formato>=6&&{ejecuciones:[recibo]})};
        const base=JSON.stringify(doc);
        await writeFile(archivo,base);
        const anterior=await ok(await post(url,"abrir",nombre));
        assert.equal(await readFile(archivo,"utf8"),base);
        const {documento}=await ok(await post(url,"guardar",nombre,anterior));
        assert.deepEqual(documento,{...doc,formato:7});
        esperados.set(nombre,documento);
    }
    git(repo,"add","*.filum");git(repo,"commit","-qm","Diseños");
    const clon=repo+"-clon";git(repo,"clone","-q",repo,clon);
    const otro=await abrir(t,clon,"/");
    for (const [nombre,esperado] of esperados)
        assert.deepEqual((await ok(await post(otro.url,"abrir",nombre))).documento,esperado);
});

test("las extensiones de una propuesta no pueden sobrescribir un dibujo válido con datos inválidos", async t=>{
    const repo=await proyecto(t), {url}=await abrir(t,repo,"/");
    const nombre="d.filum", vacio={pasos:[], conexiones:[]};
    const lenguaje={huella:huella(JSON.stringify(ordenar(ficha))),textos:{accion:{nombre:"Leer los datos"}}};
    const documento={formato:7,id:"doc",...vacio,mapa:{...mapa,acciones:{leer:{...ficha,lenguaje}}},
        disenos:{leer:{version:"v",antes:vacio,despues:{pasos:[{id:"n",nombre:"Nuevo",tipo:"accion",x:0,y:0}],conexiones:[]}}}};
    const {base,documento:original}=await ok(await post(url,"guardar",nombre,{documento}));
    assert.equal(original.mapa.acciones.leer.lenguaje.revisar,undefined);
    for(const mutar of [
        d=>d.formato=6,
        d=>d.mapa.acciones.leer.lenguaje.textos["paso:fantasma"]={nombre:"Inexistente"},
        d=>d.mapa.acciones.leer.lenguaje.textos.accion.otro=true,
        d=>d.disenos.leer.despues.pasos[0].fuente="../fuera",
        d=>d.disenos.leer.despues.conexiones.push({id:"c",desde:"n",hasta:"ausente",etiqueta:"X"}),
        d=>d.contratos=[{...contrato,revisiones:[{numero:1,origenes,contenido:{...contenido,impacto:[{ruta:"/tmp/secret",uso:"modificar",razon:"X"}]}}]}],
        d=>d.contratos=[{...contrato,revisiones:[{numero:1,origenes,sello,contenido:{...contenido,impacto:[{ruta:"a",uso:"modificar",razon:"X"}]}}]}],
    ]){
        const copia=structuredClone(original);mutar(copia);
        const r=await post(url,"guardar",nombre,{base,documento:copia});
        assert.ok([400,422].includes(r.status),await r.text());
        assert.equal(await readFile(join(repo,nombre),"utf8"),base);
    }
});
