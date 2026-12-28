pub(crate) mod proyecto;
use crate::registro::{self, Error};
use crate::semantica::{self, Flujo, Relacion, Responsabilidad};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::Write,
    path::{Component, Path, PathBuf},
};
use tempfile::NamedTempFile;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Paso {
    pub id: String,
    pub tipo: Tipo,
    pub nombre: String,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub regla: String,
    #[serde(default)]
    pub motivo: String,
    #[serde(default)]
    pub borrador: String,
    #[serde(default)]
    pub fuente: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Tipo {
    Accion,
    Decision,
    Resultado,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Conexion {
    pub id: String,
    pub desde: String,
    pub hasta: String,
    pub etiqueta: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Documento {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub disenos: BTreeMap<String, crate::experiencia::Diseno>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ejecuciones: Vec<Recibo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub contratos: Vec<crate::contratos::Contrato>,
    pub formato: u8,
    pub id: String,
    pub pasos: Vec<Paso>,
    pub conexiones: Vec<Conexion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pendiente: Option<Propuesta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ultima: Option<Intervencion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mapa: Option<MapaDocumento>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub niveles: BTreeMap<String, Nivel>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub subflujos: Vec<Subflujo>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Resultado {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cobertura: Option<crate::escenarios::Cobertura>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estado_procedimiento: Option<String>,
    pub id: String,
    pub criterio: String,
    pub procedimiento: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub entradas: crate::ejecuciones::entradas::Huellas,
    pub estado: String,
    pub detalle: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Captura {
    pub cuando_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anterior: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Diagnostico {
    pub accion: String,
    pub ruta: String,
    pub estado: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Recibo {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub diagnosticos: Vec<Diagnostico>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) traza: Option<crate::ejecuciones::traza::Traza>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captura: Option<Captura>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub fuentes_aplicadas: BTreeMap<String, Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aceptacion_humana: Option<String>,
    pub intento: String,
    pub contrato: String,
    pub revision: u32,
    pub sello: String,
    pub partida: crate::procedencia::Base,
    pub probado: crate::procedencia::Base,
    pub arbol: Option<String>,
    pub estado: String,
    pub criterios: Vec<Resultado>,
    pub artefactos: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MapaDocumento {
    pub version: String,
    pub acciones: BTreeMap<String, Ficha>,
    pub raices: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub responsabilidades: Vec<Responsabilidad>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relaciones: Vec<Relacion>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ResumenAccion {
    pub entrada: String,
    pub resultado: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Ficha {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lenguaje: Option<crate::experiencia::Lenguaje>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profundidad: Option<crate::profundidad::Revision>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resumen: Option<ResumenAccion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ejemplo: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub controles: Vec<String>,
    pub id: String,
    pub nombre: String,
    #[serde(default)]
    pub subacciones: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flujo: Option<Flujo>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Subflujo {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub padre: Option<String>,
    pub paso: String,
    pub dibujo: Nivel,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Nivel {
    pub pasos: Vec<Paso>,
    pub conexiones: Vec<Conexion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pendiente: Option<Propuesta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ultima: Option<Intervencion>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Grafo {
    pub pasos: Vec<Paso>,
    pub conexiones: Vec<Conexion>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Propuesta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agente: Option<String>,
    pub id: String,
    pub resumen: String,
    pub base: Grafo,
    pub resultado: Grafo,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Intervencion {
    #[serde(flatten)]
    pub cambio: Propuesta,
    #[serde(default)]
    pub editados: BTreeMap<String, Vec<String>>,
}

impl Documento {
    pub fn aplicar(&mut self, p: Propuesta) {
        self.pasos.clone_from(&p.resultado.pasos);
        self.conexiones.clone_from(&p.resultado.conexiones);
        self.formato = self.formato.max(2);
        self.ultima = Some(Intervencion {
            cambio: p,
            editados: Default::default(),
        });
    }

    pub fn grafo(&self) -> Grafo {
        Grafo {
            pasos: self.pasos.clone(),
            conexiones: self.conexiones.clone(),
        }
    }
}
fn entrada(msg: &str) -> Error {
    Error::Entrada(msg.into())
}
pub fn validar(d: &Documento) -> Result<(), Error> {
    if !matches!(d.formato, 1..=10)
        || (d.formato < 10 && !d.subflujos.is_empty())
        || (d.formato < 6 && !d.ejecuciones.is_empty())
        || (d.formato < 5 && !d.contratos.is_empty())
        || (d.formato == 1 && d.ultima.is_some())
        || (d.formato < 3 && (d.mapa.is_some() || !d.niveles.is_empty()))
        || (d.mapa.is_none() && !d.niveles.is_empty())
        || d.id.trim().is_empty()
    {
        return Err(entrada("Formato o identidad del documento inválidos."));
    }
    crate::experiencia::validar(d)?;
    crate::contratos::validar(&d.contratos)?;
    if d.formato < 9
        && (d.ejecuciones.iter().any(|r| r.traza.is_some())
            || d.contratos
                .iter()
                .flat_map(|c| &c.revisiones)
                .any(|v| !v.contenido.ubicaciones.is_empty()))
    {
        return Err(entrada(
            "El seguimiento de criterios requiere un documento v9.",
        ));
    }
    if d.formato < 8
        && d.contratos
            .iter()
            .flat_map(|c| &c.revisiones)
            .any(|r| !r.contenido.entradas.is_empty())
    {
        return Err(entrada(
            "Las entradas declaradas requieren un documento v8.",
        ));
    }
    let mut intentos = HashSet::new();
    for r in &d.ejecuciones {
        let huella = |h: &str| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit());
        if uuid::Uuid::parse_str(&r.intento).is_err()
            || !intentos.insert(&r.intento)
            || r.captura.as_ref().is_some_and(|f| {
                d.formato < 8
                    || f.cuando_ms > 8_640_000_000_000_000
                    || f.anterior
                        .as_ref()
                        .is_some_and(|i| i == &r.intento || uuid::Uuid::parse_str(i).is_err())
            })
            || r.fuentes_aplicadas.iter().any(|(ruta, h)| {
                ruta.is_empty()
                    || !Path::new(ruta)
                        .components()
                        .all(|p| matches!(p, Component::Normal(_)))
                    || h.as_deref().is_some_and(|v| !huella(v))
            })
            || !huella(&r.sello)
            || r.arbol.as_deref().is_some_and(|h| !huella(h))
            || !r.artefactos.values().all(|h| huella(h))
            || r.diagnosticos.len() > 6
            || r.diagnosticos.iter().enumerate().any(|(i, d)| {
                !matches!(
                    d.accion.as_str(),
                    "sintaxis_js" | "sintaxis_python" | "revisar_diff"
                ) || !crate::agentes::contexto::relativa(&d.ruta)
                    || !matches!(d.estado.as_str(), "pasó" | "falló" | "pendiente")
                    || !r
                        .artefactos
                        .contains_key(&format!("diagnostico-{}.log", i + 1))
            })
            || r.aceptacion_humana
                .as_deref()
                .is_some_and(|e| !matches!(e, "pendiente" | "aceptada" | "rechazada"))
            || r.criterios.iter().enumerate().any(|(i, k)| {
                k.id != format!("K{}", i + 1)
                    || k.estado_procedimiento
                        .as_deref()
                        .is_some_and(|s| !matches!(s, "pasó" | "falló" | "pendiente"))
                    || (k.estado == "pasó"
                        && k.cobertura
                            .is_some_and(|c| c != crate::escenarios::Cobertura::Directa))
                    || k.entradas
                        .values()
                        .any(|h| h.as_ref().map_or(k.estado != "pendiente", |h| !huella(h)))
                    || !matches!(k.estado.as_str(), "pasó" | "falló" | "pendiente")
            })
        {
            return Err(entrada("El recibo de ejecución es inválido."));
        }
        let contrato = d.contratos.iter().find(|c| c.id == r.contrato);
        if r.criterios.iter().any(|k| !k.entradas.is_empty())
            && (r.captura.is_none() || contrato.is_none())
        {
            return Err(entrada("Falta el acuerdo de las entradas del recibo."));
        }
        if r.traza.is_some() && contrato.is_none() {
            return Err(entrada("Falta el acuerdo del recibo."));
        }
        if let Some(c) = contrato {
            let vigente = c
                .revisiones
                .iter()
                .find(|rev| rev.numero == r.revision && rev.sello.as_ref() == Some(&r.sello));
            if !vigente.is_some_and(|rev| {
                r.traza.as_ref().is_none_or(|t| t.validar(r, rev))
                    && r.criterios.iter().all(|k| {
                        if k.cobertura == Some(crate::escenarios::Cobertura::Directa)
                            && crate::escenarios::prevista(&rev.contenido, &k.id)
                                != crate::escenarios::Cobertura::Directa
                        {
                            return false;
                        }
                        let rutas = rev
                            .contenido
                            .entradas
                            .get(&k.id)
                            .map(Vec::as_slice)
                            .unwrap_or_default();
                        k.entradas.len() == rutas.len()
                            && rutas.iter().all(|p| k.entradas.contains_key(p))
                    })
                    && rev
                        .contenido
                        .criterios
                        .iter()
                        .eq(r.criterios.iter().map(|k| &k.criterio))
            }) {
                return Err(entrada(
                    "El recibo no corresponde a los criterios de su revisión.",
                ));
            }
        }
    }
    validar_grafo(&d.pasos, &d.conexiones)?;
    for p in d.pendiente.iter().chain(d.ultima.iter().map(|u| &u.cambio)) {
        validar_grafo(&p.base.pasos, &p.base.conexiones)?;
        validar_grafo(&p.resultado.pasos, &p.resultado.conexiones)?;
    }
    if let Some(mapa) = &d.mapa {
        if mapa.version.trim().is_empty()
            || mapa.raices.iter().any(|id| !mapa.acciones.contains_key(id))
            || mapa.acciones.iter().any(|(id, ficha)| {
                id.is_empty() || id != &ficha.id || ficha.nombre.trim().is_empty()
            })
        {
            return Err(entrada("El mapa contiene una ficha o raíz inválida."));
        }
        if d.formato < 4 && semantica::presente(mapa) {
            return Err(entrada("El mapa estructurado requiere el formato 4."));
        }
        semantica::validar(mapa)?;
    }
    // Los padres se crean antes que sus hijos. Una sola pasada excluye ciclos,
    // dos interiores para la misma figura y referencias a una caja eliminada.
    let mut niveles = BTreeMap::<&str, &Nivel>::new();
    let mut duenos = HashSet::new();
    for s in &d.subflujos {
        let pasos = match s.padre.as_deref() {
            None => Some(&d.pasos),
            Some(id) => niveles.get(id).map(|n| &n.pasos),
        };
        if uuid::Uuid::parse_str(&s.id).is_err()
            || !pasos.is_some_and(|ps| ps.iter().any(|p| p.id == s.paso))
            || !duenos.insert((&s.padre, &s.paso))
            || niveles.insert(&s.id, &s.dibujo).is_some()
        {
            return Err(entrada(
                "Revisa la identidad y el paso de origen del subflujo.",
            ));
        }
    }
    for nivel in d
        .niveles
        .values()
        .chain(d.subflujos.iter().map(|s| &s.dibujo))
    {
        validar_grafo(&nivel.pasos, &nivel.conexiones)?;
        for p in nivel
            .pendiente
            .iter()
            .chain(nivel.ultima.iter().map(|u| &u.cambio))
        {
            validar_grafo(&p.base.pasos, &p.base.conexiones)?;
            validar_grafo(&p.resultado.pasos, &p.resultado.conexiones)?;
        }
    }
    Ok(())
}
pub fn validar_grafo(pasos: &[Paso], conexiones: &[Conexion]) -> Result<(), Error> {
    let mut ids = HashSet::new();
    for p in pasos {
        if p.id.is_empty()
            || !ids.insert(&p.id)
            || p.nombre.trim().is_empty()
            || !p.x.is_finite()
            || !p.y.is_finite()
            || !(0.0..=20000.0).contains(&p.x)
            || !(0.0..=20000.0).contains(&p.y)
            || Path::new(&p.fuente)
                .components()
                .any(|v| !matches!(v, Component::Normal(_) | Component::CurDir))
        {
            return Err(entrada(
                "Paso inválido: revisa identidad, nombre, posición y fuente relativa.",
            ));
        }
    }
    let pasos = ids.clone();
    for c in conexiones {
        if c.id.is_empty()
            || !ids.insert(&c.id)
            || !pasos.contains(&c.desde)
            || !pasos.contains(&c.hasta)
        {
            return Err(entrada(
                "Conexión sin extremos válidos o con identidad repetida.",
            ));
        }
    }
    Ok(())
}
#[derive(Deserialize)]
pub struct Archivo {
    pub nombre: String,
    pub rama: String,
}
pub(crate) fn ruta(repo: &Path, nombre: &str) -> Result<PathBuf, Error> {
    if nombre.contains('/') {
        return proyecto::registrada(repo, nombre);
    }
    let p = Path::new(nombre);
    if p.file_name() != Some(p.as_os_str())
        || p.extension().and_then(|s| s.to_str()) != Some("filum")
        || nombre.starts_with('.')
    {
        return Err(entrada(
            "Elige un nombre de archivo con extensión .filum en esta carpeta.",
        ));
    }
    if nombre.contains(['\\', ':']) || nombre.chars().any(char::is_control) {
        return Err(entrada("Usa un nombre de pizarra local."));
    }
    let dest = repo.join(p);
    registro::comprobar_tipo(&dest, false)?;
    Ok(dest)
}
async fn disco<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<Json<T>, Error> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| Error::Archivo("Operación interrumpida.".into()))?
        .map(Json)
}
#[derive(Serialize)]
pub struct Catalogo {
    practica: bool,
    repo: PathBuf,
    rama: String,
    archivos: Vec<String>,
    avisos: Vec<String>,
    ignorados: Vec<String>,
    con_repo: bool,
    legado: bool,
    inicial: Option<String>,
}
pub async fn listar(
    State(repo): State<PathBuf>,
    axum::Extension(inicial): axum::Extension<Option<String>>,
) -> Result<Json<Catalogo>, Error> {
    disco(move || {
        let rama = registro::rama_documento(&repo)?;
        let con_repo = rama != registro::ARCHIVO_LOCAL;
        let mut archivos = Vec::new();
        for entry in fs::read_dir(&repo)? {
            let e = entry?;
            let nombre = e.file_name().to_string_lossy().into_owned();
            if e.file_type()?.is_file() && ruta(&repo, &nombre).is_ok() {
                archivos.push(nombre)
            }
        }
        let (ignorados, avisos) = if con_repo {
            proyecto::incluir(&repo, &mut archivos)
        } else {
            archivos.sort();
            (vec![], vec![])
        };
        let legado = con_repo && repo.join(".filum/taller.json").is_file();
        registro::confirmar_documento(&repo, &rama)?;
        let practica = con_repo && crate::practica::es_pedido(&repo);
        Ok(Catalogo {
            practica,
            repo,
            rama,
            archivos,
            ignorados,
            avisos,
            con_repo,
            legado,
            inicial,
        })
    })
    .await
}
#[derive(Serialize)]
pub struct Lectura {
    documento: Documento,
    base: String,
}
fn leer(path: &Path) -> Result<Lectura, Error> {
    let base = fs::read_to_string(path)?;
    let mut documento = serde_json::from_str(&base)
        .map_err(|e| Error::Entrada(format!("Documento ilegible: {e}")))?;
    validar(&documento)?;
    crate::experiencia::revisar(&mut documento);
    Ok(Lectura { documento, base })
}
pub(crate) fn guardado(raiz: &Path, nombre: &str) -> Result<(Documento, String), Error> {
    let path = ruta(raiz, nombre)?;
    if !path.is_file() {
        return Err(entrada("Guarda primero la pizarra del proyecto."));
    }
    let r = leer(&path)?;
    Ok((r.documento, crate::procedencia::sha(r.base.as_bytes())))
}
pub async fn abrir(
    State(repo): State<PathBuf>,
    Json(a): Json<Archivo>,
) -> Result<Json<Lectura>, Error> {
    disco(move || {
        let r = leer(&ruta(&repo, &a.nombre)?)?;
        registro::confirmar_documento(&repo, &a.rama)?;
        Ok(r)
    })
    .await
}
#[derive(Deserialize)]
pub struct Escritura {
    #[serde(flatten)]
    archivo: Archivo,
    base: Option<String>,
    sustituye_id: Option<String>,
    documento: Documento,
}
pub async fn guardar(
    State(repo): State<PathBuf>,
    Json(mut e): Json<Escritura>,
) -> Result<Json<Lectura>, Error> {
    disco(move || {
        validar(&e.documento)?;
        e.documento.formato = e.documento.formato.max(7);
        crate::experiencia::revisar(&mut e.documento);
        let _lock = registro::bloquear_documento(&repo, &e.archivo.rama)?;
        let path = ruta(&repo, &e.archivo.nombre)?;
        let anterior = match fs::read_to_string(&path) {
            Ok(s) => Some(s),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        if anterior != e.base {
            return Err(Error::ConflictoDocumento);
        }
        if let Some(s) = &anterior {
            let previo: Documento =
                serde_json::from_str(s).map_err(|_| entrada("El documento previo es ilegible."))?;
            if previo.id != e.documento.id && e.sustituye_id.as_ref() != Some(&previo.id) {
                return Err(entrada("Cambió la identidad del documento."));
            }
        }
        let base = serde_json::to_string_pretty(&e.documento)
            .map_err(|err| Error::Archivo(err.to_string()))?
            + "\n";
        let mut temp =
            NamedTempFile::new_in(path.parent().ok_or_else(|| entrada("Falta la carpeta."))?)?;
        temp.write_all(base.as_bytes())?;
        temp.as_file().sync_all()?;
        registro::confirmar_documento(&repo, &e.archivo.rama)?;
        if ruta(&repo, &e.archivo.nombre)? != path {
            return Err(Error::ConflictoDocumento);
        }
        if anterior.is_none() {
            temp.persist_noclobber(path).map_err(|e| {
                if e.error.kind() == std::io::ErrorKind::AlreadyExists {
                    Error::ConflictoDocumento
                } else {
                    e.error.into()
                }
            })?;
        } else {
            // Otros talleres respetan el bloqueo. Un editor ajeno a Filum
            // puede haber escrito mientras sincronizábamos el temporal.
            match fs::read_to_string(&path) {
                Ok(actual) if Some(&actual) == anterior.as_ref() => (),
                Ok(_) => return Err(Error::ConflictoDocumento),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    return Err(Error::ConflictoDocumento);
                }
                Err(e) => return Err(e.into()),
            }
            registro::confirmar_documento(&repo, &e.archivo.rama)?;
            temp.persist(path).map_err(|e| e.error)?;
        }
        Ok(Lectura {
            base,
            documento: e.documento,
        })
    })
    .await
}
#[derive(Deserialize)]
pub struct Importar {
    rama: String,
}
pub async fn importar(
    State(repo): State<PathBuf>,
    Json(p): Json<Importar>,
) -> Result<Json<registro::Diseno>, Error> {
    disco(move || {
        let d = registro::leer(&repo)?.ok_or_else(|| entrada("No hay una pizarra anterior."))?;
        registro::confirmar_rama(&repo, &p.rama)?;
        Ok(d)
    })
    .await
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::json;
    use std::process::Command;

    #[test]
    fn subflujos_exigen_padre_unico_existente_y_ordenado() {
        let paso = json!({"id":"a","nombre":"Leer","x":2,"y":3,"tipo":"accion"});
        let id = uuid::Uuid::new_v4().to_string();
        let modelo = json!({"id":"d","formato":10,"pasos":[paso],"conexiones":[],
            "subflujos":[{"id":id,"paso":"a","dibujo":{"pasos":[paso],"conexiones":[]}}]});
        let acepta = |m| validar(&serde_json::from_value::<Documento>(m).unwrap()).is_ok();
        assert!(acepta(modelo.clone()));
        for (campo, valor) in [
            ("padre", json!(id)),
            ("paso", json!("ausente")),
            ("id", json!("")),
        ] {
            let mut m = modelo.clone();
            m["subflujos"][0][campo] = valor;
            assert!(!acepta(m));
        }
        let mut m = modelo.clone();
        m["formato"] = json!(9);
        assert!(!acepta(m));
        let mut m = modelo.clone();
        m["subflujos"][0]["dibujo"]["conexiones"] =
            json!([{"id":"c","desde":"a","hasta":"otro","etiqueta":""}]);
        assert!(!acepta(m));
        let mut m = modelo.clone();
        let mut otro = modelo["subflujos"][0].clone();
        otro["id"] = json!(uuid::Uuid::new_v4().to_string());
        m["subflujos"].as_array_mut().unwrap().push(otro);
        assert!(!acepta(m.clone()));
        m["subflujos"][1]["padre"] = json!(id);
        assert!(acepta(m));
    }

    #[test]
    fn abre_un_archivo_historico_sin_sintesis_implicita() {
        // La máquina donde se ejecutan las pruebas puede ser otra.
        let temporal = tempfile::tempdir().unwrap();
        let path = temporal.path().join("mapa-filum.filum");
        let original = include_bytes!("../tests/muestras/legado-v3.json");
        fs::write(&path, original).unwrap();
        let documento = leer(&path).unwrap().documento;
        assert_eq!(documento.formato, 3);
        assert_eq!(fs::read(&path).unwrap(), original.as_slice());
        assert!(!semantica::presente(documento.mapa.as_ref().unwrap()));
    }

    #[tokio::test]
    async fn guarda_y_reabre_el_formato_cuatro_sin_perder_la_procedencia() {
        let temporal = tempfile::tempdir().unwrap();
        let repo = temporal.path().to_owned();
        assert!(
            Command::new("git")
                .args(["init", "-q", "-b", "main"])
                .current_dir(&repo)
                .status()
                .unwrap()
                .success()
        );
        let archivo = || Archivo {
            nombre: "nuevo.filum".into(),
            rama: "main".into(),
        };
        let fuente = json!({ "ruta": "src/lib.rs", "linea": 1, "rol": "responsable", "huella": "a".repeat(64) });
        let mut modelo = json!({
            "id": "doc", "formato": 4, "pasos": [], "conexiones": [],
            "mapa": {"version": "rev", "raices": ["leer"], "acciones": {
                "leer": {"id":"leer","nombre":"Leer", "flujo": {
                    "inicio":"recibir","pasos":[
                        {"id":"recibir","nombre":"Recibir la petición","tipo":"accion"},
                        {"id":"responder","nombre":"Responder","tipo":"resultado"}
                    ],"relaciones":[{"id":"salida","tipo":"secuencia","desde":"recibir","hasta":"responder","etiqueta":"Responde","fuentes":[fuente]}]
                }}
            }}
        });
        let documento: Documento = serde_json::from_value(modelo.clone()).unwrap();
        let Json(guardado) = guardar(
            State(repo.clone()),
            Json(Escritura {
                archivo: archivo(),
                base: None,
                sustituye_id: None,
                documento: documento.clone(),
            }),
        )
        .await
        .unwrap();
        let Json(abierto) = abrir(State(repo.clone()), Json(archivo())).await.unwrap();
        assert_eq!(
            abierto.documento,
            Documento {
                formato: 7,
                ..documento
            }
        );
        assert_eq!(abierto.base, guardado.base);

        modelo["mapa"]["acciones"]["leer"]["flujo"]["relaciones"][0]["hasta"] = json!("otro");
        let invalido: Documento = serde_json::from_value(modelo).unwrap();
        assert!(matches!(guardar(State(repo.clone()), Json(Escritura {
            archivo: archivo(), base: Some(abierto.base), sustituye_id: None, documento: invalido.clone()
        })).await, Err(Error::Entrada(m)) if m.contains("extremo desconocido")));
        let destino = repo.join("nuevo.filum");
        assert_eq!(fs::read_to_string(&destino).unwrap(), guardado.base);
        fs::write(&destino, serde_json::to_string(&invalido).unwrap()).unwrap();
        assert!(
            matches!(abrir(State(repo), Json(archivo())).await, Err(Error::Entrada(m)) if m.contains("extremo desconocido"))
        );
    }
}
