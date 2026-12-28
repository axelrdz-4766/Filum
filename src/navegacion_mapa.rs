//! Búsqueda de evidencia y navegación sobre el vocabulario visible del documento.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Datos {
    pub alias: Vec<String>,
    pub explicacion: String,
    pub original: String,
    pub consumidores: Vec<String>,
    #[serde(skip)]
    contenido: String,
    #[serde(skip)]
    rotulo: String,
    pub simbolos: Vec<String>,
    pub fuentes: Vec<Value>,
    pub actor: String,
    pub regla: String,
    pub decisiones: Vec<String>,
    pub limites: Vec<Value>,
    pub tipo_revision: String,
    pub estado_revision: String,
    pub entrada: String,
    pub resultado: String,
    pub desenlaces: Vec<Value>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Entrada {
    pub id: String,
    pub nombre: String,
    pub controles: Vec<String>,
    pub entradas_http: Vec<String>,
    pub pasos: Vec<Paso>,
    pub relaciones: Vec<Relacion>,
    #[serde(flatten)]
    pub datos: Datos,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Paso {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tipo: Option<String>,
    pub nombre: String,
    pub accion: Option<String>,
    #[serde(flatten)]
    pub datos: Datos,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Relacion {
    #[serde(default)]
    pub alias: Vec<String>,
    #[serde(default)]
    pub explicacion: String,
    #[serde(default)]
    pub original: String,
    #[serde(skip)]
    contenido: String,
    pub id: String,
    pub desde: String,
    pub hasta: String,
    pub etiqueta: String,
    pub fuentes: Vec<Value>,
}
#[derive(Clone, Serialize)]
pub struct Destino {
    pub accion_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paso_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origen_id: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub relaciones: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tramos: Vec<Tramo>,
}

#[derive(Clone, Serialize, Deserialize, schemars::JsonSchema)]
pub struct Tramo {
    pub accion_id: String,
    pub relaciones: Vec<String>,
}
fn palabras(texto: &str) -> String {
    let plano: String = texto
        .to_lowercase()
        .nfd()
        .filter(|c| !is_combining_mark(*c) || *c == '\u{303}')
        .nfc()
        .collect();
    plano
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !matches!(*s, "" | "el" | "la" | "los" | "las" | "un" | "una"))
        .collect::<Vec<_>>()
        .join(" ")
}

// Una llamada y la definición pueden mencionar el mismo símbolo. El orden ayuda
// a leer. La identidad y la posibilidad de navegar las sigue decidiendo clasificar.
fn cita_coincidente<'a>(fuentes: &'a [Value], texto: &str) -> Option<&'a Value> {
    if texto.is_empty() {
        return None;
    }
    fuentes
        .iter()
        .filter_map(|f| {
            let coincidencia = if f["simbolo"] == texto || f["ruta"] == texto {
                0
            } else if f["ruta"].as_str().is_some_and(|r| r.contains(texto)) {
                1
            } else {
                return None;
            };
            let rol = match f["rol"].as_str() {
                Some("responsable") => 0,
                Some("consumidor") => 1,
                _ => 2,
            };
            Some(((coincidencia, rol), f))
        })
        .min_by_key(|(orden, _)| *orden)
        .map(|(_, f)| f)
}

struct Opcion<'a> {
    relacion: Option<&'a Relacion>,
    ficha: &'a Entrada,
    paso: Option<&'a Paso>,
    rango: u8,
    motivo: &'static str,
    entrada_http: Option<&'a String>,
    cita: Option<&'a Value>,
}
impl Opcion<'_> {
    fn orden_lectura(&self) -> u8 {
        // No cambia la clase de coincidencia ni resuelve nombres repetidos.
        if self.cita.is_some_and(|f| f["rol"] == "responsable") {
            if self.paso.is_none() { 0 } else { 1 }
        } else if self.cita.is_some() {
            3
        } else {
            2
        }
    }
    fn destino(&self) -> Destino {
        if let Some(r) = self.relacion {
            return Destino {
                accion_id: self.ficha.id.clone(),
                paso_id: Some(r.hasta.clone()),
                relaciones: vec![r.id.clone()],
                origen_id: None,
                tramos: vec![],
            };
        }
        let interior = self.paso.and_then(|p| p.accion.as_ref());
        Destino {
            accion_id: interior.unwrap_or(&self.ficha.id).clone(),
            paso_id: self
                .paso
                .filter(|_| interior.is_none())
                .map(|p| p.id.clone()),
            origen_id: interior.map(|_| self.ficha.id.clone()),
            relaciones: Vec::new(),
            tramos: vec![],
        }
    }

    fn breve(&self) -> Value {
        let f = self.ficha;
        let paso = |id: &str| {
            f.pasos
                .iter()
                .find(|p| p.id == id)
                .map(|p| p.nombre.as_str())
        };
        let r = self.relacion;
        let nombre = r
            .map(|r| &r.etiqueta)
            .or_else(|| self.paso.map(|p| &p.nombre))
            .unwrap_or(&f.nombre);
        let fuentes = r
            .map(|r| &r.fuentes)
            .or_else(|| self.paso.map(|p| &p.datos.fuentes))
            .unwrap_or(&f.datos.fuentes);
        let fuente = self.cita.or_else(|| fuentes.first());
        let clase = match (r, self.paso) {
            (Some(_), _) => "salida",
            (None, None) => "accion",
            (None, Some(p)) => match p.tipo.as_deref() {
                Some("decision") => "decision",
                Some("resultado") => "resultado",
                _ => "paso",
            },
        };
        let mut v = json!({"clase":clase,"accion_id":f.id,"accion_nombre":f.nombre,"paso_id":self.paso.map(|p|&p.id),
            "relacion_id":r.map(|r|&r.id),"nombre":nombre,"motivo":self.motivo,"destino":self.destino(),
            "decision":r.and_then(|r|paso(&r.desde)), "consecuencia":r.and_then(|r|paso(&r.hasta)),
            "entrada_http":self.entrada_http,"citas":fuentes.len(),"fuentes":fuente.map(|c|json!([{
                "ruta":c["ruta"],"linea":c["linea"],"huella":c["huella"],"simbolo":c["simbolo"],"rol":c["rol"]
            }])).unwrap_or(json!([]))});
        if let Some(r) = r {
            v["desde"] = json!(r.desde);
            v["hasta"] = json!(r.hasta);
        } else if let Some(p) = self.paso {
            // Pistas inmediatas. El detalle conserva la lista completa con paginación.
            v["entradas"] = json!(
                f.relaciones
                    .iter()
                    .filter(|r| r.hasta == p.id)
                    .take(5)
                    .map(|r| &r.id)
                    .collect::<Vec<_>>()
            );
            v["salidas"] = json!(
                f.relaciones
                    .iter()
                    .filter(|r| r.desde == p.id)
                    .take(5)
                    .map(|r| &r.id)
                    .collect::<Vec<_>>()
            );
        }
        if let Some(accion) = self.paso.and_then(|p| p.accion.as_ref()) {
            v["abre_accion"] = json!(accion);
        }
        v
    }
    fn evidencia(&self) -> Value {
        if let Some(r) = self.relacion {
            let mut v = self.breve();
            v["fuentes"] = json!(r.fuentes);
            v["relaciones"] = json!([r]);
            v["mostrar_ramas"] = json!([{"accion_id":self.ficha.id,"consulta":self.ficha.id,"paso_id":r.hasta,"relaciones":[r.id]}]);
            return v;
        }
        let f = self.ficha;
        let datos = self.paso.map_or(&f.datos, |p| &p.datos);
        let nombre = self.paso.map_or(&f.nombre, |p| &p.nombre);
        let conexiones: Vec<_> = f
            .relaciones
            .iter()
            .filter(|r| self.paso.is_none_or(|p| r.desde == p.id || r.hasta == p.id))
            .collect();
        let mostrar_ramas: Vec<_> = conexiones.iter().filter(|r| self.paso.is_some_and(|p| p.id == r.hasta)).map(|r|
            json!({"consulta":f.id, "accion_id":f.id, "paso_id":r.hasta, "relaciones":[r.id]})).collect();
        json!({"id":self.destino().accion_id,"accion_id":f.id,"accion_nombre":f.nombre,"nombre":nombre,
            "paso_id":self.paso.map(|p| &p.id),"destino":self.destino(),"motivo":self.motivo,
            "actor":datos.actor,"limites":datos.limites,"tipo_revision":f.datos.tipo_revision,"estado_revision":f.datos.estado_revision,"entrada":datos.entrada,"resultado":datos.resultado,"regla":datos.regla,"decisiones":datos.decisiones,"mostrar_ramas":mostrar_ramas,"fuentes":datos.fuentes,"desenlaces":datos.desenlaces,
            "entrada_http":self.entrada_http,"entradas_http":f.entradas_http,"relaciones":conexiones})
    }
}

fn coincidencia(
    f: &Entrada,
    p: Option<&Paso>,
    texto: &str,
    normal: &str,
) -> Option<(u8, &'static str)> {
    let nombre = p.map_or(&f.nombre, |p| &p.nombre);
    let datos = p.map_or(&f.datos, |p| &p.datos);
    if p.is_none() && f.id == texto {
        return Some((0, "identidad"));
    }
    if let Some(p) = p
        && p.id == texto
    {
        return Some((1, "identidad del paso"));
    }
    let nombres = std::iter::once(nombre).chain(f.controles.iter().filter(|_| p.is_none()));
    if nombres
        .clone()
        .any(|s| s.to_lowercase() == texto.to_lowercase())
    {
        return Some((1, if p.is_some() { "paso" } else { "acción" }));
    }
    if datos.simbolos.iter().any(|s| s == texto) {
        return Some((1, "símbolo"));
    }
    if datos.fuentes.iter().any(|s| s["ruta"] == texto) {
        return Some((1, "archivo"));
    }
    if texto.contains('/') {
        return datos
            .fuentes
            .iter()
            .any(|s| s["ruta"].as_str().is_some_and(|r| r.contains(texto)))
            .then_some((3, "mención"));
    }
    if datos.alias.iter().any(|a| a == texto) || datos.original == texto {
        return Some((2, "nombre alternativo"));
    }
    if tecnico(texto) {
        return datos.regla.contains(texto).then_some((4, "literal"));
    }
    if !normal.is_empty()
        && (datos.rotulo == normal
            || (datos.rotulo.is_empty() && nombres.clone().any(|s| palabras(s) == normal))
            || f.controles
                .iter()
                .any(|c| p.is_none() && palabras(c) == normal))
    {
        return Some((2, "rótulo equivalente"));
    }
    let fragmento = texto.to_lowercase();
    if nombres
        .chain(datos.simbolos.iter())
        .any(|s| s.to_lowercase().contains(&fragmento))
        || datos
            .fuentes
            .iter()
            .any(|s| s["ruta"].as_str().is_some_and(|r| r.contains(texto)))
    {
        return Some((3, "mención"));
    }
    if !normal.is_empty() {
        let parcial;
        let contenido = if datos.contenido.is_empty() {
            parcial = contenido(nombre, p.map_or(&f.id, |p| &p.id), datos);
            &parcial
        } else {
            &datos.contenido
        };
        if contiene(contenido, normal) {
            return Some((4, "evidencia"));
        }
    }
    None
}

fn tecnico(s: &str) -> bool {
    s.contains('/') || s.contains("--") || s.contains("::") || s.contains('_') || s.contains('.')
}
fn contiene(hay: &str, q: &str) -> bool {
    let singular = |s: &str| {
        if s.len() > 4 && s.ends_with('s') {
            s.len() - 1
        } else {
            s.len()
        }
    };
    q.split_whitespace().all(|a| {
        hay.split_whitespace()
            .any(|b| a[..singular(a)] == b[..singular(b)])
    })
}
fn contenido(nombre: &str, id: &str, d: &Datos) -> String {
    let mut s = format!(
        "{} {} {} {} {} {} {} {} {} {} {}",
        id,
        nombre,
        d.actor,
        d.regla,
        d.decisiones.join(" "),
        d.entrada,
        d.resultado,
        d.original,
        d.alias.join(" "),
        d.explicacion,
        d.consumidores.join(" ")
    );
    for v in d.limites.iter().chain(&d.desenlaces) {
        for k in ["condicion", "salida", "pregunta"] {
            if let Some(t) = v[k].as_str() {
                s.push(' ');
                s.push_str(t);
            }
        }
    }
    palabras(&s)
}
pub fn preparar(indice: &mut [Entrada]) {
    for f in indice {
        f.datos.rotulo = palabras(&f.nombre);
        f.datos.contenido = contenido(&f.nombre, &f.id, &f.datos);
        for p in &mut f.pasos {
            p.datos.rotulo = palabras(&p.nombre);
            p.datos.contenido = contenido(&p.nombre, &p.id, &p.datos);
        }
        for r in &mut f.relaciones {
            r.contenido = palabras(&format!(
                "{} {} {} {}",
                r.etiqueta,
                r.original,
                r.alias.join(" "),
                r.explicacion
            ));
        }
    }
}

fn rango_relacion(r: &Relacion, texto: &str, normal: &str) -> Option<u8> {
    if r.etiqueta == texto || r.id == texto || r.original == texto {
        return Some(1);
    }
    if tecnico(texto) {
        return None;
    }
    if normal.is_empty() {
        return None;
    }
    if palabras(&r.etiqueta) == normal || r.alias.iter().any(|a| palabras(a) == normal) {
        return Some(2);
    }
    let material = if r.contenido.is_empty() {
        palabras(&r.etiqueta)
    } else {
        r.contenido.clone()
    };
    contiene(&material, normal).then_some(4)
}

fn opciones<'a>(
    indice: &'a [Entrada],
    consulta: &str,
    nivel: Option<&str>,
    accion: Option<&str>,
    paso: Option<&str>,
) -> Vec<Opcion<'a>> {
    let texto = consulta.trim();
    let normal = palabras(texto);
    let mut result = Vec::new();
    for f in indice.iter().filter(|f| accion.is_none_or(|a| a == f.id)) {
        if paso.is_none() {
            for entrada in &f.entradas_http {
                if entrada == texto
                    || entrada
                        .split_once(' ')
                        .is_some_and(|(_, ruta)| ruta == texto)
                {
                    result.push(Opcion {
                        relacion: None,
                        ficha: f,
                        paso: None,
                        rango: 1,
                        motivo: "entrada HTTP",
                        entrada_http: Some(entrada),
                        cita: None,
                    });
                }
            }
        }
        if paso.is_none() && !texto.is_empty() {
            for r in &f.relaciones {
                if let Some(rango) = rango_relacion(r, texto, &normal) {
                    result.push(Opcion {
                        ficha: f,
                        paso: f.pasos.iter().find(|p| p.id == r.hasta),
                        relacion: Some(r),
                        rango,
                        motivo: "conexión",
                        cita: cita_coincidente(&r.fuentes, texto),
                        entrada_http: None,
                    });
                }
            }
        }
        for p in std::iter::once(None).chain(f.pasos.iter().map(Some)) {
            let hallazgo = if let Some(id) = paso {
                (accion.is_some() && p.is_some_and(|p| p.id == id)).then_some((0, "identidad"))
            } else if texto.is_empty() {
                None
            } else {
                coincidencia(f, p, texto, &normal)
            };
            if let Some((rango, motivo)) = hallazgo {
                result.push(Opcion {
                    relacion: None,
                    ficha: f,
                    paso: p,
                    rango,
                    motivo,
                    entrada_http: None,
                    cita: cita_coincidente(&p.map_or(&f.datos, |p| &p.datos).fuentes, texto),
                })
            }
        }
    }
    result.sort_by_key(|o| {
        (
            o.rango,
            Some(o.ficha.id.as_str()) != nivel,
            o.orden_lectura(),
            &o.ficha.id,
            o.paso.map(|p| &p.id),
        )
    });
    result
}

// Una consulta de varios conceptos no es una secuencia del programa. Solo
// sugerimos otra búsqueda que exista en el índice, nunca un destino automático.
fn terminos(indice: &[Entrada], texto: &str) -> Vec<String> {
    if texto.len() > 160 || tecnico(texto) || texto.split_whitespace().count() < 2 {
        return Vec::new();
    }
    let mut sugerencias = Vec::new();
    for t in texto.split_whitespace().take(8) {
        let normal = palabras(t);
        if normal.chars().count() < 3 || sugerencias.iter().any(|s: &String| s == t) {
            continue;
        }
        let disponible = indice.iter().any(|f| {
            f.datos.simbolos.iter().any(|s| s == t)
                || if f.datos.rotulo.is_empty() {
                    contiene(&palabras(&f.nombre), &normal)
                } else {
                    contiene(&f.datos.rotulo, &normal)
                }
        });
        if disponible {
            sugerencias.push(t.to_owned());
            if sugerencias.len() == 4 {
                break;
            }
        }
    }
    sugerencias
}

pub fn pagina(
    indice: &[Entrada],
    texto: &str,
    nivel: Option<&str>,
    accion: Option<&str>,
    paso: Option<&str>,
    desde: Option<usize>,
) -> Value {
    let opciones = opciones(indice, texto, nivel, accion, paso);
    let total = opciones.len();
    let resultados = opciones
        .iter()
        .skip(desde.unwrap_or(0))
        .take(if desde.is_some() { 5 } else { 15 })
        .map(|o| {
            if desde.is_some() {
                o.breve()
            } else {
                o.evidencia()
            }
        })
        .collect::<Vec<_>>();
    let (estado, candidatas) = clasificar(opciones, nivel);
    let destino = (estado == "navegacion_solicitada").then(|| candidatas[0].destino());
    let mut respuesta = json!({"total":total,"siguiente":desde.and_then(|d|d.checked_add(5)).filter(|d|*d<total),"resultados":resultados,"estado":estado,"destino":destino});
    if total == 0 && accion.is_none() && paso.is_none() && desde.unwrap_or(0) == 0 {
        let sugerencias = terminos(indice, texto);
        if !sugerencias.is_empty() {
            respuesta["sugerencias"] = json!(sugerencias);
        }
    }
    respuesta
}

pub fn resolver(
    indice: &[Entrada],
    consulta: &str,
    nivel: Option<&str>,
    accion: Option<&str>,
    paso: Option<&str>,
) -> (Value, Option<Destino>) {
    let (estado, candidatas) = clasificar(opciones(indice, consulta, nivel, accion, paso), nivel);
    if estado == "navegacion_solicitada" {
        let destino = candidatas[0].destino();
        let mut respuesta = json!(&destino);
        respuesta["estado"] = json!(estado);
        return (respuesta, Some(destino));
    }
    (
        json!({"estado":estado,"acciones":candidatas.iter().take(15).map(Opcion::evidencia).collect::<Vec<_>>()}),
        None,
    )
}

pub fn detalle(f: &Entrada, id: &str, desde: usize) -> Option<Value> {
    let p = f.pasos.iter().find(|p| p.id == id);
    let r = f.relaciones.iter().find(|r| r.id == id);
    if id != f.id && p.is_none() && r.is_none() {
        return None;
    }
    let d = p.map_or(&f.datos, |p| &p.datos);
    let relaciones = f
        .relaciones
        .iter()
        .filter(|r| p.is_none() || r.desde == id || r.hasta == id)
        .collect::<Vec<_>>();
    let fuentes = r.map_or(&d.fuentes, |r| &r.fuentes);
    let seccion = |s: &[Value]| s.iter().skip(desde).take(5).cloned().collect::<Vec<_>>();
    let n = [
        relaciones.len(),
        fuentes.len(),
        f.datos.consumidores.len(),
        d.desenlaces.len(),
        d.limites.len(),
        if id == f.id { f.pasos.len() } else { 0 },
    ]
    .into_iter()
    .max()
    .unwrap_or(0);
    let mut v = json!({"id":id,"nombre":p.map_or(&f.nombre,|p|&p.nombre),"regla":d.regla,"actor":d.actor,"original":d.original,
        "entrada":d.entrada,"resultado":d.resultado,"explicacion":d.explicacion,
        "fuentes":seccion(fuentes),"limites":seccion(&d.limites),"desenlaces":seccion(&d.desenlaces),
        "consumidores":f.datos.consumidores.iter().skip(desde).take(5).collect::<Vec<_>>(),
        "relaciones":relaciones.into_iter().skip(desde).take(5).map(|r|json!({"id":r.id,"desde":r.desde,"hasta":r.hasta,"etiqueta":r.etiqueta})).collect::<Vec<_>>(),
        "siguiente":desde.checked_add(5).filter(|d|*d<n)});
    if let Some(accion) = p.and_then(|p| p.accion.as_ref()) {
        v["abre_accion"] = json!(accion);
    }
    if id == f.id {
        v["pasos"] = json!(
            f.pasos
                .iter()
                .skip(desde)
                .take(5)
                .map(|p| json!({"id":p.id,"nombre":p.nombre,"accion":p.accion}))
                .collect::<Vec<_>>()
        );
    }
    if let Some(r) = r {
        v["nombre"] = json!(r.etiqueta);
        v["original"] = json!(r.original);
        v["explicacion"] = json!(r.explicacion);
        v["desde"] = json!(r.desde);
        v["hasta"] = json!(r.hasta);
        v["regla"] = Value::Null;
    }
    Some(v)
}

fn clasificar<'a>(
    mut opciones: Vec<Opcion<'a>>,
    nivel: Option<&str>,
) -> (&'static str, Vec<Opcion<'a>>) {
    let Some(mejor) = opciones.first().map(|o| o.rango) else {
        return ("sin_coincidencias", opciones);
    };
    opciones.retain(|o| o.rango == mejor);
    if mejor <= 2 {
        if opciones
            .iter()
            .any(|o| o.paso.is_some() && Some(o.ficha.id.as_str()) == nivel)
        {
            opciones.retain(|o| o.paso.is_some() && Some(o.ficha.id.as_str()) == nivel);
        } else {
            let padres: std::collections::HashSet<_> = opciones
                .iter()
                .filter(|o| o.paso.is_none())
                .map(|o| o.ficha.id.as_str())
                .collect();
            opciones.retain(|o| {
                !padres.contains(o.ficha.id.as_str())
                    || o.paso
                        .is_none_or(|p| p.accion.is_some() || p.nombre != o.ficha.nombre)
            });
        }
        if opciones.len() == 1 {
            return ("navegacion_solicitada", opciones);
        }
    }
    let estado = if opciones.len() == 1 {
        "sugerencia"
    } else {
        "varias_coincidencias"
    };
    (estado, opciones)
}
#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn dos_implementaciones_no_se_resuelven_por_orden_de_lectura() {
        let mut fichas:Vec<Entrada>=serde_json::from_value(json!([
            {"id":"a","nombre":"Enviar recibo","simbolos":["cerrar"],"fuentes":[{"simbolo":"cerrar","ruta":"uso.ts","rol":"consumidor"}]},
            {"id":"b","nombre":"Revisar","simbolos":["cerrar"],"fuentes":[{"simbolo":"cerrar","ruta":"cierre.ts","rol":"responsable"}]},
            {"id":"c","nombre":"Completar","simbolos":["cerrar"],"fuentes":[{"simbolo":"cerrar","ruta":"fin.ts","rol":"responsable"}]}
        ])).unwrap();
        preparar(&mut fichas);
        let lista = pagina(&fichas, "cerrar", None, None, None, Some(0));
        assert_eq!(lista["resultados"][0]["accion_id"], "b");
        assert_eq!(lista["resultados"][1]["accion_id"], "c");
        assert_eq!(lista["resultados"][2]["accion_id"], "a");
        assert_eq!(lista["estado"], "varias_coincidencias");
        assert!(resolver(&fichas, "cerrar", None, None, None).1.is_none());
        assert_eq!(
            pagina(&fichas, "cerrar", Some("a"), None, None, Some(0))["resultados"][0]["accion_id"],
            "a"
        );
    }
    #[test]
    fn equivalencia_humana_y_mencion_no_son_la_misma_accion() {
        let fichas = serde_json::from_value::<Vec<Entrada>>(json!([
            {"id":"actualizar","nombre":"Actualizar mapa","pasos":[{"id":"fin","nombre":"Ofrecer guardar el dibujo"}]}
        ])).unwrap();
        assert_eq!(
            resolver(&fichas, " ACTUALIZÁR el mapa ", None, None, None).0["accion_id"],
            "actualizar"
        );
        assert!(resolver(&fichas, "Guardar", None, None, None).1.is_none());
        assert!(
            resolver(&fichas, "No actualizar mapa", None, None, None)
                .1
                .is_none()
        );
    }

    #[test]
    fn cada_metodo_es_una_opcion_incluso_si_comparten_la_accion() {
        let indice = serde_json::from_value::<Vec<Entrada>>(json!([
            {"id":"estado","nombre":"Consultar","entradas_http":["GET /estado","POST /estado"]}
        ]))
        .unwrap();
        let (ambigua, destino) = resolver(&indice, "/estado", None, None, None);
        assert!(destino.is_none());
        assert_eq!(ambigua["acciones"][1]["entrada_http"], "POST /estado");
        assert_eq!(
            resolver(&indice, "GET /estado", None, None, None).0["accion_id"],
            "estado"
        );
        assert!(
            resolver(&indice, "GET /Estado", None, None, None)
                .1
                .is_none()
        );
    }

    #[test]
    fn homonimos_respetan_el_nivel_y_se_pueden_elegir_por_identidad() {
        let fichas: Vec<Entrada> = serde_json::from_value(json!([
            {"id":"abrir","nombre":"Abrir","pasos":[{"id":"lectura","nombre":"Comprobar estado","simbolos":["leerEstado"]}]},
            {"id":"guardar","nombre":"Guardar","pasos":[{"id":"validar","nombre":"Comprobar estado","accion":"comprobar"}]},
            {"id":"comprobar","nombre":"Verificar integridad"}
        ])).unwrap();
        let nombre = "Comprobar estado";
        let (varias, _) = resolver(&fichas, nombre, None, None, None);
        assert_eq!(varias["estado"], "varias_coincidencias");
        assert_eq!(varias["acciones"].as_array().unwrap().len(), 2);
        let (local, _) = resolver(&fichas, nombre, Some("abrir"), None, None);
        assert_eq!(local["paso_id"], "lectura");
        let (elegida, _) = resolver(
            &fichas,
            nombre,
            Some("abrir"),
            Some("guardar"),
            Some("validar"),
        );
        assert_eq!(elegida["accion_id"], "comprobar");
        assert_eq!(elegida["origen_id"], "guardar");
        let (simbolo, _) = resolver(&fichas, "leerEstado", None, None, None);
        assert_eq!(simbolo["paso_id"], "lectura");
    }

    #[test]
    fn abrir_accion_con_paso_del_mismo_nombre_desde_la_portada() {
        let fichas: Vec<Entrada> = serde_json::from_value(json!([
            {"id":"consultar","nombre":"Consultar el dibujo","pasos":[{"id":"entrada","nombre":"Consultar el dibujo"}]}
        ])).unwrap();
        let (desde_fuera, _) = resolver(&fichas, "Consultar el dibujo", None, None, None);
        assert_eq!(desde_fuera["accion_id"], "consultar");
        assert!(desde_fuera.get("paso_id").is_none());
        let (en_ficha, _) = resolver(
            &fichas,
            "Consultar el dibujo",
            Some("consultar"),
            None,
            None,
        );
        assert_eq!(en_ficha["paso_id"], "entrada");
    }
}
