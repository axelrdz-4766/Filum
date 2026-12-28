//! Pistas de impacto verificables mediante rutas registradas y pruebas de interfaz.
use serde_json::{Value, json};
use std::collections::BTreeSet;

fn lista(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn segmento(r: &Value) -> &str {
    r["ruta"]
        .as_str()
        .unwrap_or("")
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("")
}
fn describir(ruta: &Value, inventario: &Value) -> Value {
    let clientes = lista(&inventario["conexiones"])
        .iter()
        .filter(|e| {
            e["tipo"] == "http" && e["ruta"] == ruta["ruta"] && e["metodo"] == ruta["metodo"]
        })
        .map(|e| json!({"ruta":e["desde"],"linea":e["linea"]}))
        .collect::<Vec<_>>();
    json!({"metodo":ruta["metodo"],"ruta":ruta["ruta"],"registro":ruta["archivo"],"linea":ruta["linea"],"manejador":ruta["manejador"],"fuente":ruta["fuente_manejador"],"clientes":clientes})
}
pub fn rutas(ficha: &Value, consulta: &str, inventario: &Value) -> Value {
    let fuentes = lista(&ficha["fuentes"]);
    let rutas = lista(&inventario["rutas"]);
    let consulta = consulta.to_lowercase();
    let mut propias: Vec<_> = rutas
        .iter()
        .filter(|r| {
            fuentes.iter().any(|f| {
                f["ruta"] == r["fuente_manejador"]["ruta"]
                    && f["simbolo"].as_str() == r["fuente_manejador"]["simbolo"].as_str()
            }) || fuentes
                .iter()
                .any(|f| f["ruta"] == r["archivo"] && f["linea"] == r["linea"])
        })
        .collect();
    if propias
        .iter()
        .any(|r| segmento(r).len() > 2 && consulta.contains(segmento(r)))
    {
        propias.retain(|r| segmento(r).len() > 2 && consulta.contains(segmento(r)));
    }
    let otras = rutas
        .iter()
        .filter(|r| {
            !propias.contains(r)
                && propias
                    .iter()
                    .any(|p| segmento(p) == segmento(r) && p["metodo"] == r["metodo"])
        })
        .take(8)
        .map(|r| describir(r, inventario))
        .collect::<Vec<_>>();
    json!({"del_recorrido":propias.iter().take(12).map(|r|describir(r,inventario)).collect::<Vec<_>>(),"otras_con_el_mismo_nombre":otras})
}
/// Una coincidencia de selector identifica una prueba candidata, no una ejecución aprobada.
fn terminos(texto: &str) -> BTreeSet<String> {
    let simple = texto
        .to_lowercase()
        .replace('á', "a")
        .replace('é', "e")
        .replace('í', "i")
        .replace('ó', "o")
        .replace('ú', "u");
    simple
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| {
            t.chars().count() >= 5
                && !matches!(
                    *t,
                    "donde" | "quiero" | "puedo" | "sigue" | "hacia" | "cuando" | "tiene"
                )
        })
        .map(|t| t.chars().take(5).collect())
        .collect()
}
pub fn pruebas(
    ficha: &Value,
    consulta: &str,
    inventario: &Value,
    consumidores: &BTreeSet<&str>,
) -> Vec<Value> {
    let archivos = lista(&inventario["archivos"]);
    let citadas: BTreeSet<_> = lista(&ficha["fuentes"])
        .iter()
        .filter(|f| f["rol"] == "prueba")
        .filter_map(|f| f["ruta"].as_str())
        .collect();
    let selectores: BTreeSet<_> = archivos
        .iter()
        .filter(|a| a["ruta"].as_str().is_some_and(|r| citadas.contains(r)))
        .flat_map(|a| lista(&a["pruebas"]["selectores"]))
        .filter_map(Value::as_str)
        .collect();
    let palabras = terminos(consulta);
    let mut resultados = Vec::new();
    for a in archivos {
        if a["ruta"].as_str().is_some_and(|r| citadas.contains(r)) {
            continue;
        }
        let comunes: Vec<_> = lista(&a["pruebas"]["selectores"])
            .iter()
            .filter_map(Value::as_str)
            .filter(|s| selectores.contains(s))
            .collect();
        let titulos = lista(&a["pruebas"]["casos"]);
        if titulos.is_empty() {
            continue;
        }
        let puntos = |caso: &Value| {
            let campos = lista(&caso["comprobaciones"])
                .iter()
                .filter_map(|c| c["campo"].as_str())
                .collect::<Vec<_>>()
                .join(" ");
            let texto = format!("{} {} {campos}", a["ruta"], caso["nombre"]);
            palabras.intersection(&terminos(&texto)).count()
        };
        let mut casos: Vec<_> = titulos.iter().map(|c| (puntos(c), c)).collect();
        casos.sort_by_key(|(p, _)| std::cmp::Reverse(*p));
        let coincidencias = casos[0].0;
        let directa = a["ruta"].as_str().is_some_and(|r| consumidores.contains(r));
        if !directa && comunes.len() < 2 && coincidencias == 0 {
            continue;
        }
        let cercanos: Vec<_> = casos.into_iter().take(4).map(|(_, c)| c).collect();
        let peso = 4 * coincidencias + comunes.len().min(6);
        let mut pista = json!({"ruta":a["ruta"],"casos":cercanos,"selectores_en_comun":comunes});
        if directa {
            pista["consume_fuente"] = json!(true);
        }
        if let Some(ejecutor) = a["pruebas"]["ejecutor"].as_str() {
            pista["ejecutor"] = json!(ejecutor);
        }
        resultados.push(((directa, peso), pista));
    }
    resultados.sort_by_key(|r| std::cmp::Reverse(r.0));
    resultados.into_iter().take(5).map(|(_, r)| r).collect()
}

#[cfg(test)]
mod pruebas_del_indice {
    use super::*;
    #[test]
    fn distingue_rutas_y_encuentra_una_prueba_adicional_por_el_gesto() {
        let i = json!({"rutas":[{"metodo":"POST","ruta":"/editor/publicar","fuente_manejador":{"ruta":"editor.rs","simbolo":"publicar"}},{"metodo":"POST","ruta":"/anterior/publicar","fuente_manejador":{"ruta":"anterior.rs","simbolo":"publicar"}}],"conexiones":[],"archivos":[{"ruta":"tests/editor.mjs","pruebas":{"casos":[{"nombre":"Publicación de muchas filas","linea":12}],"selectores":[]}}]});
        let f = json!({"fuentes":[{"ruta":"editor.rs","simbolo":"publicar"}]});
        let http = rutas(&f, "quiero publicar", &i);
        assert_eq!(http["del_recorrido"][0]["ruta"], "/editor/publicar");
        assert_eq!(
            http["otras_con_el_mismo_nombre"][0]["fuente"]["ruta"],
            "anterior.rs"
        );
        assert_eq!(
            pruebas(&f, "¿Cómo se publica?", &i, &BTreeSet::new())[0]["ruta"],
            "tests/editor.mjs"
        );
    }
}
