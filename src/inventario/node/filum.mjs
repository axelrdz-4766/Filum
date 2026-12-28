const IDENTIFICADOR = /^[A-Za-z_$][\w$]*$/;
const SIMBOLO_RUST = /^(?:fn|struct|enum|trait|type|const|static)$/;
const METODO = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|TRACE|CONNECT|ANY|CALL)$/;
const pares = new Map([['(', ')'], ['{', '}'], ['[', ']']]);

// Esta lectura conserva las líneas y separa identificadores y cadenas de los comentarios.
function tokens(fuente) {
  const patron = /\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\br(#{1,16})"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|::|===|=>|[^\s]/g;
  let linea = 1;
  const salida = [];
  const abiertos = [];
  for (const coincidencia of fuente.matchAll(patron)) {
    const texto = coincidencia[0];
    if (!/^\s|^\/\/|^\/\*/.test(texto)) {
      if (pares.has(texto)) abiertos.push(salida.length);
      const anterior = abiertos.at(-1);
      if (pares.get(salida[anterior]?.texto) === texto) {
        abiertos.pop();
        salida[anterior].cierre = salida.length;
      }
      salida.push({ texto, linea, indice: salida.length });
    }
    linea += texto.split('\n').length - 1;
  }
  return salida;
}

function llamada(codigo, inicio) {
  let apertura = inicio + 1;
  // JavaScript con argumentos de tipo y anotaciones anidadas antes de la llamada.
  if (codigo[apertura]?.texto === '<') {
    let nivel = 1;
    for (apertura++; apertura < codigo.length && nivel; apertura++) {
      const token = codigo[apertura];
      if (token.cierre) apertura = token.cierre;
      else if (token.texto === '<') nivel++;
      else if (token.texto === '>') nivel--;
      else if (token.texto === ';') return null;
    }
  }
  const cierre = codigo[apertura]?.texto === '(' && codigo[apertura].cierre;
  if (!cierre) return null;
  const args = [];
  let desde = apertura + 1;
  for (let i = desde; i < cierre; i++) {
    if (codigo[i].texto === ',') {
      args.push(codigo.slice(desde, i));
      desde = i + 1;
    } else if (codigo[i].cierre) i = codigo[i].cierre;
  }
  if (desde < cierre) args.push(codigo.slice(desde, cierre));
  return { args, apertura, cierre };
}

function literal(token) {
  const texto = token?.texto ?? '';
  const directo = /^(["'`])([^\\\r\n]*?)\1$/.exec(texto)?.[2];
  if (directo != null && !directo.includes('${')) return directo;
  return /^r(#{1,16})"([^\r\n]*)"\1$/.exec(texto)?.[2];
}

export function rutaLocal(texto) {
  return typeof texto === 'string' && /^\/(?!\/)[A-Za-z0-9_/.~%:+*@{}-]{0,511}$/.test(texto) ? texto : null;
}

export function rust(fuente, datos, axum) {
  const codigo = tokens(fuente);
  const originales = new Map(datos.routes.map(r => [`${r.line}|${r.method}|${r.path}`, r]));
  const rutas = [];
  const simbolos = [];
  for (const [i, token] of codigo.entries()) {
    if (SIMBOLO_RUST.test(token.texto) && IDENTIFICADOR.test(codigo[i + 1]?.texto ?? '') &&
        !['fn', 'mut', 'unsafe'].includes(codigo[i + 1].texto)) {
      simbolos.push({ name: codigo[i + 1].texto, kind: token.texto === 'fn' ? 'function' : token.texto, line: token.linea });
    }
    const metodo = token.texto.toUpperCase();
    if (METODO.test(metodo) && codigo[i - 1]?.texto === '[' && codigo[i - 2]?.texto === '#') {
      const path = rutaLocal(literal(llamada(codigo, i)?.args[0]?.[0]));
      if (path && originales.has(`${token.linea}|${metodo}|${path}`)) {
        rutas.push(originales.get(`${token.linea}|${metodo}|${path}`));
      }
    }
    if (!axum || token.texto !== 'route' || codigo[i - 1]?.texto !== '.') continue;
    const sitio = llamada(codigo, i);
    const path = rutaLocal(literal(sitio?.args[0]?.[0]));
    if (!path || sitio.args[0].length !== 1 || !sitio.args[1]?.length) continue;
    const entrada = sitio.args[1];
    for (let j = 0; j < entrada.length; j++) {
      const verb = entrada[j].texto.toUpperCase();
      if (!METODO.test(verb) || verb === 'CALL' || entrada[j + 1]?.texto !== '(') continue;
      const invocacion = llamada(codigo, entrada[j].indice);
      if (!invocacion) continue;
      const referencia = invocacion.args[0]?.map(t => t.texto).join('') ?? '';
      const handler = /^(?:[A-Za-z_]\w*::)*[A-Za-z_]\w*$/.test(referencia) ? referencia : null;
      rutas.push({ method: verb, path, var: null, line: token.linea, handler });
      // La cadena puede registrar otros métodos después de cerrar este manejador.
      j = invocacion.cierre - entrada[0].indice;
    }
  }
  return { ...datos, routes: rutas, symbols: simbolos };
}

function metodoOpciones(opciones) {
  if (!opciones || opciones.length === 0) return 'GET';
  const pares = opciones.map(t => t.texto);
  const metodo = pares.indexOf('method');
  if (!pares.includes('?') && metodo === -1 && pares[0] === '{') return 'GET';
  const texto = pares[metodo + 1] === ':' ? literal(opciones[metodo + 2])?.toUpperCase() : null;
  return METODO.test(texto ?? '') ? texto : null;
}

function directorioWrapper(codigo, indice) {
  if (codigo[indice].texto !== 'function' || !IDENTIFICADOR.test(codigo[indice + 1]?.texto ?? '')) return null;
  const firma = llamada(codigo, indice + 1);
  const primerParametro = firma?.args[0]?.[0]?.texto;
  if (!IDENTIFICADOR.test(primerParametro ?? '')) return null;
  let abre = firma.cierre + 1;
  while (abre < codigo.length && !['{', ';', '=>'].includes(codigo[abre].texto) && abre < firma.cierre + 80) abre++;
  const cierre = codigo[abre]?.cierre;
  if (codigo[abre]?.texto !== '{' || !cierre) return null;
  for (let j = abre + 1; j < cierre && j < abre + 200; j++) {
    if (codigo[j].texto !== 'fetch') continue;
    const args = llamada(codigo, j)?.args;
    const destino = args?.[0];
    const concatenacion = destino?.length === 3 && destino[1].texto === '+';
    const prefijo = concatenacion ? literal(destino[0]) : '';
    if (destino?.at(-1)?.texto !== primerParametro || !(destino.length === 1 || concatenacion) || prefijo == null) continue;
    const opciones = args[1];
    if (!opciones?.some(t => t.texto === '?')) {
      const metodo = metodoOpciones(opciones);
      if (metodo) return { prefijo, metodo };
      continue;
    }
    // Un wrapper puede llevar cabeceras también en el GET sin cuerpo.
    const [, igual, ausente, pregunta, sinDatos] = opciones;
    if (igual?.texto !== '===' || ausente?.texto !== 'undefined' || pregunta?.texto !== '?' || sinDatos?.texto !== '{' || !sinDatos.cierre) continue;
    const separador = sinDatos.cierre - opciones[0].indice + 1;
    if (opciones[separador]?.texto !== ':') continue;
    const lectura = opciones.slice(4, separador);
    if (lectura.map(t => t.texto).join('').includes('...') || metodoOpciones(lectura) !== 'GET') continue;
    const metodo = metodoOpciones(opciones.slice(separador + 1));
    const argumento = firma.args.findIndex((arg, indiceArg) => indiceArg > 0 && arg[0].texto === opciones[0].texto);
    if (metodo && argumento > 0) return { prefijo, metodo, argumento };
  }
  return null;
}

function argumentoRuta(expresion) {
  const texto = literal(expresion?.[0]);
  if (texto == null || (expresion.length !== 1 && !(texto.includes('?') && expresion[1].texto === '+'))) return null;
  return texto.split(/[?#]/, 1)[0];
}

export function javascript(fuente, importaciones) {
  const codigo = tokens(fuente);
  const wrappers = new Map();
  for (const [i, token] of codigo.entries()) {
    if (token.texto !== 'function') continue;
    const wrapper = directorioWrapper(codigo, i);
    if (wrapper) wrappers.set(codigo[i + 1].texto, wrapper);
  }
  const nombres = new Set(['fetch', ...wrappers.keys(), ...importaciones.flatMap(i => Object.keys(i.locals ?? {}))]);
  const sitios = [];
  for (const [i, token] of codigo.entries()) {
    if (!nombres.has(token.texto) || ['function', '.'].includes(codigo[i - 1]?.texto)) continue;
    const sitio = llamada(codigo, i);
    const ruta = argumentoRuta(sitio?.args[0]);
    if (ruta == null) continue;
    const method = token.texto === 'fetch' ? metodoOpciones(sitio.args[1]) : null;
    const presentes = sitio.args.map(arg => !(arg.length === 1 && arg[0].texto === 'undefined'));
    sitios.push({ nombre: token.texto, ruta, line: token.linea, method, presentes });
  }
  return { wrappers, sitios };
}

export function llamadasJs(js, importados) {
  const candidatas = new Map([...importados, ...js.wrappers]);
  const calls = [];
  for (const sitio of js.sitios) {
    const wrapper = candidatas.get(sitio.nombre);
    if (sitio.nombre !== 'fetch' && !wrapper) continue;
    const path = rutaLocal((wrapper?.prefijo ?? '') + sitio.ruta);
    const sinDatos = wrapper?.argumento !== undefined && !sitio.presentes[wrapper.argumento];
    const method = sinDatos ? 'GET' : wrapper?.metodo ?? sitio.method;
    if (path && method) calls.push({ method, path, line: sitio.line });
  }
  return calls;
}
