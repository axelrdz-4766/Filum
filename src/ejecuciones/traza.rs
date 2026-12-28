// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Un vínculo representa lo que evalúa un criterio. No atribuye la causa de
//! un fallo a la función, la persona o el perfil que aparece en su recorrido.
use super::*;
use crate::{
    agentes::{Sesion, perfiles::Tipo},
    contratos::{Origen, Ubicacion},
    documentos::{Documento, Recibo},
};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Via {
    Filum,
    Mcp,
    Codex,
    Claude,
    Gemini,
    Ollama,
    Api,
}
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Perfil {
    conexion: Via,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    perfil: Option<String>,
}
impl Perfil {
    pub(super) fn comprobacion() -> Self {
        Self {
            conexion: Via::Filum,
            perfil: None,
        }
    }
    pub(super) fn canal(&self) -> super::encargo::Canal {
        use super::encargo::Canal;
        match self.conexion {
            Via::Mcp => Canal::Mcp,
            Via::Ollama | Via::Api => Canal::Fragmentos,
            Via::Codex | Via::Gemini | Via::Claude => Canal::Captura,
            Via::Filum => unreachable!("Las comprobaciones no producen encargos"),
        }
    }

    pub fn desde(s: Option<&Sesion>) -> Self {
        let Some(s) = s else {
            return Self {
                conexion: Via::Mcp,
                perfil: None,
            };
        };
        let perfil = &s.perfil;
        let conexion = match perfil.tipo {
            Tipo::Codex => Via::Codex,
            Tipo::Claude => Via::Claude,
            Tipo::Gemini => Via::Gemini,
            Tipo::Ollama => Via::Ollama,
            Tipo::Api => Via::Api,
        };
        // Ni el nombre personalizado, ni URL, ni variables, ni alias de credenciales.
        let huella = sha(&serde_json::to_vec(&(&perfil.id, perfil.tipo, &perfil.modelo)).unwrap());
        Self {
            conexion,
            perfil: Some(huella[..16].into()),
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Traza {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) reclamante: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) entregante: Option<String>,
    conexion: Via,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    perfil: Option<String>,
    modo: Modo,
    pub ubicaciones: BTreeMap<String, Ubicacion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copia_aislada: Option<String>,
}

fn objetivos(rev: &Revision) -> BTreeMap<String, Ubicacion> {
    let mut objetivos = rev.contenido.ubicaciones.clone();
    if objetivos.is_empty()
        && rev.contenido.criterios.len() == 1
        && let [o] = rev.origenes.as_slice()
        && o.tipo == "conexion"
        && o.salidas.iter().any(|s| s.conexion == o.elemento)
    {
        objetivos.insert(
            "K1".into(),
            Ubicacion {
                nivel: o.nivel.clone(),
                elemento: o.elemento.clone(),
                salida: Some(o.elemento.clone()),
            },
        );
    }
    objetivos
}
pub(super) fn construir(dir: &Path, i: &Intento) -> Result<Option<Traza>, Error> {
    let Some(perfil) = &i.perfil else {
        return Ok(None);
    };
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    let copia_aislada = if i.modo == Modo::Asistido && i.estado.starts_with("aislado_") {
        let datos: Value = leer(&dir.join("aislamiento.json"))?;
        Some(sha(&serde_json::to_vec(&datos["archivos"]).unwrap()))
    } else {
        None
    };
    Ok(Some(Traza {
        reclamante: i.reclamante.clone(),
        entregante: i.entregante.clone(),
        conexion: perfil.conexion.clone(),
        perfil: perfil.perfil.clone(),
        modo: i.modo,
        ubicaciones: objetivos(&rev),
        copia_aislada,
    }))
}
impl Traza {
    pub fn validar(&self, r: &Recibo, rev: &Revision) -> bool {
        let valida = |s: &str, n| s.len() == n && s.bytes().all(|b| b.is_ascii_hexdigit());
        self.ubicaciones == objetivos(rev)
            && self
                .reclamante
                .as_ref()
                .is_none_or(|h| matches!(self.conexion, Via::Mcp | Via::Filum) && valida(h, 6))
            && self
                .entregante
                .as_ref()
                .is_none_or(|h| self.conexion == Via::Mcp && valida(h, 6))
            && match self.conexion {
                Via::Filum => {
                    rev.contenido.solo_comprobar
                        && self.perfil.is_none()
                        && self.modo == Modo::Controlado
                }
                Via::Mcp => self.perfil.is_none() && self.modo == Modo::Controlado,
                _ => self.perfil.as_ref().is_some_and(|h| valida(h, 16)),
            }
            && self.copia_aislada.as_ref().is_none_or(|h| {
                valida(h, 64) && self.modo == Modo::Asistido && r.estado.starts_with("aislado_")
            })
            && r.captura.is_some()
            && !r.criterios.is_empty()
            && (r.estado != "comprobado"
                || (r.arbol.is_some() && r.criterios.iter().all(|k| k.estado == "pasó")))
    }
}
pub(crate) fn copia(dir: &Path, r: &Recibo) -> bool {
    let Some(h) = r.traza.as_ref().and_then(|v| v.copia_aislada.as_ref()) else {
        return false;
    };
    let copia = dir.join("aislada");
    let archivo = dir.join("aislamiento.json");
    if registro::comprobar_tipo(&copia, true).is_err()
        || registro::comprobar_tipo(&archivo, false).is_err()
    {
        return false;
    }
    let Ok(datos) = leer::<Value>(&archivo) else {
        return false;
    };
    let archivos = &datos["archivos"];
    sha(&serde_json::to_vec(archivos).unwrap()) == *h
        && archivos.as_object().is_some_and(|a| {
            a.iter().all(|(ruta, huella)| {
                parches::camino(&copia, ruta)
                    .and_then(|p| verificacion::digest_archivo(&p))
                    .is_ok_and(|v| huella == &v)
            })
        })
}
pub(crate) fn pertenece(r: &Recibo, o: &Origen) -> bool {
    r.traza.as_ref().is_some_and(|t| {
        t.ubicaciones.values().any(|u| {
            u.nivel == o.nivel
                && (u.elemento == o.elemento || u.salida.as_ref() == Some(&o.elemento))
        })
    })
}
pub(crate) fn fallos(d: &Documento, sel: Option<&Origen>, filas: &[&Recibo]) -> Vec<Value> {
    let mut lista = Vec::new();
    let Some(sel) = sel else { return lista };
    for c in &d.contratos {
        let Some(rev) = c.revisiones.iter().rev().find(|r| r.sello.is_some()) else {
            continue;
        };
        // Las filas ya respetan el contrato e intento solicitados y están
        // ordenadas como el historial. Nunca mezclar detalles de otra entrega.
        let Some(r) = filas
            .iter()
            .find(|r| r.contrato == c.id && Some(&r.sello) == rev.sello.as_ref())
        else {
            continue;
        };
        for k in r.criterios.iter().filter(|x| x.estado == "falló") {
            let u = r.traza.as_ref().and_then(|t| t.ubicaciones.get(&k.id));
            let coincide = u.map_or_else(
                || rev.origenes.iter().any(|o| o.mismo_elemento(sel)),
                |u| {
                    u.nivel == sel.nivel
                        && (u.elemento == sel.elemento || u.salida.as_ref() == Some(&sel.elemento))
                },
            );
            if coincide {
                lista.push(json!({"contrato":r.contrato,"revision":r.revision,"criterio":k.id,"esperado":k.criterio,"observado":k.detalle,"ubicacion":u,"intento":r.intento,"version":r.probado,"arbol":r.arbol}));
                if lista.len() == 12 {
                    return lista;
                }
            }
        }
    }
    lista
}
