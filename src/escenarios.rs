// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! La coincidencia propuesta se comprueba otra vez con la orden y el caso ejecutados.
use crate::{contratos::Contenido, registro::Error};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, io::Read, path::Path};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Ejemplo {
    pub entrada: String,
    pub unidad: String,
    pub resultado: String,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Escenario {
    pub solicitado: Ejemplo,
    pub probado: Option<Ejemplo>,
    pub caso: String,
    pub evidencia: String,
}
pub type Casos = BTreeMap<String, Escenario>;

pub fn exacto(orden: &[String]) -> bool {
    orden.first().is_some_and(|s| s == "filum:ejemplo")
}

pub fn interprete(ruta: &str) -> Option<&'static str> {
    match Path::new(ruta).extension()?.to_str()? {
        "js" | "cjs" | "mjs" => Some("node"),
        "py" => Some("python3"),
        _ => None,
    }
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Cobertura {
    Directa,
    Parcial,
    Pendiente,
}

impl Ejemplo {
    fn completo(&self) -> bool {
        [&self.entrada, &self.unidad, &self.resultado]
            .iter()
            .all(|s| !s.trim().is_empty() && s.len() <= 1024)
    }
}

pub fn validar(c: &Contenido) -> Result<(), Error> {
    for (k, orden) in &c.procedimientos {
        if exacto(orden) {
            let [_, ruta] = orden.as_slice() else {
                return Err(Error::Entrada(
                    "El ejemplo necesita un único programa del proyecto.".into(),
                ));
            };
            if interprete(ruta).is_none()
                || !crate::agentes::contexto::relativa(ruta)
                || !c.impacto.iter().any(|i| i.ruta == *ruta)
                || prevista(c, k) != Cobertura::Directa
                || [
                    &c.escenarios[k].solicitado.entrada,
                    &c.escenarios[k].solicitado.resultado,
                ]
                .iter()
                .any(|v| !serde_json::from_str::<serde_json::Value>(v).is_ok_and(|x| !x.is_null()))
            {
                return Err(Error::Entrada("El ejemplo necesita entrada y resultado JSON revisables y un programa JS o Python dentro del alcance.".into()));
            }
        }
    }
    for (k, escenario) in &c.escenarios {
        if !(1..=c.criterios.len()).any(|i| *k == format!("K{i}"))
            || !escenario.solicitado.completo()
            || escenario.probado.as_ref().is_some_and(|p| !p.completo())
            || escenario.caso.len() > 240
            || escenario.caso.chars().any(char::is_control)
            || escenario.evidencia.len() > 1024
        {
            return Err(Error::Entrada("Cada ejemplo necesita un criterio, una entrada, una unidad y un resultado esperado.".into()));
        }
    }
    Ok(())
}

pub fn prevista(c: &Contenido, k: &str) -> Cobertura {
    let Some(e) = c.escenarios.get(k) else {
        return Cobertura::Pendiente;
    };
    if !c.procedimientos.get(k).is_some_and(|cmd| !cmd.is_empty()) || e.probado.is_none() {
        Cobertura::Pendiente
    } else if e.probado.as_ref() != Some(&e.solicitado)
        || e.caso.trim().is_empty()
        || e.evidencia.trim().is_empty()
    {
        Cobertura::Parcial
    } else {
        Cobertura::Directa
    }
}

pub fn resumen(c: &Contenido) -> BTreeMap<String, Cobertura> {
    (1..=c.criterios.len())
        .map(|n| {
            let k = format!("K{n}");
            let nivel = prevista(c, &k);
            (k, nivel)
        })
        .collect()
}

fn nombre_verde(linea: &str) -> Option<&str> {
    let l = linea.trim();
    if let Some(ok) = l.strip_prefix("ok ") {
        let (numero, nombre) = ok.split_once(" - ")?;
        numero.parse::<usize>().ok()?;
        return Some(nombre);
    }
    if let Some(nombre) = l.strip_prefix("✔ ") {
        return nombre.rsplit_once(" (").map(|v| v.0);
    }
    if let Some(test) = l.strip_prefix("test ") {
        return test.strip_suffix(" ... ok");
    }
    l.strip_suffix(" PASSED")
}

pub fn observada(c: &Contenido, k: &str, orden: Option<&Vec<String>>, log: &Path) -> Cobertura {
    if orden.is_none() || c.procedimientos.get(k) != orden {
        return Cobertura::Pendiente;
    }
    let prevista = prevista(c, k);
    if prevista != Cobertura::Directa {
        return prevista;
    }
    let e = &c.escenarios[k];
    let Ok(f) = std::fs::File::open(log) else {
        return Cobertura::Pendiente;
    };
    let mut texto = String::new();
    let max = 4 * 1024 * 1024;
    if f.take(max + 1).read_to_string(&mut texto).is_err() || texto.len() > max as usize {
        return Cobertura::Pendiente;
    }
    if orden.is_some_and(|a| exacto(a)) {
        return if serde_json::from_str::<serde_json::Value>(&texto)
            .is_ok_and(|v| v["comparado"] == true && v["criterio"] == k)
        {
            Cobertura::Directa
        } else {
            Cobertura::Pendiente
        };
    }
    let cuenta = texto
        .lines()
        .filter_map(nombre_verde)
        .filter(|s| *s == e.caso)
        .take(2)
        .count();
    if cuenta == 1 {
        Cobertura::Directa
    } else {
        Cobertura::Pendiente
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn el_nombre_no_se_confunde_con_una_subcadena_ni_un_caso_omitido() {
        assert_eq!(nombre_verde("ok 2 - registro"), Some("registro"));
        assert_ne!(nombre_verde("ok 2 - registro # SKIP"), Some("registro"));
        assert_eq!(nombre_verde("not ok 2 - registro"), None);
        assert_eq!(nombre_verde("✔ registro (1.2ms)"), Some("registro"));
        assert_eq!(nombre_verde("test registro ... ok"), Some("registro"));
        assert_eq!(nombre_verde("texto registro"), None);
    }
}
