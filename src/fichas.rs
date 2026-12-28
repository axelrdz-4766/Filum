//! Contrato compartido por la skill instalada, el agente local y el MCP.
use crate::registro::Error;
use serde_json::Value;
use std::collections::HashMap;

pub const SKILL: &str = include_str!("../.agents/skills/filum-mapear/SKILL.md");

pub fn acreditar_fuentes(
    refs: &mut Value,
    fuentes: &HashMap<&str, &Value>,
    error: impl Fn(&str) -> Error,
) -> Result<(), Error> {
    let refs = refs
        .as_array_mut()
        .filter(|v| !v.is_empty())
        .ok_or_else(|| error("Faltan fuentes concretas"))?;
    for f in refs {
        let h = fuentes
            .get(f["ruta"].as_str().unwrap_or(""))
            .ok_or_else(|| error("Fuente fuera del inventario"))?;
        if f["linea"].as_u64().unwrap_or(0) == 0 || f["rol"].as_str().is_none_or(str::is_empty) {
            return Err(error("Falta línea o rol de la fuente"));
        }
        f["huella"] = (*h).clone();
    }
    Ok(())
}

pub fn fuentes_del_recorrido(ficha: &Value) -> impl Iterator<Item = &Value> {
    let flujo = &ficha["flujo"];
    ficha["fuentes"]
        .as_array()
        .into_iter()
        .flatten()
        .chain(
            ficha["preguntas_abiertas"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|d| d["fuentes"].as_array().into_iter().flatten()),
        )
        .chain(
            ["relaciones", "pasos", "desenlaces"]
                .into_iter()
                .flat_map(|k| flujo[k].as_array().into_iter().flatten())
                .flat_map(|item| item["fuentes"].as_array().into_iter().flatten()),
        )
}

/// Liga las afirmaciones sobre el código a la copia que leyó el agente.
pub fn acreditar(id: &str, ficha: &Value, fuentes: &HashMap<&str, &Value>) -> Result<Value, Error> {
    let error = |m: &str| Error::Entrada(format!("Acción {id}: {m}"));
    if ficha["id"] != id
        || ["nombre", "entrada", "resultado"]
            .iter()
            .any(|k| ficha[*k].as_str().is_none_or(|s| s.trim().is_empty()))
    {
        return Err(error(
            "Falta identificar la acción, su entrada o su resultado",
        ));
    }
    if let Some(controles) = ficha.get("controles")
        && controles.as_array().is_none_or(|a| {
            a.iter()
                .any(|s| s.as_str().is_none_or(|v| v.trim().is_empty()))
        })
    {
        return Err(error("Cada control debe tener una etiqueta visible"));
    }
    for campo in ["decisiones", "subacciones"] {
        if ficha[campo]
            .as_array()
            .is_none_or(|a| a.iter().any(|s| !s.is_string()))
        {
            return Err(error(&format!(
                "El campo {campo} debe ser una lista de textos. Si está vacío escribe {campo}: [] en la ficha."
            )));
        }
    }
    match ficha["certeza"].as_str() {
        Some("observado" | "inferido") => {}
        Some("ejecutado")
            if ficha["evidencia"]["version"].is_string()
                && ficha["evidencia"]["resultado"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty())
                && ficha["evidencia"]["referencia"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty()) => {}
        _ => {
            return Err(error(
                "Indica observado, inferido o ejecutado con versión, resultado y referencia",
            ));
        }
    }
    let mut copia = ficha.clone();
    acreditar_fuentes(&mut copia["fuentes"], fuentes, error)?;
    Ok(copia)
}

/// La cobertura del lote y las decisiones pendientes acompañan a la portada.
pub fn completo(mapa: &Value, faltan: usize) -> bool {
    if faltan != 0 || mapa["pendientes"].as_array().is_none_or(|a| !a.is_empty()) {
        return false;
    }
    conectadas(mapa)
}

pub fn conectadas(mapa: &Value) -> bool {
    sin_camino(mapa).is_some_and(|ids| ids.is_empty())
}

/// Lista determinista para que una revisión parcial pueda avanzar sin
/// reenviar las raíces ya acreditadas. None indica una referencia rota.
pub(crate) fn sin_camino(mapa: &Value) -> Option<Vec<&str>> {
    let acciones = mapa["acciones"].as_object().filter(|a| !a.is_empty())?;
    let mut cola: Vec<_> = mapa["raices"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let mut visitadas = std::collections::HashSet::new();
    while let Some(id) = cola.pop() {
        if visitadas.insert(id) {
            let f = acciones.get(id)?;
            cola.extend(
                f["subacciones"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str),
            );
        }
    }
    Some(
        acciones
            .keys()
            .map(String::as_str)
            .filter(|id| !visitadas.contains(id))
            .collect(),
    )
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::json;
    #[test]
    fn exige_interiores_alcanzables_y_cobertura() {
        let mut mapa = json!({"acciones":{"a":{"subacciones":["b"]},"b":{"subacciones":[]}},"raices":["a"],"pendientes":[]});
        assert!(completo(&mapa, 0));
        assert!(!completo(&mapa, 1));
        mapa["acciones"]["a"]["subacciones"] = json!([]);
        assert!(!completo(&mapa, 0));
        mapa["raices"] = json!(["a", "b"]);
        mapa["pendientes"] = json!(["Falta explicar salida"]);
        assert!(!completo(&mapa, 0));
    }
    #[test]
    fn distingue_prueba_leida_y_resultado_ejecutado() {
        let sha = json!("huella-local");
        let fuentes = HashMap::from([("pruebas.ts", &sha)]);
        let mut f = json!({"id":"a","nombre":"Validar","entrada":"Petición","resultado":"Respuesta","decisiones":[],"subacciones":[],"fuentes":[{"ruta":"pruebas.ts","linea":1,"rol":"prueba"}],"certeza":"observado"});
        assert_eq!(
            acreditar("a", &f, &fuentes).unwrap()["fuentes"][0]["huella"],
            sha
        );
        f["certeza"] = json!("ejecutado");
        assert!(acreditar("a", &f, &fuentes).is_err());
        f["evidencia"] = json!({"version":"rev","resultado":"pasó","referencia":"recibo"});
        assert!(acreditar("a", &f, &fuentes).is_ok());
        f["fuentes"][0]["ruta"] = json!("../ajeno");
        assert!(acreditar("a", &f, &fuentes).is_err());
    }
}
