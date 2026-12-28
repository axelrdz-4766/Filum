import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { classify, HARD_IGNORE_DIRS, MAX_CONFIG_BYTES, themeRoots } from './vendor/common.mjs';
import { extract, phpPages } from './vendor/extract.mjs';
import { applyGlobalUsings, createResolver } from './vendor/resolve.mjs';
import { resolveRoutes } from './vendor/routes.mjs';
import { javascript, llamadasJs, rutaLocal, rust } from './filum.mjs';

const FLOORPLAN_VERSION = '0.11.0';
const MAX_FUENTE = 2 * 1024 * 1024;
const MAX_GRAFO = 4 * 1024 * 1024;
const UTF8 = new TextDecoder('utf-8', { fatal: true });
const PRIVADOS = new Set(['.filum', '.ssh', '.aws', '.kube', '.docker', '.gnupg', '.claude', '.codex', '.vscode', 'secret', 'secrets', 'secretos', 'credentials', 'private', 'privado', 'privados']);
const GENERADOS = new Set(['dist', 'build', 'out', 'target', 'coverage', 'vendor', '.cache', 'generated', '__generated__']);
const CREDENCIALES = /^(?:\.env(?:rc|[.-].*)?|\.npmrc|\.pypirc|\.netrc|\.htpasswd|\.git-credentials|\.dockercfg|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|(?:credentials?|secrets?|secretos?|passwords?|service[-_]account|private[-_]key|client[-_]secret|api[-_]key)(?:[._-].*)?)$|\.(?:pem|key|p12|pfx|jks|kdbx|tfstate(?:\.backup)?|tfvars|mobileprovision)$/i;
const RUTA_PRIVADA = /(?:^|[._-])(?:local|private|privado)(?:[._-]|$)|\.filum$|~$/i;
const JS = new Set(['typescript', 'javascript']);
const METODO = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|TRACE|CONNECT|ANY|CALL)$/;
const SIMBOLO = /^[\p{L}_$][\p{L}\p{N}_$:.\-]{0,159}$/u;
const TIPOS_CONFIG = /(?:\.jsonc?$|(?:^|\/)(?:Package\.swift|go\.mod)$)/i;

function excluido(ruta) {
  const partes = ruta.toLowerCase().split('/');
  const nombre = partes.at(-1);
  return !ruta || ruta.includes('\\') || /[\u0000-\u001f\u007f]/.test(ruta) ||
    partes.some(p => !p || p === '.' || p === '..' || PRIVADOS.has(p) || HARD_IGNORE_DIRS.has(p) || GENERADOS.has(p)) ||
    ['floorplan', 'show-code'].includes(partes[0]) || CREDENCIALES.test(nombre) || RUTA_PRIVADA.test(nombre) ||
    ['generated', 'lock', 'log'].includes(classify(ruta, 0).category);
}

function abrirRegular(raiz, relativa) {
  const partes = relativa.split('/');
  let absoluta = raiz;
  for (const parte of partes.slice(0, -1)) {
    absoluta = path.join(absoluta, parte);
    if (!fs.lstatSync(absoluta).isDirectory()) return null;
  }
  absoluta = path.join(absoluta, partes.at(-1));
  const anterior = fs.lstatSync(absoluta);
  // Windows puede presentar la misma raíz con o sin el prefijo de ruta extendida.
  if (!anterior.isFile() ||
      path.toNamespacedPath(fs.realpathSync.native(absoluta)) !== path.toNamespacedPath(absoluta)) return null;
  const fd = fs.openSync(absoluta, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  const stat = fs.fstatSync(fd);
  if (!stat.isFile() || stat.dev !== anterior.dev || stat.ino !== anterior.ino) {
    fs.closeSync(fd);
    return null;
  }
  return { fd, stat };
}

function leer(archivo, recibir) {
  const { fd, stat } = archivo;
  const bloque = Buffer.allocUnsafe(64 * 1024);
  for (let quedan = stat.size; quedan > 0;) {
    const n = fs.readSync(fd, bloque, 0, Math.min(quedan, bloque.length), null);
    if (!n) throw new Error('Lectura incompleta');
    recibir(bloque.subarray(0, n));
    quedan -= n;
  }
  const actual = fs.fstatSync(fd);
  if (actual.size !== stat.size || actual.mtimeMs !== stat.mtimeMs || actual.ctimeMs !== stat.ctimeMs) {
    throw new Error('Cambio durante la lectura');
  }
}

function anotarPruebas(archivo, fuente) {
  const selectores = [...new Set([...fuente.matchAll(/["'`](#[\w-]+|\.[a-z][\w-]*)(?=["'`\s[.])/gi)].map(m => m[1]))];
  const casos = [];
  for (const [i, linea] of fuente.split('\n').entries()) {
    const m = linea.match(/^\s*(?:test|it)\s*\(\s*["'`]([^"'`]{3,240})["'`]/);
    if (m) casos.push({ nombre: m[1], linea: i + 1, comprobaciones: [] });
    const caso = casos.at(-1);
    const igualdad = linea.match(/assert\.(?:strictEqual|equal)\(\s*([\w$.]+)\s*,\s*(\d+)\s*\)/);
    if (caso && igualdad && caso.comprobaciones.length < 12) {
      caso.comprobaciones.push({ campo: igualdad[1], esperado: Number(igualdad[2]), linea: i + 1 });
    }
  }
  if (casos.length) archivo.pruebas = { casos: casos.slice(0, 100), selectores: selectores.slice(0, 128) };
}

function reconocerArchivo(repo, ruta, base, formatoGit, temas, omitidos, puntual = false) {
  let abierto;
  try {
    abierto = abrirRegular(repo, ruta);
    if (!abierto) {
      omitidos.no_regulares++;
      return null;
    }
    const { stat } = abierto;
    const tipo = classify(ruta, stat.size, { themes: temas });
    if (puntual && (stat.size > MAX_FUENTE || tipo.category !== 'code')) return null;
    const contenido = stat.size <= MAX_FUENTE && (tipo.category === 'code' || TIPOS_CONFIG.test(ruta)) ? Buffer.allocUnsafe(stat.size) : null;
    const sha = createHash('sha256');
    const comparacion = base ? createHash(formatoGit).update(`blob ${stat.size}\0`) : null;
    let offset = 0;
    leer(abierto, bloque => {
      sha.update(bloque);
      comparacion?.update(bloque);
      if (contenido) offset += bloque.copy(contenido, offset);
    });
    const modo = stat.mode & 0o100 ? '100755' : '100644';
    const local = !base || base[0] !== modo || base[1] !== comparacion.digest('hex');
    const archivo = { ruta, huella: sha.digest('hex'), local, simbolos: [], lenguaje: tipo.lang };
    const datos = { path: ruta, ...tipo, repo: '.' };
    if (stat.size > MAX_FUENTE) {
      archivo.analisis = 'grande';
      omitidos.grandes++;
      return { archivo, datos };
    }
    if (!contenido) {
      archivo.analisis = 'solo_huella';
      return { archivo, datos };
    }
    let fuente;
    try {
      if (contenido.includes(0)) throw new Error('Binario');
      fuente = UTF8.decode(contenido);
    } catch {
      archivo.analisis = 'binario';
      omitidos.binarios++;
      return { archivo, datos };
    }
    // Firmas observables que permiten encontrar otra prueba del mismo gesto.
    if (/(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\./i.test(ruta)) {
      anotarPruebas(archivo, fuente);
    }
    const config = stat.size <= MAX_CONFIG_BYTES && TIPOS_CONFIG.test(ruta) ? fuente : undefined;
    if (tipo.category !== 'code') {
      archivo.analisis = 'solo_huella';
      return { archivo, datos, config };
    }
    try {
      let caracteristicas = extract(fuente, tipo.lang, ruta);
      if (tipo.lang === 'rust') {
        const axum = caracteristicas.imports.some(({ spec }) => spec === 'axum' || spec.startsWith('axum::')) || /\baxum::/.test(fuente);
        caracteristicas = rust(fuente, caracteristicas, axum);
      }
      archivo.simbolos = (caracteristicas.symbols ?? []).filter(s => SIMBOLO.test(s.name)).map(({ name, kind, line }) => ({ nombre: name, tipo: kind, linea: line }));
      const js = JS.has(tipo.lang) ? javascript(fuente, caracteristicas.imports ?? []) : null;
      // Un archivo con casos de node:test puede llamarse de cualquier forma.
      // La importación identifica una pista. No ejecutamos el código al mapear.
      if (js && caracteristicas.imports?.some(i => i.spec === 'node:test')) {
        if (!archivo.pruebas) anotarPruebas(archivo, fuente);
        if (archivo.pruebas) archivo.pruebas.ejecutor = 'node:test';
      }
      return { archivo, datos: { ...datos, ...caracteristicas }, config, js };
    } catch {
      omitidos.extraccion++;
      archivo.analisis = 'sin_extraccion';
      return { archivo, datos, config };
    }
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') omitidos.ausentes++;
    else omitidos.ilegibles++;
    return null;
  } finally {
    if (abierto) fs.closeSync(abierto.fd);
  }
}

const llave = (...valores) => JSON.stringify(valores);
const claveRuta = (archivo, metodo, ruta) => llave(archivo, metodo, ruta);

function pistasDeGrafo(repo, archivos, rutas, conexiones) {
  const origen = 'floorplan/graph.json';
  let abierto;
  try {
    abierto = abrirRegular(repo, origen);
    if (!abierto || abierto.stat.size > MAX_GRAFO) return { origen, estado: 'omitido' };
    const contenido = Buffer.allocUnsafe(abierto.stat.size);
    let offset = 0;
    leer(abierto, bloque => { offset += bloque.copy(contenido, offset); });
    const grafo = JSON.parse(UTF8.decode(contenido));
    if (grafo?.schema !== 'floorplan/graph@1') return { origen, estado: 'incompatible' };
    const archivosVigentes = new Set(archivos.map(a => a.ruta));
    const rutasVigentes = new Set(rutas.map(r => claveRuta(r.archivo, r.metodo, r.ruta)));
    const conexionesVigentes = new Set(conexiones.map(c => llave(c.desde, c.hasta, c.tipo)));
    const lista = datos => Array.isArray(datos) ? datos : [];
    const pistasArchivos = lista(grafo.files).filter(f => archivosVigentes.has(f?.p)).map(f => f.p);
    const pistasRutas = lista(grafo.routes)
      .filter(r => rutasVigentes.has(claveRuta(r?.f, r?.m, r?.p)))
      .map(r => ({ archivo: r.f, metodo: r.m, ruta: r.p }));
    const pistasConexiones = lista(grafo.links)
      .filter(c => typeof c?.a === 'string' && c.a.startsWith('f:') && typeof c.b === 'string' && c.b.startsWith('f:'))
      .map(c => ({ desde: c.a.slice(2), hasta: c.b.slice(2), tipo: c.k }))
      .filter(c => conexionesVigentes.has(llave(c.desde, c.hasta, c.tipo)));
    const porRuta = new Map(archivos.map(f => [f.ruta, f]));
    const originales = new Map(lista(grafo.files).map(f => [f?.p, f]));
    function paso(ref) {
      if (typeof ref !== 'string') return { pendiente: true };
      if (ref.startsWith('f:') && porRuta.has(ref.slice(2))) return { archivo: ref.slice(2) };
      if (/^r:\d+$/.test(ref)) {
        const r = lista(grafo.routes)[Number(ref.slice(2))];
        if (r && rutasVigentes.has(claveRuta(r.f, r.m, r.p))) return { archivo: r.f, metodo: r.m, ruta: r.p };
      }
      const posicion = /^s:(.+)#(\d+)$/.exec(ref);
      if (posicion) {
        const [, archivo, indice] = posicion;
        const nombre = originales.get(archivo)?.s?.[Number(indice)]?.[0];
        const simbolo = porRuta.get(archivo)?.simbolos.find(s => s.nombre === nombre);
        if (simbolo) return { archivo, simbolo: simbolo.nombre, linea: simbolo.linea };
      }
      if (ref.startsWith('n:')) {
        const componentes = pistasArchivos.filter(r => originales.get(r)?.n === ref.slice(2));
        if (componentes.length) return { componentes };
      }
      return { pendiente: true };
    }
    const recorridos = lista(grafo.flows).map(f => ({
      titulo: String(f?.title ?? '').slice(0,180),
      pasos: lista(f?.steps).map(s => paso(s?.ref)),
    })).filter(f => f.pasos.some(p => !p.pendiente));
    return { origen, estado: 'contrastado', archivos: [...new Set(pistasArchivos)].sort(), rutas: pistasRutas, conexiones: pistasConexiones, recorridos };
  } catch (error) {
    return { origen, estado: error.code === 'ENOENT' ? 'ausente' : 'omitido' };
  } finally {
    if (abierto) fs.closeSync(abierto.fd);
  }
}

function relaciones(entradas, repo, omitidos) {
  const archivos = new Map(entradas.map(e => [e.archivo.ruta, e]));
  const datos = entradas.map(e => e.datos);
  const fuente = ruta => archivos.get(ruta)?.config;
  const conexiones = new Map();
  const conectar = (desde, hasta, tipo, linea, detalle = {}) => {
    if (!archivos.has(desde) || !archivos.has(hasta) || desde === hasta) return;
    const clave = llave(desde, hasta, tipo, detalle.metodo, detalle.ruta);
    if (!conexiones.has(clave)) conexiones.set(clave, { desde, hasta, tipo, linea, ...detalle });
  };
  let resolver;
  try {
    applyGlobalUsings(datos);
    resolver = createResolver(repo, datos, fuente);
  } catch {
    omitidos.extraccion++;
  }
  for (const { datos: f } of entradas) {
    for (const imp of f.imports ?? []) {
      try {
        const enlace = resolver?.(f, imp);
        imp.files = enlace?.files ?? (enlace?.file ? [enlace.file] : []);
        for (const destino of imp.files) conectar(f.path, destino, 'import', imp.line);
      } catch {
        omitidos.extraccion++;
      }
    }
  }
  phpPages(datos);
  const reconocidas = new Map();
  for (const r of resolveRoutes(datos)) {
    const metodo = String(r.method).toUpperCase();
    const ruta = rutaLocal(r.path);
    if (!METODO.test(metodo) || !ruta || !archivos.has(r.file)) continue;
    const manejador = SIMBOLO.test(r.handler ?? '') ? r.handler : null;
    const handler = manejador?.split('::').at(-1);
    const archivoOrigen = archivos.get(r.file);
    const modulo = manejador?.includes('::') ? manejador.split('::').at(-2) : null;
    const posibles = (archivoOrigen.datos.imports ?? []).flatMap(imp => imp.files ?? []);
    const fuente = modulo ? posibles.find(p => p.endsWith(`/${modulo}.rs`) || p.endsWith(`/${modulo}/mod.rs`)) : r.file;
    const simbolo = archivos.get(fuente)?.archivo.simbolos.find(s => s.nombre === handler);
    const ancla = simbolo && { ruta: fuente, simbolo: handler, linea: simbolo.linea };
    const salida = { archivo: r.file, metodo, ruta, linea: r.line, manejador, ...(ancla && { fuente_manejador: ancla }) };
    reconocidas.set(claveRuta(r.file, metodo, ruta), salida);
    if (ancla) conectar(r.file, fuente, 'manejador', r.line, { metodo, ruta });
  }
  const rutas = [...reconocidas.values()];
  const porUrl = new Map();
  for (const r of rutas) {
    const clave = llave(r.metodo, r.ruta);
    if (!porUrl.has(clave)) porUrl.set(clave, []);
    porUrl.get(clave).push(r);
  }
  for (const { datos: f, js } of entradas) {
    const nombres = new Map();
    if (js) for (const imp of f.imports ?? []) {
      for (const desde of imp.files ?? []) {
        const wrappers = archivos.get(desde)?.js?.wrappers;
        for (const [local, original] of Object.entries(imp.locals ?? {})) {
          if (wrappers?.has(original)) nombres.set(local, wrappers.get(original));
        }
      }
    }
    const llamadas = js ? llamadasJs(js, nombres) : [];
    // Las llamadas con evidencia léxica sustituyen las conjeturas de Floorplan en la misma URL.
    const verificadas = new Set(llamadas.map(c => c.path));
    for (const c of f.calls ?? []) if (!verificadas.has(c.path)) llamadas.push(c);
    for (const c of llamadas) {
      const candidatas = porUrl.get(llave(c.method || 'GET', c.path)) ?? porUrl.get(llave('ANY', c.path)) ?? [];
      if (candidatas.length === 1) {
        const r = candidatas[0];
        conectar(f.path, r.archivo, 'http', c.line, { metodo: r.metodo, ruta: r.ruta });
      }
    }
  }
  return { rutas, conexiones: [...conexiones.values()] };
}

// La revisión usa nombres de Git para resolver imports. Sólo extraemos las
// fuentes del acuerdo, nunca el contenido de un archivo sugerido.
function sugerir({ repo, revisar, conocidas, nombres }) {
  const rutas = nombres.filter(r => !excluido(r));
  const disponibles = new Set(rutas);
  const vistas = new Set(conocidas);
  const temas = themeRoots(rutas);
  const resolver = createResolver(repo, rutas.map(p => ({path:p, ...classify(p, 0, { themes:temas })})), () => undefined);
  const pistas = [];
  const omitidos = { no_regulares:0, binarios:0, ausentes:0, ilegibles:0, extraccion:0 };
  let parcial = revisar.length > 16;
  for (const desde of revisar.slice(0, 16)) {
    const e = disponibles.has(desde) && reconocerArchivo(repo, desde, null, null, temas, omitidos, true);
    if (!e || e.archivo.analisis) { parcial = true; continue; }
    for (const imp of e.datos.imports ?? []) {
      try {
        const enlace = resolver(e.datos, imp);
        const destinos = enlace?.files ?? (enlace?.file ? [enlace.file] : []);
        if (!destinos.length && imp.spec?.startsWith('.')) parcial = true;
        for (const ruta of destinos) {
          if (vistas.has(ruta)) continue;
          if (pistas.length >= 6) return { pistas, parcial:true };
          if (!disponibles.has(ruta) || ruta.includes(':') || ruta.length > 4096) { parcial = true; continue; }
          const archivo = abrirRegular(repo, ruta);
          if (!archivo) { parcial = true; continue; }
          fs.closeSync(archivo.fd);
          if (archivo.stat.size > MAX_FUENTE) { parcial = true; continue; }
          vistas.add(ruta);
          pistas.push({desde, linea:imp.line, ruta});
        }
      } catch { parcial = true; }
    }
  }
  return { pistas, parcial };
}

function reconocer({ repo, rama, commit, archivos: nombres, formatoGit, ilegibles }) {
  const omitidos = { excluidos: 0, grandes: 0, binarios: 0, ilegibles, ausentes: 0, no_regulares: 0, extraccion: 0 };
  const elegibles = nombres.filter(([ruta]) => !excluido(ruta));
  omitidos.excluidos = nombres.length - elegibles.length;
  const temas = themeRoots(elegibles.map(([ruta]) => ruta));
  const entradas = elegibles.map(([ruta, base]) => reconocerArchivo(repo, ruta, base, formatoGit, temas, omitidos)).filter(Boolean);
  const archivos = entradas.map(e => e.archivo);
  const { rutas, conexiones } = relaciones(entradas, repo, omitidos);
  const pistas = pistasDeGrafo(repo, archivos, rutas, conexiones);
  const version = createHash('sha256').update(llave(FLOORPLAN_VERSION, rama, commit, archivos.map(a => [a.ruta, a.huella, a.local]), ...(pistas.recorridos?.length ? [pistas.recorridos] : []))).digest('hex');
  return { rama, commit, version, floorplan_version: FLOORPLAN_VERSION, archivos, rutas, conexiones, omitidos, pistas };
}

const entrada = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(entrada.filtrar ? entrada.filtrar.filter(r => !excluido(r))
  : entrada.revisar ? sugerir(entrada) : reconocer(entrada)));
