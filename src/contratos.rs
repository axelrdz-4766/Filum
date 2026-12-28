use crate::registro::Error;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::path::{Component, Path};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Cita {
    pub ruta: String,
    pub linea: Option<u64>,
    pub simbolo: Option<String>,
    pub huella: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SalidaActual {
    pub conexion: String,
    pub etiqueta: String,
    pub destino_id: String,
    pub resultado: String,
}

/// Una referencia dentro del archivo. El nombre y las fuentes son una fotografía recuperable.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Origen {
    pub nivel: String,
    pub elemento: String,
    pub tipo: String,
    pub nombre: String,
    pub hoy: String,
    pub fuentes: Vec<Cita>,
    pub salidas: Vec<SalidaActual>,
}

impl Origen {
    pub fn mismo_elemento(&self, otro: &Self) -> bool {
        self.nivel == otro.nivel && self.elemento == otro.elemento && self.tipo == otro.tipo
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SalidaPropuesta {
    pub etiqueta: String,
    pub resultado: String,
    /// ID de un paso existente en el nivel. Omitir para proponer un resultado nuevo.
    pub destino_id: Option<String>,
}

/// Una ubicación propuesta debe pertenecer al origen de esta revisión.
/// La acción se identifica con interior:<id> y la salida por ID de conexión.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Ubicacion {
    pub nivel: String,
    pub elemento: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub salida: Option<String>,
}

fn validar_ubicaciones(r: &Revision) -> Result<(), Error> {
    for (k, u) in &r.contenido.ubicaciones {
        if !(1..=r.contenido.criterios.len()).any(|n| *k == format!("K{n}"))
            || !r.origenes.iter().any(|o| {
                o.nivel == u.nivel
                    && o.elemento == u.elemento
                    && u.salida
                        .as_ref()
                        .is_none_or(|id| o.salidas.iter().any(|s| s.conexion == *id))
            })
        {
            return Err(Error::Entrada(
                "La ubicación debe apuntar a un criterio y un origen o salida de esta revisión."
                    .into(),
            ));
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Contenido {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub escenarios: crate::escenarios::Casos,
    /// Ejecutar únicamente los procedimientos autorizados sin pedir un parche.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub solo_comprobar: bool,
    /// Si se retiró la última fila, el permiso no se convierte en acceso general.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub acotado: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub impacto: Vec<crate::experiencia::Impacto>,
    /// Sustituye las salidas del primer origen solo en la comparación. Ausente para un cambio de texto.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub salidas: Option<Vec<SalidaPropuesta>>,
    pub cambio: String,
    #[serde(default)]
    pub conservar: String,
    #[serde(default)]
    pub criterios: Vec<String>,
    /// Asocia K1, K2, etc. con nivel, elemento y, si existe evidencia, salida del origen.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub ubicaciones: BTreeMap<String, Ubicacion>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    /// Pruebas propuestas por criterio K1, K2… Cada lista empieza por el programa
    /// y sigue con argumentos separados. Sólo para casos que la prueba cubra.
    /// Necesitan autorización local antes de ejecutarse.
    pub procedimientos: BTreeMap<String, Vec<String>>,
    /// Archivos generados que lee cada criterio, por ejemplo K1 con dist/objetivo.txt.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub entradas: crate::ejecuciones::entradas::Declaraciones,
    #[serde(default)]
    pub preguntas: Vec<String>,
    #[serde(default)]
    pub fase: String,
    #[serde(default)]
    pub etapa: String,
    #[serde(default)]
    pub motivo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Revision {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub rechazada: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sello: Option<String>,
    pub numero: u32,
    pub origenes: Vec<Origen>,
    pub contenido: Contenido,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Contrato {
    pub id: String,
    pub peticion: String,
    pub revisiones: Vec<Revision>,
    pub operaciones: BTreeMap<String, u32>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub huellas_operaciones: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub procedencias: BTreeMap<u32, crate::procedencia::Base>,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Vinculo {
    Conservar,
    Agregar,
    Reemplazar,
}

impl Contrato {
    pub fn proponer(
        anterior: Option<&Self>,
        operacion: &str,
        origen: &Origen,
        contenido: Contenido,
        vinculo: Vinculo,
    ) -> Result<Self, Error> {
        if operacion.trim().is_empty() || contenido.cambio.trim().is_empty() {
            return Err(Error::Entrada(
                "Escribe la petición e identifica la operación.".into(),
            ));
        }
        crate::experiencia::impacto(&contenido.impacto)?;
        let mut contrato = anterior.cloned().unwrap_or_else(|| Self {
            id: operacion.to_owned(),
            peticion: contenido.cambio.clone(),
            revisiones: Vec::new(),
            operaciones: BTreeMap::new(),
            huellas_operaciones: BTreeMap::new(),
            procedencias: BTreeMap::new(),
        });
        let mut origenes = contrato
            .revisiones
            .last()
            .map(|r| r.origenes.clone())
            .unwrap_or_default();
        if vinculo == Vinculo::Reemplazar && !origenes.is_empty() {
            origenes.remove(0);
            origenes.retain(|o| !o.mismo_elemento(origen));
            origenes.insert(0, origen.clone());
        }
        if origenes.is_empty()
            || vinculo == Vinculo::Agregar && !origenes.iter().any(|o| o.mismo_elemento(origen))
        {
            origenes.push(origen.clone());
        }
        let numero = match contrato.revisiones.last() {
            Some(r) if r.sello.is_some() || r.rechazada => r.numero + 1,
            Some(r) => r.numero,
            None => 1,
        };
        let revision = Revision {
            rechazada: false,
            numero,
            sello: None,
            origenes,
            contenido,
        };
        if contrato
            .revisiones
            .last()
            .is_some_and(|r| r.numero == numero)
        {
            contrato.revisiones.pop();
        }
        contrato.revisiones.push(revision);
        contrato.operaciones.insert(operacion.to_owned(), numero);
        validar(std::slice::from_ref(&contrato))?;
        Ok(contrato)
    }
}

#[derive(Clone, Serialize)]
pub struct Lectura {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) dependencias: Option<crate::inventario::Dependencias>,
    pub requiere_ejemplos: bool,
    pub cobertura: BTreeMap<String, crate::escenarios::Cobertura>,
    pub contrato_id: String,
    pub numero: u32,
    pub texto: String,
    pub sha256: String,
    pub faltan: Vec<String>,
    pub aprobada: bool,
    #[serde(skip)]
    pub(crate) propone_pruebas: bool,
}

impl Contrato {
    pub fn lectura(&self, numero: u32) -> Result<Lectura, Error> {
        let r = self
            .revisiones
            .iter()
            .find(|r| r.numero == numero)
            .ok_or_else(|| Error::Entrada("No existe esa revisión.".into()))?;
        // El texto mostrado y el sellado se producen juntos, sin incluir el sello ni el nombre de archivo.
        let valores = serde_json::json!({"contrato":self.id,"revision":numero,"peticion_original":self.peticion,
            "origenes":r.origenes,"acuerdo":r.contenido});
        let texto = serde_json::to_string_pretty(&valores)
            .map_err(|e| Error::Archivo(e.to_string()))?
            + "\n";
        let sha256 = Sha256::digest(texto.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let mut faltan = Vec::new();
        if r.rechazada {
            faltan.push("Esta revisión fue rechazada.");
        }
        if r.contenido.fase.trim().is_empty() {
            faltan.push("Indica la fase.");
        }
        if r.contenido.etapa.trim().is_empty() {
            faltan.push("Indica la etapa.");
        }
        if !r.contenido.criterios.iter().any(|s| !s.trim().is_empty()) {
            faltan.push("Añade un criterio observable.");
        }
        if r.contenido.preguntas.iter().any(|s| !s.trim().is_empty()) {
            faltan.push("Resuelve las preguntas abiertas.");
        }
        Ok(Lectura {
            dependencias: None,
            requiere_ejemplos: r
                .contenido
                .procedimientos
                .values()
                .any(|v| crate::escenarios::exacto(v)),
            cobertura: crate::escenarios::resumen(&r.contenido),
            contrato_id: self.id.clone(),
            numero,
            texto,
            sha256,
            faltan: faltan.into_iter().map(str::to_owned).collect(),
            aprobada: r.sello.is_some(),
            propone_pruebas: !r.contenido.procedimientos.is_empty(),
        })
    }

    pub fn vigente(&self) -> Option<u32> {
        self.revisiones
            .iter()
            .rev()
            .find(|r| r.sello.is_some())
            .map(|r| r.numero)
    }
}

pub fn validar(contratos: &[Contrato]) -> Result<(), Error> {
    let mut ids = HashSet::new();
    let mut operaciones = HashSet::new();
    for c in contratos {
        if c.id.trim().is_empty()
            || !ids.insert(&c.id)
            || c.peticion.trim().is_empty()
            || c.revisiones.is_empty()
        {
            return Err(Error::Entrada(
                "Contrato vacío o con identidad duplicada.".into(),
            ));
        }
        for (i, r) in c.revisiones.iter().enumerate() {
            validar_ubicaciones(r)?;
            crate::escenarios::validar(&r.contenido)?;
            crate::experiencia::impacto(&r.contenido.impacto)?;
            crate::ejecuciones::entradas::validar(&r.contenido.entradas, &r.contenido.criterios)?;
            if r.numero as usize != i + 1
                || r.origenes.is_empty()
                || r.contenido.cambio.trim().is_empty()
            {
                return Err(Error::Entrada("Revisión de contrato incompleta.".into()));
            }
            if let Some(salidas) = &r.contenido.salidas
                && salidas
                    .iter()
                    .any(|s| s.resultado.trim().is_empty() || s.etiqueta.trim().is_empty())
            {
                return Err(Error::Entrada(
                    "Cada salida propuesta necesita una etiqueta y un resultado.".into(),
                ));
            }
            if let Some(sello) = &r.sello {
                let lectura = c.lectura(r.numero)?;
                if *sello != lectura.sha256 || !lectura.faltan.is_empty() {
                    return Err(Error::Entrada(
                        "La revisión aprobada difiere de su texto sellado.".into(),
                    ));
                }
            } else if !r.rechazada && i + 1 != c.revisiones.len() {
                return Err(Error::Entrada(
                    "Solo la última revisión puede estar en borrador.".into(),
                ));
            }
            for o in &r.origenes {
                if o.elemento.is_empty()
                    || o.nivel.is_empty()
                    || o.nombre.trim().is_empty()
                    || o.fuentes.iter().any(|f| {
                        f.ruta.is_empty()
                            || Path::new(&f.ruta)
                                .components()
                                .any(|p| !matches!(p, Component::Normal(_) | Component::CurDir))
                    })
                {
                    return Err(Error::Entrada(
                        "Revisa el origen y las referencias relativas del contrato.".into(),
                    ));
                }
            }
        }
        if c.huellas_operaciones.iter().any(|(id, h)| {
            !c.operaciones.contains_key(id)
                || h.len() != 64
                || !h.bytes().all(|b| b.is_ascii_hexdigit())
        }) || c.operaciones.iter().any(|(id, n)| {
            id.trim().is_empty()
                || !operaciones.insert(id)
                || *n == 0
                || *n as usize > c.revisiones.len()
        }) {
            return Err(Error::Entrada("Operación de contrato inválida.".into()));
        }
    }
    Ok(())
}
