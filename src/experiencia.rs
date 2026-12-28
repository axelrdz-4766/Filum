//! Vistas auxiliares. La ficha observada y el contrato aprobado conservan su identidad.
use crate::{
    documentos::{self, Documento, Ficha, Grafo, Intervencion},
    procedencia::sha,
    registro::Error,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Texto {
    pub nombre: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub explicacion: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alias: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lenguaje {
    pub huella: String,
    pub textos: BTreeMap<String, Texto>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub revisar: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Diseno {
    pub version: String,
    // Sólo elementos modificados y extremos de las conexiones afectadas.
    pub antes: Grafo,
    pub despues: Grafo,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ultima: Option<Intervencion>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Uso {
    Crear,
    Modificar,
    Consultar,
    Comprobar,
    Revisar,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Impacto {
    pub ruta: String,
    pub uso: Uso,
    pub razon: String,
}
fn error(m: &str) -> Error {
    Error::Entrada(m.to_owned())
}
pub fn impacto(filas: &[Impacto]) -> Result<(), Error> {
    let mut rutas = HashSet::new();
    for i in filas {
        if i.ruta.contains(['\\', ':', '\0'])
            || i.ruta.split('/').any(|s| matches!(s, "" | "." | ".."))
            || !rutas.insert(&i.ruta)
            || i.razon.trim().is_empty()
        {
            return Err(error(
                "El impacto requiere rutas relativas únicas y una razón por archivo.",
            ));
        }
    }
    Ok(())
}

pub fn huella(f: &Ficha) -> String {
    let mut datos = serde_json::json!(f);
    let campos = datos.as_object_mut().expect("ficha serializada");
    for campo in ["lenguaje", "motivo", "x", "y"] {
        campos.remove(campo);
    }
    sha(datos.to_string().as_bytes())
}

pub fn revisar(d: &mut Documento) {
    if let Some(mapa) = &mut d.mapa {
        for f in mapa.acciones.values_mut().filter(|f| f.lenguaje.is_some()) {
            let h = huella(f);
            if let Some(l) = &mut f.lenguaje {
                l.revisar = h != l.huella;
            }
        }
    }
}
pub fn validar_lenguaje(f: &Ficha, l: &Lenguaje) -> Result<(), Error> {
    let actual = huella(f) == l.huella;
    if l.huella.len() != 64
        || !l.huella.bytes().all(|b| b.is_ascii_hexdigit())
        || l.textos.is_empty()
    {
        return Err(error("Explicación sin huella o sin textos."));
    }
    for (k, t) in &l.textos {
        let coincide = match k.split_once(':') {
            None if k == "accion" => true,
            Some(("paso", id)) if !id.is_empty() => f
                .flujo
                .as_ref()
                .is_some_and(|g| g.pasos.iter().any(|p| p.id == id)),
            Some(("relacion", id)) if !id.is_empty() => f
                .flujo
                .as_ref()
                .is_some_and(|g| g.relaciones.iter().any(|r| r.id == id)),
            _ => return Err(error("Tipo de texto desconocido.")),
        };
        if (actual && !coincide)
            || t.nombre.trim().is_empty()
            || t.nombre.chars().count() > 120
            || t.explicacion.chars().count() > 1000
            || t.alias.len() > 16
            || t.alias
                .iter()
                .any(|a| a.trim().is_empty() || a.chars().count() > 120)
        {
            return Err(error(
                "Revisa el texto breve y la identidad de su elemento.",
            ));
        }
    }
    Ok(())
}

pub fn validar(d: &Documento) -> Result<(), Error> {
    let mut extension = !d.disenos.is_empty()
        || d.contratos
            .iter()
            .flat_map(|c| &c.revisiones)
            .any(|r| !r.contenido.impacto.is_empty());
    if let Some(m) = &d.mapa {
        for f in m.acciones.values() {
            if let Some(l) = &f.lenguaje {
                extension = true;
                validar_lenguaje(f, l)?;
            }
        }
    }
    if extension && d.formato < 7 {
        return Err(error(
            "Las vistas, los diseños y el impacto requieren formato 7.",
        ));
    }
    for (id, plan) in &d.disenos {
        if id.trim().is_empty()
            || d.mapa.is_none()
            || plan.version.trim().is_empty()
            || d.mapa
                .as_ref()
                .is_some_and(|m| m.version == plan.version && !m.acciones.contains_key(id))
        {
            return Err(error("Identifica la acción y versión del diseño."));
        }
        for g in [&plan.antes, &plan.despues].into_iter().chain(
            plan.ultima
                .iter()
                .flat_map(|u| [&u.cambio.base, &u.cambio.resultado]),
        ) {
            documentos::validar_grafo(&g.pasos, &g.conexiones)?;
            if g.pasos.iter().any(|p| p.fuente.contains(['\\', ':', '\0'])) {
                return Err(error("Fuente del diseño inválida."));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn conserva_la_explicacion_si_cambia_la_condicion_o_la_fuente() {
        let mut f:Ficha=serde_json::from_value(json!({"id":"a","nombre":"Leer","fuentes":[{"ruta":"a.rs","huella":"a"}],"flujo":{"inicio":"p","pasos":[{"id":"p","tipo":"decision","nombre":"¿Vacío?","regla":"n == 0"}],"relaciones":[]}})).unwrap();
        let original = huella(&f);
        f.lenguaje = Some(
            serde_json::from_value(
                json!({"huella":original,"textos":{"paso:p":{"nombre":"¿Faltan datos?"}}}),
            )
            .unwrap(),
        );
        let mut d:Documento=serde_json::from_value(json!({"id":"d","formato":7,"pasos":[],"conexiones":[],"mapa":{"version":"v","raices":["a"],"acciones":{"a":f}}})).unwrap();
        for (cambio, espera) in [(0, false), (1, true), (2, true), (3, false)] {
            let f = d.mapa.as_mut().unwrap().acciones.get_mut("a").unwrap();
            f.extra.get_mut("fuentes").unwrap()[0]["huella"] =
                json!(if cambio == 1 { "b" } else { "a" });
            f.flujo.as_mut().unwrap().pasos[0].regla =
                Some(if cambio == 2 { "n <= 0" } else { "n == 0" }.into());
            revisar(&mut d);
            let l = d.mapa.as_ref().unwrap().acciones["a"]
                .lenguaje
                .as_ref()
                .unwrap();
            assert_eq!(l.revisar, espera);
            assert_eq!(l.textos["paso:p"].nombre, "¿Faltan datos?");
        }
    }
}
