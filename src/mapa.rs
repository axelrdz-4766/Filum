use crate::{
    documentos::MapaDocumento,
    inventario,
    registro::{self, Error},
    semantica,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};
use tempfile::NamedTempFile;

use crate::fichas::SKILL;
static SERIAL: Mutex<()> = Mutex::new(());
pub(crate) mod ampliar;
mod guia;
pub(crate) use guia::Guia;
mod cola;
pub(crate) mod lectura;
pub(crate) mod paginas;
static ACTIVOS: LazyLock<Mutex<HashMap<PathBuf, cola::Cola>>> = LazyLock::new(Default::default);

pub fn olvidar_preferencia(sesion: &str) {
    if let Ok(mut activos) = ACTIVOS.lock() {
        for trabajo in activos.values_mut() {
            trabajo.salir(sesion);
        }
    }
}

pub fn solicitar(
    repo: &Path,
    id: &str,
    sesion: &str,
    version: &str,
    accion: &str,
) -> Result<Value, Error> {
    let path = ruta(repo, id)?;
    let _guard = SERIAL.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    let t = leer(&path)?;
    if version != t.inventario["version"]
        || !portada_lista(&t)
        || !sin_revisar(&t).contains(&accion)
    {
        return Err(Error::Conflicto(
            "La acción ya cambió o no está pendiente.".into(),
        ));
    }
    let mut activos = ACTIVOS.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    let cola = activos
        .get_mut(&path)
        .ok_or_else(|| entrada("El mapeo automático ya terminó."))?;
    cola.solicitar(sesion, accion);
    Ok(cola.estado(&revision(&t)))
}
fn entrada(m: &str) -> Error {
    Error::Entrada(m.into())
}
fn ruta(repo: &Path, id: &str) -> Result<PathBuf, Error> {
    if id.is_empty()
        || id.len() > 160
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    {
        return Err(entrada("Identidad de documento inválida"));
    }
    let git = crate::plataforma::programa("git")
        .arg("-C")
        .arg(repo)
        .args(["rev-parse", "--absolute-git-dir"])
        .output()?;
    if !git.status.success() {
        return Err(entrada("Repositorio no disponible"));
    }
    Ok(Path::new(String::from_utf8_lossy(&git.stdout).trim())
        .join("filum-mapas")
        .join(format!("{id}.json")))
}

/// La ubicación identifica al dueño del trabajo en Git. El camino real del
/// dibujo externo nunca se guarda en el proyecto ni se usa para leer código.
pub(crate) fn propietario(repo: &Path, carpeta: &Path, nombre: &str) -> String {
    match carpeta.strip_prefix(repo) {
        Ok(subdir) => subdir.join(nombre).to_string_lossy().into_owned(),
        Err(_) => {
            let origen = carpeta.join(nombre);
            format!(
                ".externa-{}",
                crate::procedencia::sha(origen.as_os_str().as_encoded_bytes())
            )
        }
    }
}

/// Una copia hecha en el explorador conserva los IDs portables. El trabajo local
/// del mapeador pertenece además al archivo que lo inició en este worktree.
pub fn trabajo_de_archivo(
    repo: &Path,
    id: &str,
    nombre: &str,
    iniciar: bool,
) -> Result<Option<String>, Error> {
    let estado = ruta(repo, id)?;
    let marcador = estado.with_extension("archivo");
    fn propietario(path: &Path) -> Result<Option<String>, Error> {
        match fs::read_to_string(path) {
            Ok(valor) => Ok(Some(valor)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }
    let propietario = propietario(&marcador)?;
    if propietario.is_none() && !iniciar {
        return Ok(None);
    }
    let raiz = registro::raiz(repo)?;
    let relativo = repo
        .strip_prefix(&raiz)
        .map_err(|_| entrada("La carpeta cambió de repositorio."))?
        .join(nombre);
    let nombre = relativo
        .to_str()
        .ok_or_else(|| entrada("Nombre de archivo ilegible."))?;
    let dueno = match propietario {
        Some(valor) => valor,
        None => {
            let carpeta = marcador
                .parent()
                .ok_or_else(|| entrada("Falta la carpeta del trabajo."))?;
            fs::create_dir_all(carpeta)?;
            let mut temp = NamedTempFile::new_in(carpeta)?;
            temp.write_all(nombre.as_bytes())?;
            match temp.persist_noclobber(&marcador) {
                Ok(_) => nombre.to_owned(),
                Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => {
                    fs::read_to_string(marcador)?
                }
                Err(e) => return Err(e.error.into()),
            }
        }
    };
    Ok(Some(if dueno == nombre {
        id.to_owned()
    } else {
        let mut huella = Sha256::new();
        huella.update(id);
        huella.update([0]);
        huella.update(nombre);
        let digest: String = huella
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        format!("copia-{digest}")
    }))
}
#[derive(Serialize, Deserialize)]
struct Trabajo {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    previa_auto: Option<String>,
    inventario: Value,
    mapa: Value,
    lotes: HashMap<String, Value>,
    #[serde(default)]
    cambios_de_revision: usize,
    detalle: String,
    #[serde(default)]
    interrumpido: bool,
    #[serde(default)]
    semantico: bool,
}
fn leer(path: &Path) -> Result<Trabajo, Error> {
    serde_json::from_slice(&fs::read(path)?).map_err(|_| entrada("Registro del mapa ilegible"))
}
fn escribir(path: &Path, t: &Trabajo) -> Result<(), Error> {
    let dir = path.parent().ok_or_else(|| entrada("Falta directorio"))?;
    fs::create_dir_all(dir)?;
    let mut f = NamedTempFile::new_in(dir)?;
    serde_json::to_writer(f.as_file_mut(), t).map_err(|_| entrada("Error escribiendo progreso"))?;
    f.as_file().sync_all()?;
    f.persist(path).map_err(|e| e.error)?;
    Ok(())
}
fn lista(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn objeto() -> Value {
    json!({})
}
fn pendientes(t: &Trabajo) -> Vec<&Value> {
    lista(&t.inventario["archivos"])
        .iter()
        .filter(|f| {
            f["ruta"]
                .as_str()
                .is_some_and(|r| t.mapa["cobertura"].get(r).is_none())
        })
        .collect()
}
fn revision(t: &Trabajo) -> String {
    format!(
        "{}-{}",
        t.inventario["version"].as_str().unwrap_or_default(),
        t.lotes.len() + t.cambios_de_revision
    )
}
fn entradas_pendientes(t: &Trabajo) -> Vec<String> {
    lista(&t.inventario["rutas"])
        .iter()
        .filter_map(|r| {
            let clave = format!(
                "{} {} {}",
                r["archivo"].as_str()?,
                r["metodo"].as_str()?,
                r["ruta"].as_str()?
            );
            t.mapa["entradas"].get(&clave).is_none().then_some(clave)
        })
        .collect()
}
// Varias entradas públicas por ficha merecen una comprobación del resultado que ve la persona.
fn agrupaciones(t: &Trabajo) -> std::collections::BTreeMap<&str, Vec<&str>> {
    let mut grupos = std::collections::BTreeMap::<_, Vec<_>>::new();
    if let Some(entradas) = t.mapa["entradas"].as_object() {
        for (ruta, id) in entradas {
            if let Some(id) = id.as_str() {
                grupos.entry(id).or_default().push(ruta.as_str());
            }
        }
    }
    grupos.retain(|id, entradas| entradas.len() > 1 && t.mapa["agrupaciones"].get(*id).is_none());
    grupos
}
fn mapa_documento(mapa: &Value) -> Result<MapaDocumento, Error> {
    MapaDocumento::deserialize(mapa)
        .map_err(|e| Error::Entrada(format!("Mapa estructurado inválido: {e}")))
}
fn sin_revisar(t: &Trabajo) -> Vec<&str> {
    t.mapa["acciones"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, f)| {
            t.semantico && !f["profundidad"].is_object() && f["error_revision"].is_null()
        })
        .map(|(id, _)| id.as_str())
        .collect()
}

fn portada_lista(t: &Trabajo) -> bool {
    let agrupadas: HashSet<_> = lista(&t.mapa["responsabilidades"])
        .iter()
        .flat_map(|g| lista(&g["acciones"]))
        .collect();
    pendientes(t).is_empty()
        && entradas_pendientes(t).is_empty()
        && agrupaciones(t).is_empty()
        && crate::fichas::conectadas(&t.mapa)
        && (!t.semantico
            || lista(&t.mapa["raices"])
                .iter()
                .all(|id| agrupadas.contains(id)))
}

fn sintesis_pendiente(t: &Trabajo) -> Vec<String> {
    if !t.semantico {
        return vec![];
    }
    match mapa_documento(&t.mapa) {
        Ok(mapa) => {
            let huellas = lista(&t.inventario["archivos"])
                .iter()
                .filter_map(|f| Some((f["ruta"].as_str()?, f["huella"].as_str()?)))
                .collect();
            let mut pendientes = semantica::pendientes(&mapa);
            if !sin_revisar(t).is_empty() {
                pendientes.retain(|p| p.ends_with("falta una responsabilidad en la portada"));
            }
            if !mapa.acciones.is_empty() {
                match crate::fichas::sin_camino(&t.mapa){
                    Some(ids) => pendientes.extend(ids.into_iter().map(|id|format!("{id}: sin camino desde la portada. Si se abre por separado añade su ID en raices. Si forma parte de otra ficha, enlázala desde subacciones del padre. Asignarla a un grupo no crea el enlace."))),
                    None=>pendientes.push("Revisa las referencias de raices y subacciones".into()),
                }
            }
            semantica::revisar_vigencia(&mapa, &huellas, &mut pendientes);
            pendientes
        }
        Err(Error::Entrada(mensaje)) => vec![mensaje],
        Err(_) => vec!["Revisa el mapa estructurado".into()],
    }
}
// Las preguntas que exceden las fuentes disponibles siguen visibles en su ficha.
fn preguntas_pendientes(t: &Trabajo) -> Vec<&Value> {
    lista(&t.mapa["pendientes"])
        .iter()
        .filter(|p| {
            !p.as_str().is_some_and(|texto| {
                t.mapa["acciones"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .any(|(_, f)| {
                        (f["profundidad"].is_object() || f["error_revision"].is_string())
                            && (lista(&f["preguntas_abiertas"])
                                .iter()
                                .any(|d| d["pregunta"] == texto)
                                || lista(&f["profundidad"]["limites"])
                                    .iter()
                                    .any(|d| d["pregunta"] == texto))
                    })
            })
        })
        .collect()
}

fn por_revisar(t: &Trabajo) -> usize {
    pendientes(t).len()
        + preguntas_pendientes(t).len()
        + entradas_pendientes(t).len()
        + agrupaciones(t).len()
        + sintesis_pendiente(t).len()
        + sin_revisar(t).len()
}
fn estado(t: &Trabajo, activo: bool) -> Value {
    let falta = pendientes(t).len();
    let sintesis = sintesis_pendiente(t);
    let cola = sin_revisar(t);
    let total = t.mapa["acciones"].as_object().map_or(0, |a| a.len());
    let parciales = t.mapa["acciones"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, f)| {
            !lista(&f["profundidad"]["limites"]).is_empty()
                || !lista(&f["preguntas_abiertas"]).is_empty()
        })
        .count();
    let fallidas = t.mapa["acciones"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, f)| f["error_revision"].is_string())
        .count();
    let publicable = portada_lista(t);
    let etapa = if !publicable {
        "portada"
    } else if !cola.is_empty() {
        "profundidad"
    } else {
        "cierre"
    };
    let listo = fallidas == 0
        && cola.is_empty()
        && parciales == 0
        && crate::fichas::completo(&t.mapa, falta)
        && entradas_pendientes(t).is_empty()
        && agrupaciones(t).is_empty()
        && sintesis.is_empty();
    json!({"estado":if activo{"en_curso"}else if t.interrumpido{"interrumpido"}else if listo{"listo"}else{"parcial"},"detalle":t.detalle,"revision":revision(t),"version":t.inventario["version"],"faltan":falta,"publicable":publicable,"etapa":etapa,"progreso":{"total":total,"revisadas":total-cola.len()-fallidas,"con_limites":parciales,"fallidas":fallidas},"sintesis_pendiente":sintesis,"mapa":t.mapa})
}
pub fn consultar_estado(repo: &Path, id: &str) -> Result<Value, Error> {
    let path = ruta(repo, id)?;
    if !path.try_exists()? {
        return Ok(json!({"estado":"disponible","detalle":"Todavía no se ha iniciado este mapa"}));
    }
    let t = leer(&path)?;
    let cola = ACTIVOS
        .lock()
        .map_err(|_| entrada("Trabajo ocupado"))?
        .get(&path)
        .map(|c| c.estado(&revision(&t)));
    let mut r = estado(&t, cola.is_some());
    if let Some(cola) = cola {
        r["cola"] = cola;
    }
    Ok(r)
}
// Si ya hay un trabajador, un único relevo leerá los bytes efectivos tras su salida.
static RELEVOS: LazyLock<Mutex<HashMap<PathBuf, Actualizacion>>> = LazyLock::new(Default::default);

#[derive(Clone, Serialize, Deserialize)]
pub struct Actualizacion {
    pub archivo: String,
    pub documento: String,
    pub trabajo: String,
    pub version: String,
    pub rama: String,
}
impl Actualizacion {
    pub fn solicitar(
        &self,
        repo: &Path,
        conexiones: &crate::agentes::Conexiones,
    ) -> Result<Value, Error> {
        registro::confirmar_rama(repo, &self.rama)?;
        let trabajo = trabajo_de_archivo(repo, &self.documento, &self.archivo, false)?;
        if trabajo.as_deref() != Some(self.trabajo.as_str()) {
            return Err(entrada(
                "Este documento no tiene su mapa local en esta copia.",
            ));
        }
        iniciar_sobre(repo, &self.trabajo, true, Some(self), conexiones)
    }
}
pub fn iniciar(repo: &Path, id: &str, automatico: bool) -> Result<Value, Error> {
    iniciar_con(repo, id, automatico, &Default::default())
}
pub fn iniciar_con(
    repo: &Path,
    id: &str,
    automatico: bool,
    conexiones: &crate::agentes::Conexiones,
) -> Result<Value, Error> {
    iniciar_sobre(repo, id, automatico, None, conexiones)
}
fn iniciar_sobre(
    repo: &Path,
    id: &str,
    automatico: bool,
    parche: Option<&Actualizacion>,
    conexiones: &crate::agentes::Conexiones,
) -> Result<Value, Error> {
    let path = ruta(repo, id)?;
    let guard = SERIAL.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    if let Some(p) = parche {
        let previo = leer(&path)?;
        if previo.inventario["rama"] != p.rama
            || (previo.inventario["version"] != p.version
                && previo.previa_auto.as_deref() != Some(p.version.as_str()))
        {
            return Err(entrada("El mapa local corresponde a otra base."));
        }
        let activos = ACTIVOS.lock().map_err(|_| entrada("Trabajo ocupado"))?;
        if activos.contains_key(&path) {
            RELEVOS
                .lock()
                .map_err(|_| entrada("Trabajo ocupado"))?
                .insert(path, p.clone());
            return Ok(json!({"estado":"en_espera"}));
        }
    }
    let inventario = inventario::reconocer(repo)?;
    let mut trabajo = if path.try_exists()? {
        leer(&path)?
    } else {
        Trabajo {
            previa_auto: None,
            inventario: Value::Null,
            mapa: json!({"acciones":{},"raices":[],"cobertura":{},"pendientes":[]}),
            lotes: HashMap::new(),
            cambios_de_revision: 0,
            detalle: "Reconocimiento iniciado".into(),
            interrumpido: false,
            semantico: true,
        }
    };
    if let Some(p) = parche {
        registro::confirmar_rama(repo, &p.rama)?;
        if trabajo.inventario["version"] == inventario["version"] {
            return Ok(json!({"estado":"sin_cambios"}));
        }
    }
    trabajo.previa_auto = parche.map(|p| p.version.clone());
    trabajo.semantico = true;
    trabajo.mapa["revision_por_accion"] = json!(true);
    trabajo.mapa["origen"] = json!({"rama":inventario["rama"],"commit":inventario["commit"],"locales":lista(&inventario["archivos"]).iter().filter(|f|f["local"]==true).map(|f|&f["ruta"]).collect::<Vec<_>>(),"omitidos":inventario["omitidos"]});
    if trabajo.inventario["version"] != inventario["version"] {
        if trabajo.inventario.is_object() {
            trabajo.mapa["actualizacion"] = crate::actualizacion_mapa::actualizar(
                &registro::raiz(repo)?,
                &trabajo.inventario,
                &inventario,
                &mut trabajo.mapa,
            );
        }

        for f in lista(&inventario["archivos"]) {
            if matches!(f["analisis"].as_str(), Some("grande" | "binario"))
                && let Some(r) = f["ruta"].as_str()
            {
                trabajo.mapa["cobertura"][r] =
                    json!("Solo huella. Archivo grande o binario fuera de la lectura semántica.");
            }
        }

        trabajo.lotes.clear();
        trabajo.cambios_de_revision = 0;
        trabajo.mapa["version"] = inventario["version"].clone();
        trabajo.inventario = inventario;
    }
    let mut activos = ACTIVOS.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    if !activos.contains_key(&path) {
        let mut reintentar = false;
        for ficha in trabajo.mapa["acciones"]
            .as_object_mut()
            .into_iter()
            .flat_map(|a| a.values_mut())
        {
            if let Some(f) = ficha.as_object_mut() {
                reintentar |= f.remove("error_revision").is_some();
            }
        }
        if reintentar {
            trabajo.cambios_de_revision += 1;
        }
        if automatico || reintentar {
            trabajo.interrumpido = false;
        }
    }
    escribir(&path, &trabajo)?;
    let lanzar = automatico && por_revisar(&trabajo) > 0 && !activos.contains_key(&path);
    let sesion = lanzar
        .then(|| conexiones.iniciar(crate::agentes::Operacion::Mapear, repo))
        .transpose()?;
    if lanzar {
        activos.insert(path.clone(), cola::Cola::default());
    }
    let activo = activos.contains_key(&path);
    drop(activos);
    drop(guard);
    if let Some(sesion) = sesion {
        let conexiones = conexiones.clone();
        let repo = repo.to_owned();
        let id = id.to_owned();
        std::thread::spawn(move || {
            let result = automatico_local(&repo, &id, &path, &sesion);
            if let Err(error) = result
                && let Ok(_lock) = SERIAL.lock()
                && let Ok(mut t) = leer(&path)
            {
                t.interrumpido = true;
                t.detalle = format!("Se puede retomar el reconocimiento. {error:?}");
                let _ = escribir(&path, &t);
            }
            let relevo = ACTIVOS.lock().ok().and_then(|mut activos| {
                activos.remove(&path);
                RELEVOS.lock().ok()?.remove(&path)
            });
            if let Some(p) = relevo
                && (sesion.control.comprobar().is_err() || p.solicitar(&repo, &conexiones).is_err())
                && let Ok(_guard) = SERIAL.lock()
                && let Ok(mut t) = leer(&path)
                && t.inventario["version"] == p.version
            {
                t.interrumpido = true;
                t.detalle = "Revisa el mapa después del parche.".into();
                let _ = escribir(&path, &t);
            }
        });
    }
    Ok(estado(&trabajo, activo))
}
pub fn siguiente(repo: &Path, id: &str) -> Result<Value, Error> {
    let path = ruta(repo, id)?;
    let _lock = SERIAL.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    let t = leer(&path)?;
    let pendientes = pendientes(&t);
    let archivos: Vec<_> = pendientes.iter().take(12).map(|f| &f["ruta"]).collect();
    let vistas: HashSet<_> = archivos.iter().filter_map(|r| r.as_str()).collect();
    let relevantes = |v: &Value, campos: &[&str]| -> Vec<Value> {
        lista(v)
            .iter()
            .filter(|x| {
                campos
                    .iter()
                    .any(|k| x[*k].as_str().is_some_and(|r| vistas.contains(r)))
            })
            .take(160)
            .cloned()
            .collect()
    };
    let fichas_previas: BTreeMap<_,_> = t.mapa["acciones"].as_object().into_iter().flatten()
        .filter(|(_, ficha)| crate::fichas::fuentes_del_recorrido(ficha)
            .any(|f| f["ruta"].as_str().is_some_and(|ruta| vistas.contains(ruta))))
        .map(|(id, ficha)| (id, json!({"nombre":ficha["nombre"], "controles":ficha["controles"],
            "entrada":ficha["entrada"], "resultado":ficha["resultado"],"pasos":ficha["flujo"]["pasos"]})))
        .collect();
    let entradas = entradas_pendientes(&t);
    let grupos = agrupaciones(&t);
    let sintesis = sintesis_pendiente(&t);
    let pendientes_accion = sin_revisar(&t);
    let mut accion = pendientes_accion.first().copied();
    let fase = if !archivos.is_empty() {
        "fuentes"
    } else if !entradas.is_empty() {
        "entradas"
    } else if !grupos.is_empty() {
        "portada"
    } else if accion.is_some() && portada_lista(&t) && sintesis.is_empty() {
        "profundidad"
    } else if !sintesis.is_empty() {
        "sintesis"
    } else {
        "decisiones"
    };
    if fase == "profundidad"
        && let Some(cola) = ACTIVOS
            .lock()
            .map_err(|_| entrada("Trabajo ocupado"))?
            .get_mut(&path)
    {
        accion = cola.reservar(&revision(&t), &pendientes_accion);
    }
    let encargo = match fase {
        "fuentes" => {
            "Lee las fuentes y entrega fichas breves, cobertura, raices y responsabilidades. Para fichas nuevas usa decisiones:[] en esta portada. El siguiente lote de cada acción descubrirá sus condiciones en el código. Conserva las notas de fichas preexistentes."
        }
        "entradas" => {
            "Asigna literal y exclusivamente las entradas_pendientes a acciones conocidas o nuevas."
        }
        "portada" => "Revisa los grupos HTTP indicados en agrupaciones_pendientes.",
        "sintesis" => {
            "Resuelve sintesis_pendiente. Para incorporar una raíz que ya tiene ficha envía acciones:{}, cobertura:{} y raices:[id]. Para agrupar raíces existentes basta entregar acciones:{}, cobertura:{} y responsabilidades:[{id,nombre,proposito,acciones}]."
        }
        "profundidad" => {
            "Entrega solo el parche de accion_pendiente. Para una única respuesta sin decisiones basta profundidad con tipo lineal y actor. En un recorrido, flujo va en la ficha de la acción al mismo nivel que profundidad. Inspecciona cada guardia, retorno y consumidor. Para condiciones nuevas basta un paso de decisión con regla y salidas: el servicio crea su nota y vínculo. En condiciones y propiedades clasifica los textos literales de ficha_pendiente.decisiones. Si varias validaciones producen un mismo error, indica sus predicados antes del desenlace compartido."
        }
        _ => "Cierra las preguntas pendientes con resueltas o preguntas_abiertas citadas.",
    };
    let fichas = t.mapa["acciones"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(id, a)| (id, &a["nombre"]))
        .collect::<std::collections::BTreeMap<_, _>>();
    let raices: HashSet<_> = lista(&t.mapa["raices"])
        .iter()
        .filter_map(Value::as_str)
        .collect();
    // Una raíz ya completa no debe ocupar el lugar de una ficha pendiente en un lote acotado.
    let afectadas: HashSet<_> = fichas
        .keys()
        .map(|id| id.as_str())
        .filter(|id| {
            sintesis.iter().any(|duda| {
                duda.strip_prefix(id)
                    .is_some_and(|resto| resto.starts_with([':', '/']))
            })
        })
        .collect();
    let candidatas = if afectadas.is_empty() {
        &raices
    } else {
        &afectadas
    };
    let fichas_sintesis = fichas
        .keys()
        .filter(|id| fase == "sintesis" && candidatas.contains(id.as_str()))
        .take(16)
        .map(|id| (id, &t.mapa["acciones"][*id]))
        .collect::<std::collections::BTreeMap<_, _>>();
    let relaciones_sintesis: Vec<_> = lista(&t.mapa["relaciones"])
        .iter()
        .filter(|r| {
            fase == "sintesis"
                && r["id"].as_str().is_some_and(|id| {
                    sintesis
                        .iter()
                        .any(|duda| duda.starts_with(&format!("Mapa/{id}:")))
                })
        })
        .take(16)
        .collect();
    Ok(json!({
        "version":t.inventario["version"], "fase":fase,"encargo":encargo, "lote_id":revision(&t),
        "actualizacion":t.mapa.get("actualizacion"),"fichas_previas":fichas_previas,
        "archivos":archivos,"faltan":pendientes.len(),"por_revisar":por_revisar(&t),
        "entradas_pendientes":if fase=="entradas" {entradas.into_iter().take(40).collect::<Vec<_>>()}else{vec![]},
        "agrupaciones_pendientes":if fase=="portada"{json!(grupos)}else{objeto()},
        "sintesis_pendiente":sintesis,
        "accion_pendiente":accion.filter(|_|fase=="profundidad"),
        "ficha_pendiente":accion.filter(|_|fase=="profundidad").map(|id| &t.mapa["acciones"][id]),
        "fichas_sintesis":fichas_sintesis,
        "raices_actuales":if fase=="sintesis" {lista(&t.mapa["raices"])}else{&[]},
        "relaciones_sintesis":relaciones_sintesis,
        "responsabilidades":lista(&t.mapa["responsabilidades"]),
        "recorridos_floorplan":lista(&t.inventario["pistas"]["recorridos"]).iter().filter(|flujo|lista(&flujo["pasos"]).iter().any(|p|p["archivo"].as_str().is_some_and(|r|vistas.contains(r)) || lista(&p["componentes"]).iter().any(|r|r.as_str().is_some_and(|r|vistas.contains(r))))).take(16).collect::<Vec<_>>(),
        "rutas":relevantes(&t.inventario["rutas"],&["archivo"]),
        "conexiones":relevantes(&t.inventario["conexiones"],&["desde","hasta"]),
        "pendientes":if matches!(fase,"profundidad"|"decisiones"){preguntas_pendientes(&t)}else{vec![]},"acciones":fichas,"skill":SKILL
    }))
}
#[derive(Deserialize, schemars::JsonSchema)]
pub struct Lote {
    pub documento_id: String,
    pub version: String,
    pub lote_id: String,
    /// JSON del lote con acciones, raíces, cobertura, pendientes y estructura semántica.
    #[serde(deserialize_with = "leer_contenido")]
    #[schemars(with = "String")]
    pub contenido: Value,
}
// Codex transporta el contenido abierto de una herramienta como texto JSON.
fn leer_contenido<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Value, D::Error> {
    let v = Value::deserialize(d)?;
    match v {
        Value::String(texto) => serde_json::from_str(&texto).map_err(serde::de::Error::custom),
        Value::Object(_) => Ok(v),
        _ => Err(serde::de::Error::custom(
            "Se esperaba el objeto JSON del lote",
        )),
    }
}
pub fn entregar(repo: &Path, q: Lote) -> Result<Value, Error> {
    incorporar(repo, q, None)
}

fn acreditar_relaciones(
    relaciones: &mut Value,
    fuentes: &HashMap<&str, &Value>,
) -> Result<(), Error> {
    let relaciones = relaciones
        .as_array_mut()
        .ok_or_else(|| entrada("Entrega relaciones como una lista"))?;
    for r in relaciones {
        let id = r["id"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| entrada("Identifica cada relación"))?
            .to_owned();
        crate::fichas::acreditar_fuentes(&mut r["fuentes"], fuentes, |m| {
            Error::Entrada(format!("Relación {id}: {m}"))
        })?;
    }
    Ok(())
}

fn incorporar_por_id(previos: &Value, nuevos: &Value, campo: &str) -> Result<Value, Error> {
    let mut ids = HashSet::new();
    let mut resultado = lista(previos).to_vec();
    for item in nuevos
        .as_array()
        .ok_or_else(|| Error::Entrada(format!("Entrega {campo} como una lista")))?
    {
        let id = item["id"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && ids.insert(*s))
            .ok_or_else(|| Error::Entrada(format!("Identidad inválida o repetida en {campo}")))?;
        if let Some(previo) = resultado.iter_mut().find(|v| v["id"] == id) {
            *previo = item.clone();
        } else {
            resultado.push(item.clone());
        }
    }
    Ok(resultado.into())
}

fn retirar_relaciones(mapa: &mut Value, lote: &Value) -> Result<(), Error> {
    let Some(solicitud) = lote.get("retirar_relaciones") else {
        return Ok(());
    };
    let solicitud = solicitud
        .as_array()
        .ok_or_else(|| entrada("Entrega retirar_relaciones como una lista de IDs"))?;
    if solicitud.is_empty() {
        return Ok(());
    }
    let mut ids = HashSet::new();
    let relaciones = lista(&mapa["relaciones"]);
    for valor in solicitud {
        let id = valor
            .as_str()
            .filter(|id| ids.insert(*id))
            .ok_or_else(|| entrada("Identidad inválida o repetida en retirar_relaciones"))?;
        if !relaciones.iter().any(|r| r["id"] == id) {
            return Err(Error::Entrada(format!(
                "No existe la relación {id} para retirar"
            )));
        }
        if lista(&lote["relaciones"]).iter().any(|r| r["id"] == id) {
            return Err(Error::Entrada(format!(
                "Entrega o retira la relación {id} en este lote"
            )));
        }
    }
    mapa["relaciones"] = relaciones
        .iter()
        .filter(|r| r["id"].as_str().is_none_or(|id| !ids.contains(id)))
        .cloned()
        .collect();
    Ok(())
}

fn contrastar_originales<'a>(
    root: &Path,
    fuentes: impl Iterator<Item = &'a Value>,
    textos: &mut HashMap<String, String>,
) -> Result<(), Error> {
    for fuente in fuentes {
        let ruta = fuente["ruta"]
            .as_str()
            .ok_or_else(|| entrada("Falta la ruta de la cita"))?;
        if !textos.contains_key(ruta) {
            let texto = crate::fuente::texto_acreditado(
                root,
                ruta,
                fuente["huella"].as_str().unwrap_or_default(),
            )?;
            textos.insert(ruta.to_owned(), texto);
        }
        let texto = &textos[ruta];
        let linea = fuente["linea"].as_u64().unwrap_or(0);
        if linea == 0 || linea > texto.lines().count() as u64 {
            return Err(Error::Entrada(format!(
                "La línea {linea} no existe en {ruta}"
            )));
        }
        if let Some(simbolo) = fuente["simbolo"].as_str() {
            let identificador = |c: char| c == '_' || c.is_alphanumeric();
            let presente = !simbolo.trim().is_empty()
                && texto.match_indices(simbolo).any(|(i, _)| {
                    !(simbolo.starts_with(identificador) && texto[..i].ends_with(identificador)
                        || simbolo.ends_with(identificador)
                            && texto[i + simbolo.len()..].starts_with(identificador))
                });
            if !presente {
                return Err(Error::Entrada(format!(
                    "El símbolo «{simbolo}» debe aparecer literalmente en {ruta}"
                )));
            }
        }
    }
    Ok(())
}

fn incorporar(repo: &Path, q: Lote, lote_automatico: Option<&Value>) -> Result<Value, Error> {
    let path = ruta(repo, &q.documento_id)?;
    let _lock = SERIAL.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    let mut t = leer(&path)?;
    if t.inventario["version"] != q.version || inventario::reconocer(repo)?["version"] != q.version
    {
        return Err(Error::Conflicto(
            "Cambió la copia de trabajo. Retoma el mapa.".into(),
        ));
    }
    if let Some(prev) = t.lotes.get(&q.lote_id) {
        return if *prev == q.contenido {
            Ok(json!({"recibido":true}))
        } else {
            Err(entrada("El lote ya tiene otro contenido"))
        };
    }
    let ampliacion = ampliar::objetivo(&t, &q)?;
    if ampliacion.is_none() && q.lote_id != revision(&t) {
        return Err(Error::Conflicto(
            "Otro lote avanzó el mapa. Recupera el siguiente.".into(),
        ));
    }
    let reserva = {
        let activos = ACTIVOS.lock().map_err(|_| entrada("Trabajo ocupado"))?;
        if activos.contains_key(&path) && lote_automatico.is_none() {
            return Err(Error::Conflicto("Filum está procesando este lote.".into()));
        }
        if let Some(cola) = activos.get(&path)
            && lote_automatico.is_some_and(|l| l["fase"] == "profundidad")
        {
            Some(
                cola.reservada(&q.lote_id)
                    .ok_or_else(|| entrada("Falta la reserva del trabajador."))?
                    .to_owned(),
            )
        } else {
            None
        }
    };
    let mut contenido = q.contenido.clone();
    let revision_profunda = ampliacion.is_some()
        || (portada_lista(&t) && !sin_revisar(&t).is_empty() && sintesis_pendiente(&t).is_empty());
    if revision_profunda {
        let pendientes = sin_revisar(&t);
        let id = if let Some(id) = ampliacion {
            id
        } else if let Some(lote) = lote_automatico {
            // Un despacho serial sin trabajador sólo puede entregar la primera pendiente.
            let reservado = reserva.as_deref().unwrap_or(pendientes[0]);
            if lote["accion_pendiente"] != reservado || !pendientes.contains(&reservado) {
                return Err(Error::Conflicto(
                    "La entrega no pertenece al turno reservado.".into(),
                ));
            }
            reservado
        } else {
            pendientes[0]
        };
        let parche = contenido["acciones"]
            .as_object()
            .filter(|a| a.len() == 1)
            .and_then(|a| a.get(id))
            .and_then(Value::as_object)
            .ok_or_else(|| Error::Entrada(format!("Revisa exclusivamente la acción {id}")))?;
        if !parche.get("profundidad").is_some_and(Value::is_object)
            || contenido.as_object().into_iter().flatten().any(|(k, v)| {
                k != "acciones"
                    && !(v.as_array().is_some_and(Vec::is_empty)
                        || v.as_object().is_some_and(|o| o.is_empty()))
            })
        {
            return Err(entrada(
                "Entrega una revisión de profundidad de la acción indicada y cobertura vacía",
            ));
        }
        let mut ficha = t.mapa["acciones"][id].clone();
        let anteriores = lista(&ficha["decisiones"]).to_vec();
        for (campo, valor) in parche {
            if ![
                "textos",
                "profundidad",
                "decisiones",
                "flujo",
                "resumen",
                "fuentes",
                "entrada",
                "resultado",
            ]
            .contains(&campo.as_str())
                && ficha[campo] != *valor
            {
                return Err(entrada(
                    "La revisión debe conservar la identidad y estructura de la portada",
                ));
            }
            ficha[campo] = valor.clone();
        }
        if ampliacion.is_some() {
            ampliar::conservar(&t.mapa["acciones"][id], &ficha)?;
            ficha.as_object_mut().unwrap().remove("error_revision");
        }
        if ficha["profundidad"]["tipo"] != "recorrido" {
            ficha.as_object_mut().unwrap().remove("flujo");
        }
        crate::profundidad::completar_notas(&mut ficha, anteriores)?;
        contenido["acciones"][id] = ficha;
        contenido["cobertura"] = objeto();
    }
    let data = &contenido;
    let fuentes: HashMap<_, _> = lista(&t.inventario["archivos"])
        .iter()
        .filter_map(|f| Some((f["ruta"].as_str()?, &f["huella"])))
        .collect();
    let acciones = data["acciones"]
        .as_object()
        .ok_or_else(|| entrada("Faltan las fichas"))?;
    let raiz = registro::raiz(repo)?;
    let mut textos = HashMap::new();
    for (id, ficha) in acciones {
        if ficha.get("error_revision").is_some() {
            return Err(entrada("Filum registra las revisiones interrumpidas"));
        }
        if ficha.get("preguntas_abiertas").is_some()
            && ficha.get("preguntas_abiertas") != t.mapa["acciones"][id].get("preguntas_abiertas")
        {
            return Err(entrada(
                "Registra las preguntas abiertas en el cierre del trabajo",
            ));
        }
        if !revision_profunda && ficha.get("profundidad").is_some() {
            return Err(entrada(
                "La profundidad se acredita después de publicar la portada",
            ));
        }
        if ficha["certeza"] == "ejecutado" {
            let version = &ficha["evidencia"]["version"];
            let commit_limpio = t.inventario["commit"].is_string()
                && version == &t.inventario["commit"]
                && lista(&t.inventario["archivos"])
                    .iter()
                    .all(|f| f["local"] == false);
            if version != &t.inventario["version"] && !commit_limpio {
                return Err(entrada(
                    "El resultado de ejecución corresponde a otra copia del código",
                ));
            }
        }
        let mut acreditada = crate::fichas::acreditar(id, ficha, &fuentes)?;
        if let Some(flujo) = acreditada.get_mut("flujo") {
            if !flujo.is_object() {
                return Err(Error::Entrada(format!(
                    "Acción {id}: entrega un objeto flujo"
                )));
            }
            acreditar_relaciones(&mut flujo["relaciones"], &fuentes)?;
            for campo in ["pasos", "desenlaces"] {
                if let Some(items) = flujo.get_mut(campo).and_then(Value::as_array_mut) {
                    for item in items {
                        if let Some(refs) = item.get_mut("fuentes") {
                            crate::fichas::acreditar_fuentes(refs, &fuentes, |m| {
                                Error::Entrada(format!("Acción {id}/{campo}: {m}"))
                            })?;
                        }
                    }
                }
            }
            if !revision_profunda {
                let citas = ["pasos", "desenlaces"]
                    .into_iter()
                    .flat_map(|k| lista(&flujo[k]))
                    .flat_map(|item| lista(&item["fuentes"]));
                contrastar_originales(&raiz, citas, &mut textos)?;
            }
        } else if !revision_profunda && let Some(flujo) = t.mapa["acciones"][id].get("flujo") {
            acreditada["flujo"] = flujo.clone();
        }
        if revision_profunda {
            crate::profundidad::preparar_recorrido(&mut acreditada)?;
            contrastar_originales(
                &raiz,
                crate::fichas::fuentes_del_recorrido(&acreditada),
                &mut textos,
            )?;
        }
        acreditada["consumidores_base"] = json!(consumidores_de(&t.inventario, &acreditada));
        if acreditada.get("lenguaje").is_some()
            && acreditada.get("lenguaje") != t.mapa["acciones"][id].get("lenguaje")
        {
            return Err(entrada("Envía textos. Filum calcula su huella."));
        }
        crate::lenguaje::incorporar(&mut acreditada)?;
        t.mapa["acciones"][id] = acreditada;
    }
    if let Some(grupos) = data.get("responsabilidades") {
        t.mapa["responsabilidades"] =
            incorporar_por_id(&t.mapa["responsabilidades"], grupos, "responsabilidades")?;
    }
    retirar_relaciones(&mut t.mapa, data)?;
    if let Some(relaciones) = data.get("relaciones") {
        let mut relaciones = relaciones.clone();
        acreditar_relaciones(&mut relaciones, &fuentes)?;
        t.mapa["relaciones"] = incorporar_por_id(&t.mapa["relaciones"], &relaciones, "relaciones")?;
    }
    let cobertura = data["cobertura"]
        .as_object()
        .ok_or_else(|| entrada("Falta cobertura"))?;
    for (r, v) in cobertura {
        if !fuentes.contains_key(r.as_str()) || v.as_str().is_none_or(str::is_empty) {
            return Err(entrada("Cobertura inválida"));
        }
        t.mapa["cobertura"][r] = v.clone();
    }
    for a in lista(&data["raices"]) {
        if !lista(&t.mapa["raices"]).contains(a) {
            t.mapa["raices"].as_array_mut().unwrap().push(a.clone())
        }
    }
    for a in t.mapa["acciones"]
        .as_object()
        .into_iter()
        .flat_map(|a| a.values())
        .flat_map(|a| lista(&a["subacciones"]))
        .chain(lista(&t.mapa["raices"]))
    {
        if a.as_str()
            .and_then(|id| t.mapa["acciones"].get(id))
            .is_none()
        {
            return Err(Error::Entrada(format!(
                "Subacción sin ficha: {a}. Incluye su ficha o referencia un ID existente."
            )));
        }
    }
    if let Some(entradas) = data["entradas"].as_object() {
        let conocidas = entradas_pendientes(&t);
        for (clave, accion) in entradas {
            if !conocidas.contains(clave) && t.mapa["entradas"].get(clave).is_none() {
                return Err(Error::Entrada(format!(
                    "Entrada desconocida {clave:?}. Copia una clave literal de entradas_pendientes o de agrupaciones_pendientes. En la fase fuentes, entrega entradas vacío."
                )));
            }
            let id = accion
                .as_str()
                .ok_or_else(|| entrada("Indica el ID de la acción para cada entrada"))?;
            if t.mapa["acciones"].get(id).is_none() {
                return Err(entrada("La entrada necesita una ficha"));
            }
            t.mapa["entradas"][clave] = accion.clone();
        }
    }
    if let Some(grupos) = data["agrupaciones"].as_object() {
        for (id, motivo) in grupos {
            if t.mapa["acciones"].get(id).is_none() || motivo.as_str().is_none_or(str::is_empty) {
                return Err(entrada(
                    "Indica por qué se pueden recorrer juntas estas entradas",
                ));
            }
            t.mapa["agrupaciones"][id] = motivo.clone();
        }
    }
    let mut dudas = lista(&t.mapa["pendientes"]).to_vec();
    if let Some(abiertas) = data.get("preguntas_abiertas") {
        let abiertas = abiertas
            .as_array()
            .ok_or_else(|| entrada("preguntas_abiertas debe ser una lista"))?;
        for abierta in abiertas {
            let id = abierta["accion_id"]
                .as_str()
                .ok_or_else(|| entrada("Falta la acción de la pregunta abierta"))?;
            let pregunta = &abierta["pregunta"];
            if pregunta.as_str().is_none_or(|s| s.trim().is_empty())
                || t.mapa["acciones"].get(id).is_none()
            {
                return Err(entrada(
                    "Indica una pregunta concreta y el ID de una ficha existente",
                ));
            }
            if !dudas.contains(pregunta) {
                dudas.push(pregunta.clone());
            }
            if lista(&data["resueltas"]).contains(pregunta) {
                return Err(entrada("Una pregunta abierta debe conservarse pendiente"));
            }
            let mut citas = abierta["fuentes"].clone();
            crate::fichas::acreditar_fuentes(&mut citas, &fuentes, entrada)?;
            contrastar_originales(&raiz, lista(&citas).iter(), &mut textos)?;
            let f = &mut t.mapa["acciones"][id];
            let mut preguntas = lista(&f["preguntas_abiertas"]).to_vec();
            preguntas.retain(|p| p["pregunta"] != *pregunta);
            preguntas.push(json!({"pregunta":pregunta,"fuentes":citas}));
            f["preguntas_abiertas"] = preguntas.into();
        }
    }
    dudas.retain(|p| !lista(&data["resueltas"]).contains(p));
    for duda in lista(&data["pendientes"]) {
        if !dudas.contains(duda) {
            dudas.push(duda.clone());
        }
    }
    t.mapa["pendientes"] = dudas.into();
    semantica::validar(&mapa_documento(&t.mapa)?)?;
    if let Some(lote) = lote_automatico {
        let avanzo = match lote["fase"].as_str() {
            Some("fuentes") => lista(&lote["archivos"]).iter().any(|r| {
                r.as_str()
                    .is_some_and(|r| t.mapa["cobertura"].get(r).is_some())
            }),
            Some("entradas") => lista(&lote["entradas_pendientes"]).iter().any(|r| {
                r.as_str()
                    .is_some_and(|r| t.mapa["entradas"].get(r).is_some())
            }),
            Some("portada") => {
                let ahora = agrupaciones(&t);
                lote["agrupaciones_pendientes"]
                    .as_object()
                    .is_some_and(|grupos| {
                        grupos.iter().any(|(id, rutas)| {
                            ahora
                                .get(id.as_str())
                                .is_none_or(|actual| json!(actual) != *rutas)
                        })
                    })
            }
            Some("profundidad") => revision_profunda,
            Some("sintesis") => {
                let actuales = sintesis_pendiente(&t);
                lista(&lote["sintesis_pendiente"])
                    .iter()
                    .filter_map(Value::as_str)
                    .any(|p| !actuales.iter().any(|actual| actual == p))
            }
            _ => lista(&lote["pendientes"])
                .iter()
                .any(|p| !preguntas_pendientes(&t).contains(&p)),
        };
        if !avanzo {
            return Err(Error::Entrada(format!(
                "La fase {} sigue pendiente. Revisa archivos, entradas_pendientes, agrupaciones_pendientes, sintesis_pendiente o pendientes del lote y resuelve al menos uno de sus elementos.",
                lote["fase"]
            )));
        }
    }
    t.lotes.insert(q.lote_id, q.contenido);
    t.interrumpido = false;
    t.detalle = format!(
        "{} archivos, {} entradas, {} acciones y {} decisiones por revisar",
        pendientes(&t).len(),
        entradas_pendientes(&t).len(),
        sin_revisar(&t).len(),
        preguntas_pendientes(&t).len() + agrupaciones(&t).len() + sintesis_pendiente(&t).len()
    );
    escribir(&path, &t)?;
    Ok(json!({"recibido":true,"detalle":t.detalle,"estado":estado(&t,false)["estado"]}))
}
fn automatico_local(
    repo: &Path,
    id: &str,
    path: &Path,
    sesion: &crate::agentes::Sesion,
) -> Result<(), Error> {
    let root = registro::raiz(repo)?;
    let copia = tempfile::tempdir()?;
    let inicial = leer(path)?;
    for f in lista(&inicial.inventario["archivos"]) {
        if matches!(f["analisis"].as_str(), Some("grande" | "binario")) {
            continue;
        }
        let r = f["ruta"]
            .as_str()
            .ok_or_else(|| entrada("Fuente inválida"))?;
        let original = root.join(r);
        if !original.canonicalize()?.starts_with(&root) {
            return Err(entrada("Fuente externa"));
        }
        let dest = copia.path().join(r);
        fs::create_dir_all(dest.parent().ok_or_else(|| entrada("Ruta inválida"))?)?;
        let mut contenido = Vec::new();
        fs::File::open(original)?
            .take(2 * 1024 * 1024 + 1)
            .read_to_end(&mut contenido)?;
        let huella = Sha256::digest(&contenido)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        if f["huella"] != huella {
            return Err(Error::Conflicto(format!(
                "Cambió {r} al preparar las fuentes. Retoma el mapa."
            )));
        }
        fs::write(dest, contenido)?;
    }
    loop {
        let mut siguiente = siguiente(repo, id)?;
        if let Some(lote) = siguiente.as_object_mut() {
            lote.remove("skill");
        }
        if siguiente["version"] != inicial.inventario["version"] {
            return Err(entrada("La base del trabajo cambió. Retoma el mapa."));
        }
        if siguiente["por_revisar"] == 0 {
            break;
        }
        Guia::en(sesion.idioma).presentar(&mut siguiente);
        let prompt = instrucciones_lote(&siguiente);
        let mut instruccion = prompt.clone();
        let mut anterior = None;
        for intento in 0..3 {
            let respuesta = sesion.invocar(crate::agentes::Peticion {
                lote: Some(&siguiente),
                operacion: crate::agentes::Operacion::Mapear,
                carpeta: copia.path(),
                texto: &instruccion,
                esquema: None,
            })?;
            let resultado = decodificar(&respuesta).and_then(|contenido| {
                incorporar(
                    repo,
                    Lote {
                        documento_id: id.to_owned(),
                        version: siguiente["version"].as_str().unwrap_or_default().to_owned(),
                        lote_id: siguiente["lote_id"].as_str().unwrap_or_default().to_owned(),
                        contenido,
                    },
                    Some(&siguiente),
                )
            });
            match resultado {
                Ok(_) => break,
                Err(Error::Entrada(mensaje))
                    if intento < 2 && anterior.as_ref() != Some(&respuesta) =>
                {
                    instruccion = format!(
                        "{prompt}\n{}: {}. {}\n{respuesta}",
                        sesion.idioma.texto(
                            "La entrega anterior fue rechazada",
                            "Previous delivery rejected"
                        ),
                        sesion.idioma.diagnostico(&mensaje),
                        sesion.idioma.texto(
                            "Corrige esa entrega sin rehacer las partes válidas. Lote rechazado:",
                            "Correct this delivery and keep the valid parts. Rejected batch:"
                        )
                    );
                    anterior = Some(respuesta);
                }
                Err(Error::Entrada(mensaje)) if siguiente["fase"] == "profundidad" => {
                    // Un lote rechazado no acredita la ficha ni impide revisar sus hermanas.
                    let _guard = SERIAL.lock().map_err(|_| entrada("Trabajo ocupado"))?;
                    let mut trabajo = leer(path)?;
                    if siguiente["lote_id"] != revision(&trabajo)
                        || inventario::reconocer(repo)?["version"] != siguiente["version"]
                    {
                        return Err(Error::Conflicto(
                            "Cambió la revisión al registrar la incidencia".into(),
                        ));
                    }
                    let id = siguiente["accion_pendiente"]
                        .as_str()
                        .ok_or_else(|| entrada("Falta la acción en revisión"))?;
                    trabajo.mapa["acciones"][id]["error_revision"] = json!(mensaje);
                    trabajo.cambios_de_revision += 1;
                    trabajo.detalle = format!("La revisión de {id} requiere otro intento");
                    escribir(path, &trabajo)?;
                    break;
                }
                Err(error) => return Err(error),
            }
        }
    }
    Ok(())
}
pub const FORMATO: &str = include_str!("../.agents/skills/filum-mapear/references/lote.md");
/// El agente de un botón recibe su lote directamente. Las instrucciones
/// sobre el transporte MCP y las plantillas de otras fases le pedirían
/// varios formatos de respuesta incompatibles. El chat conserva la guía completa.
fn instrucciones_lote(lote: &Value) -> String {
    fn entre<'a>(texto: &'a str, desde: &str, hasta: &str) -> &'a str {
        let inicial = texto.find(desde).unwrap_or(0);
        let bloque = &texto[inicial..];
        bloque
            .split_once(hasta)
            .map_or(bloque, |(util, _)| util)
            .trim()
    }
    let guia = Guia::del_lote(lote);
    let t = |es: &'static str, en: &'static str| guia.idioma.texto(es, en);
    let algoritmo = entre(
        guia.instrucciones,
        t("## Algoritmo por acción", "## Action algorithm"),
        t("## Entrega y actualización", "## Delivery and updates"),
    );
    let reparto = entre(
        guia.instrucciones,
        t("### Publicar la portada", "### Publish the overview"),
        t("## Consultar un mapa", "## Query a large map"),
    );
    let formato = match lote["fase"].as_str() {
        Some("profundidad") => {
            let recorrido = entre(
                guia.formato,
                t("## Campos del mapa navegable", "## Navigable map fields"),
                t("En el nivel del lote", "At batch level"),
            );
            let revision = entre(
                guia.formato,
                t("### Lote de profundidad", "### Depth batch"),
                t("## Palabras del pizarrón", "## Words on the board"),
            );
            let roles = entre(
                guia.instrucciones,
                t("### Palabras, participantes", "### Wording, actors"),
                t("### Explicar una pregunta", "### Answer a chat question"),
            );
            let ejemplo = entre(
                guia.formato,
                t(
                    "### Ejemplo de una alternativa",
                    "### Example of an unchanged",
                ),
                t("### Lote de profundidad", "### Depth batch"),
            );
            format!("{roles}\n{recorrido}\n{ejemplo}\n{revision}")
        }
        Some("fuentes" | "entradas" | "portada" | "sintesis") => {
            let base = entre(
                guia.formato,
                t("# Entregar un lote", "# Deliver a batch"),
                t("Usa documento_id", "Use documento_id"),
            );
            let grupos = entre(
                guia.formato,
                t("En el nivel del lote", "At batch level"),
                t("## Ejemplo de decisión", "## Decision and reading check"),
            );
            let navegacion = entre(
                guia.instrucciones,
                t("### Seguir un control", "### Follow a control"),
                t("### Elegir la vista", "### Choose the clearest view"),
            );
            format!(
                "{navegacion}\n{base}\n{grupos}\n{}",
                t(
                    "En esta fase entrega las fichas de portada y la cobertura. Reserva profundidad, flujo y textos para la revisión de cada ficha. Cada acción independiente debe estar en raices y en una responsabilidad. Las demás deben ser subacciones de una ficha accesible. Una prueba que solo observa el programa se cita como fuente con rol prueba.",
                    "For this phase, send overview cards and coverage. Leave profundidad, flujo and textos for each action’s depth batch. Include each independent action in raices and a responsibility. Link other actions as reachable subactions. Cite tests that only observe the software as sources with rol prueba."
                )
            )
        }
        _ => guia.formato.to_string(),
    };
    format!(
        "{}\n{algoritmo}\n{reparto}\n{formato}\n{lote}",
        t(
            "Trabajas para la pizarra local. Examina las fuentes disponibles. La guía explica el recorrido completo. Entrega solo el objeto JSON de la fase indicada al final. Conserva los IDs y cita el código observado.",
            "You work for the local board. Read the available sources. The guide covers the full workflow. Return only the JSON object for the phase at the end. Keep IDs and cite observed code."
        )
    )
}
fn decodificar(s: &str) -> Result<Value, Error> {
    let s = s.trim();
    let s = s
        .strip_prefix("```json")
        .unwrap_or(s)
        .trim_end_matches("```")
        .trim();
    serde_json::from_str(s).map_err(|_| entrada("El agente devolvió JSON ilegible"))
}

#[derive(Deserialize, schemars::JsonSchema)]
pub struct Consulta {
    pub ficha: Value,
    pub consulta: String,
    pub version: String,
}
fn consumidores_de<'a>(
    inventario: &'a Value,
    ficha: &Value,
) -> std::collections::BTreeSet<&'a str> {
    let destinos: HashSet<_> = lista(&ficha["fuentes"])
        .iter()
        .filter(|f| f["rol"] != "prueba")
        .filter_map(|f| f["ruta"].as_str())
        .collect();
    lista(&inventario["conexiones"])
        .iter()
        .filter(|e| e["hasta"].as_str().is_some_and(|r| destinos.contains(r)))
        .filter_map(|e| e["desde"].as_str())
        .collect()
}
pub fn localizar(repo: &Path, q: Consulta) -> Result<Value, Error> {
    registro::exigir_repositorio(repo, None)?;
    let inventario = inventario::reconocer(repo)?;
    let archivos = lista(&inventario["archivos"]);
    let mut ficha = q.ficha;
    if !ficha.is_object() {
        return Err(entrada("Selecciona una acción del mapa"));
    }
    let consumidores = consumidores_de(&inventario, &ficha);
    let base = ficha["consumidores_base"].as_array().map(|a| {
        a.iter()
            .filter_map(Value::as_str)
            .collect::<std::collections::BTreeSet<_>>()
    });
    let nuevos = base
        .as_ref()
        .map(|b| {
            consumidores
                .difference(b)
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let retirados = base
        .as_ref()
        .map(|b| {
            b.difference(&consumidores)
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let fuentes = ficha["fuentes"]
        .as_array_mut()
        .ok_or_else(|| entrada("Selecciona una acción con fuentes"))?;

    let mut pendientes = Vec::new();
    for f in fuentes {
        let ruta = f["ruta"].as_str().unwrap_or_default().to_owned();
        let actual = archivos.iter().find(|a| a["ruta"] == ruta);
        f["estado"] = json!(match actual {
            None => "retirada",
            Some(a) if a["huella"] != f["huella"] => "cambió",
            Some(_) => "vigente",
        });
        if f["estado"] != "vigente" {
            pendientes.push(format!("Revisar {ruta}"));
        }
    }
    if !q.version.is_empty()
        && !lista(&ficha["fuentes"]).is_empty()
        && inventario["version"] != q.version
    {
        pendientes.push("La copia actual difiere del mapa guardado. Revisar el impacto.".into());
    }
    for origen in &nuevos {
        pendientes.push(format!("Revisar el nuevo consumidor {origen}"))
    }
    ficha["consumidores_nuevos"] = json!(nuevos);
    ficha["consumidores_retirados"] = json!(retirados);
    ficha["pruebas_disponibles"] = json!(
        lista(&ficha["fuentes"])
            .iter()
            .filter(|f| f["rol"] == "prueba")
            .collect::<Vec<_>>()
    );
    ficha["rutas_http"] = crate::impacto::rutas(&ficha, &q.consulta, &inventario);
    ficha["otras_pruebas_del_gesto"] = json!(crate::impacto::pruebas(
        &ficha,
        &q.consulta,
        &inventario,
        &consumidores
    ));
    ficha["consulta"] = json!(q.consulta);
    ficha["pendientes"] = json!(pendientes);
    ficha["consumidores"] = json!(consumidores);
    ficha["version"] = inventario["version"].clone();
    Ok(ficha)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    fn repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        assert!(
            std::process::Command::new("git")
                .args(["init", "-q", "-b", "main"])
                .arg(dir.path())
                .status()
                .unwrap()
                .success()
        );
        fs::write(
            dir.path().join("servicio.ts"),
            "export function guardar() { return 1; }\n",
        )
        .unwrap();
        dir
    }

    #[test]
    fn el_parche_no_toma_otro_mapa_ni_repite_su_lote() {
        let dir = repo();
        // La apertura real resuelve primero la raíz Git. En Windows la ruta
        // del temporal y la raíz canónica pueden tener prefijos distintos.
        let raiz = registro::raiz(dir.path()).unwrap();
        let repo = raiz.as_path();
        let nombre = "uno.filum";
        let id = trabajo_de_archivo(repo, "dibujo", nombre, true)
            .unwrap()
            .unwrap();
        let inicial = iniciar(repo, &id, false).unwrap();
        let path = ruta(repo, &id).unwrap();
        let base = fs::read(&path).unwrap();
        let solicitud = Actualizacion {
            documento: id.clone(),
            trabajo: id,
            archivo: nombre.into(),
            version: inicial["version"].as_str().unwrap().into(),
            rama: "main".into(),
        };
        assert_eq!(
            solicitud.solicitar(repo, &Default::default()).unwrap()["estado"],
            "sin_cambios"
        );
        for otra in [
            Actualizacion {
                rama: "otra".into(),
                ..solicitud.clone()
            },
            Actualizacion {
                archivo: "dos.filum".into(),
                ..solicitud.clone()
            },
            Actualizacion {
                version: "ajena".into(),
                ..solicitud.clone()
            },
            Actualizacion {
                documento: "otro".into(),
                ..solicitud.clone()
            },
        ] {
            assert!(otra.solicitar(repo, &Default::default()).is_err());
        }
        assert_eq!(fs::read(&path).unwrap(), base);
        ACTIVOS
            .lock()
            .unwrap()
            .insert(path.clone(), cola::Cola::default());
        for _ in 0..2 {
            assert_eq!(
                solicitud.solicitar(repo, &Default::default()).unwrap()["estado"],
                "en_espera"
            );
        }
        ACTIVOS.lock().unwrap().remove(&path);
        assert!(RELEVOS.lock().unwrap().remove(&path).is_some());
        assert_eq!(fs::read(&path).unwrap(), base);
    }

    fn ficha_guardar() -> Value {
        json!({
            "id":"guardar","nombre":"Guardar","certeza":"observado","entrada":"Petición",
            "resultado":"Devuelve 1","decisiones":[],"subacciones":[],
            "fuentes":[{"ruta":"servicio.ts","simbolo":"guardar","rol":"responsable","linea":1}]
        })
    }

    fn lote_actual(repo: &Path, contenido: Value) -> Lote {
        let fase = siguiente(repo, "dibujo").unwrap();
        Lote {
            documento_id: "dibujo".into(),
            version: fase["version"].as_str().unwrap().to_owned(),
            lote_id: fase["lote_id"].as_str().unwrap().to_owned(),
            contenido,
        }
    }

    #[test]
    fn sintesis_entrega_la_ficha_sin_camino_y_no_la_raiz_que_ya_se_alcanza() {
        let dir = repo();
        let repo = dir.path();
        iniciar(repo, "dibujo", false).unwrap();
        let mut lectura = ficha_guardar();
        lectura["id"] = json!("leer");
        let portada = json!({
            "acciones":{"guardar":ficha_guardar(),"leer":lectura},"raices":["guardar"],
            "cobertura":{"servicio.ts":"Acciones"},"responsabilidades":[{"id":"datos","nombre":"Datos","proposito":"Leer","acciones":["guardar","leer"]}]
        });
        entregar(repo, lote_actual(repo, portada)).unwrap();
        let lote = siguiente(repo, "dibujo").unwrap();
        assert_eq!(lote["fase"], "sintesis");
        assert_eq!(lote["fichas_sintesis"]["leer"]["id"], "leer");
        assert!(lote["fichas_sintesis"]["guardar"].is_null());
        assert_eq!(lote["raices_actuales"], json!(["guardar"]));
        entregar(
            repo,
            lote_actual(
                repo,
                json!({"acciones":{},"cobertura":{},"raices":["leer"]}),
            ),
        )
        .unwrap();
        assert_eq!(siguiente(repo, "dibujo").unwrap()["fase"], "profundidad");
    }

    #[test]
    fn retomar_desde_el_chat_reabre_solo_la_ficha_rechazada() {
        let dir = repo();
        let repo = dir.path();
        iniciar(repo, "dibujo", false).unwrap();
        let mut lectura = ficha_guardar();
        lectura["id"] = json!("leer");
        let portada = json!({"acciones":{"guardar":ficha_guardar(),"leer":lectura},"raices":["guardar","leer"],
            "cobertura":{"servicio.ts":"Acciones"},"responsabilidades":[{"id":"datos","nombre":"Datos","proposito":"Leer","acciones":["guardar","leer"]}]});
        entregar(repo, lote_actual(repo, portada)).unwrap();
        entregar(repo, lote_actual(repo, json!({"acciones":{"guardar":{"profundidad":{"tipo":"lineal","actor":"Servicio"}}}}))).unwrap();
        let archivo = ruta(repo, "dibujo").unwrap();
        let mut trabajo = leer(&archivo).unwrap();
        let revisada = trabajo.mapa["acciones"]["guardar"].clone();
        trabajo.mapa["acciones"]["leer"]["error_revision"] = json!("Falta acreditar la rama");
        trabajo.cambios_de_revision += 1;
        escribir(&archivo, &trabajo).unwrap();
        let previo = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(previo["progreso"]["fallidas"], 1);
        let actual = iniciar(repo, "dibujo", false).unwrap();
        assert_eq!(actual["progreso"]["fallidas"], 0);
        assert_eq!(actual["mapa"]["acciones"]["guardar"], revisada);
        let lote = siguiente(repo, "dibujo").unwrap();
        assert_eq!(lote["accion_pendiente"], "leer");
        iniciar(repo, "dibujo", false).unwrap();
        assert_eq!(
            siguiente(repo, "dibujo").unwrap()["lote_id"],
            lote["lote_id"]
        );
    }

    #[test]
    fn la_portada_admite_una_pregunta_acreditada_antes_de_revisar_la_ficha() {
        let dir = repo();
        let repo = dir.path();
        iniciar(repo, "dibujo", false).unwrap();
        let ficha = ficha_guardar();
        let pregunta = "¿Qué cliente consume el valor?";
        let portada = json!({"acciones":{"guardar":ficha},"raices":["guardar"],"cobertura":{"servicio.ts":"Implementación"},
            "responsabilidades":[{"id":"datos","nombre":"Datos","proposito":"Leer","acciones":["guardar"]}],
            "preguntas_abiertas":[{"accion_id":"guardar","pregunta":pregunta,"fuentes":ficha["fuentes"]}]});
        entregar(repo, lote_actual(repo, portada)).unwrap();
        let estado = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(estado["publicable"], true);
        assert_eq!(estado["progreso"]["revisadas"], 0);
        let fase = siguiente(repo, "dibujo").unwrap();
        assert_eq!(fase["fase"], "profundidad");
        let r = json!({"acciones":{"guardar":{"profundidad":{"tipo":"documental","actor":"Lector","propiedades":["Fuente de consulta"]}}}});
        incorporar(repo, lote_actual(repo, r), Some(&fase)).unwrap();
        assert_eq!(siguiente(repo, "dibujo").unwrap()["por_revisar"], 0);
        let estado = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(estado["estado"], "parcial");
        assert_eq!(
            estado["mapa"]["acciones"]["guardar"]["decisiones"],
            json!(["Fuente de consulta"])
        );
    }

    #[test]
    fn deja_una_pregunta_citada_sin_reintentar_ni_declarar_lista_la_accion() {
        let dir = repo();
        let repo = dir.path();
        iniciar(repo, "dibujo", false).unwrap();
        let ficha = ficha_guardar();
        let pregunta = "¿Quién consume el valor fuera de la copia?";
        let portada = json!({"acciones":{"guardar":ficha},"raices":["guardar"],"cobertura":{"servicio.ts":"Implementa guardar"},
            "pendientes":[pregunta],"responsabilidades":[{"id":"escritura","nombre":"Escritura","proposito":"Guardar","acciones":["guardar"]}]});
        entregar(repo, lote_actual(repo, portada)).unwrap();
        let fase = siguiente(repo, "dibujo").unwrap();
        assert_eq!(fase["fase"], "profundidad");
        let revision =
            json!({"acciones":{"guardar":{"profundidad":{"tipo":"lineal","actor":"Servicio"}}}});
        incorporar(repo, lote_actual(repo, revision), Some(&fase)).unwrap();
        let cierre = siguiente(repo, "dibujo").unwrap();
        let mut respuesta = json!({"acciones":{},"cobertura":{},"preguntas_abiertas":[{"pregunta":pregunta,"accion_id":"guardar","fuentes":ficha["fuentes"]}]});
        respuesta["preguntas_abiertas"][0]["fuentes"][0]["linea"] = json!(99);
        assert!(incorporar(repo, lote_actual(repo, respuesta.clone()), Some(&cierre)).is_err());
        respuesta["preguntas_abiertas"][0]["fuentes"][0]["linea"] = json!(1);
        incorporar(repo, lote_actual(repo, respuesta), Some(&cierre)).unwrap();
        let estado = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(estado["estado"], "parcial");
        assert_eq!(estado["progreso"]["con_limites"], 1);
        assert_eq!(siguiente(repo, "dibujo").unwrap()["por_revisar"], 0);
    }

    #[test]
    fn recupera_lote_rechaza_version_y_localiza_fuentes() {
        let dir = repo();
        let repo = dir.path();
        let v = iniciar(repo, "dibujo", false).unwrap()["version"]
            .as_str()
            .unwrap()
            .to_owned();
        let contenido = json!({"acciones":{"guardar":ficha_guardar()},"raices":["guardar"],"cobertura":{"servicio.ts":"Implementa la acción."},"pendientes":[]});
        let lote = || Lote {
            documento_id: "dibujo".into(),
            version: v.clone(),
            lote_id: format!("{v}-0"),
            contenido: contenido.clone(),
        };
        let fase = siguiente(repo, "dibujo").unwrap();
        let mut vacio = lote();
        vacio.contenido["cobertura"] = objeto();
        assert!(incorporar(repo, vacio, Some(&fase)).is_err());
        assert_eq!(
            siguiente(repo, "dibujo").unwrap()["lote_id"],
            fase["lote_id"]
        );
        let mut historico = lote();
        historico.contenido["acciones"]["guardar"]["certeza"] = json!("ejecutado");
        historico.contenido["acciones"]["guardar"]["evidencia"] =
            json!({"version":"otra","resultado":"pasó","referencia":"recibo"});
        assert!(entregar(repo, historico).is_err());
        entregar(repo, lote()).unwrap();
        entregar(repo, lote()).unwrap();
        let e = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(e["estado"], "parcial");
        assert_eq!(siguiente(repo, "dibujo").unwrap()["fase"], "sintesis");
        assert_eq!(e["mapa"]["raices"], json!(["guardar"]));
        let consulta = || Consulta {
            ficha: e["mapa"]["acciones"]["guardar"].clone(),
            consulta: "cambiar el valor".into(),
            version: v.clone(),
        };
        fs::write(
            repo.join("servicio.ts"),
            "export function guardar() { return 2; }\n",
        )
        .unwrap();
        fs::write(
            repo.join("cliente.ts"),
            "import { guardar } from './servicio';\nexport const resultado = guardar();\n",
        )
        .unwrap();
        assert!(matches!(entregar(repo, lote()), Err(Error::Conflicto(_))));
        let actual = localizar(repo, consulta()).unwrap();
        assert_eq!(actual["fuentes"][0]["estado"], "cambió");
        assert!(lista(&actual["consumidores"]).contains(&json!("cliente.ts")));
        assert_eq!(actual["consumidores_nuevos"], json!(["cliente.ts"]));
        fs::remove_file(repo.join("servicio.ts")).unwrap();
        assert_eq!(
            localizar(repo, consulta()).unwrap()["fuentes"][0]["estado"],
            "retirada"
        );
        assert_eq!(siguiente(repo, "dibujo").unwrap()["faltan"], 0);
    }

    #[test]
    fn sintesis_conserva_una_rama_parcial_y_acredita_relaciones_antes_de_cerrar() {
        let dir = repo();
        let repo = dir.path();
        iniciar(repo, "dibujo", false).unwrap();
        let mut ficha = ficha_guardar();
        ficha["motivo"] = json!("Conservar la descripción del propósito");
        let mut destino = ficha_guardar();
        destino["id"] = json!("confirmar");
        destino["nombre"] = json!("Confirmar");
        ficha["subacciones"] = json!(["confirmar"]);
        entregar(
            repo,
            lote_actual(
                repo,
                json!({
                    "acciones":{"guardar":ficha,"confirmar":destino},
                    "raices":["guardar"],"cobertura":{"servicio.ts":"Implementa la acción."}
                }),
            ),
        )
        .unwrap();
        let fuente = json!({"ruta":"servicio.ts","linea":1,"rol":"responsable","simbolo":"guardar","huella":"inventada"});
        let salida = |id, hasta, etiqueta| {
            json!({
                "id":id,"desde":"verificar","hasta":hasta,"tipo":"secuencia","etiqueta":etiqueta,
                "fuentes":[fuente]
            })
        };
        ficha["flujo"] = json!({
            "inicio":"verificar",
            "pasos":[
                {"id":"verificar","nombre":"Verificar","tipo":"decision","regla":"¿Se admite la petición?","actor":"Servicio","fuentes":[fuente]},
                {"id":"rechazar","nombre":"Rechazar la petición","tipo":"resultado"}
            ],
            "lectura":["verificar"],
            "desenlaces":[
                {"clase":"efecto","condicion":"La petición se admite","paso":"confirmar","fuentes":[fuente]},
                {"clase":"error","condicion":"La petición es inválida","paso":"rechazar","fuentes":[fuente]}
            ],
            "relaciones":[salida("confirmado", "confirmar", "sí")]
        });
        let mut parcial = json!({
            "acciones":{"guardar":ficha},"cobertura":{},
            "responsabilidades":[{"id":"escritura","nombre":"Escritura","proposito":"Conservar cambios","acciones":["guardar"]}],
            "relaciones":[{"id":"usa-confirmar","desde":"guardar","hasta":"confirmar","tipo":"uso","etiqueta":"Confirma la escritura","fuentes":[fuente]}]
        });
        let fase = siguiente(repo, "dibujo").unwrap();
        let mut nombre_inventado = parcial.clone();
        nombre_inventado["acciones"]["guardar"]["flujo"]["pasos"][0]["fuentes"][0]["simbolo"] =
            json!("guarda");
        assert!(
            matches!(entregar(repo, lote_actual(repo, nombre_inventado)), Err(Error::Entrada(m)) if m.contains("literalmente"))
        );
        let mut invalido = parcial.clone();
        invalido["relaciones"][0]["hasta"] = json!("no-existe");
        assert!(
            matches!(entregar(repo, lote_actual(repo, invalido)), Err(Error::Entrada(m)) if m.contains("extremo desconocido"))
        );
        let mut invalido = parcial.clone();
        invalido["acciones"]["guardar"]["flujo"]["relaciones"][0]["fuentes"] = json!([]);
        assert!(
            matches!(entregar(repo, lote_actual(repo, invalido)), Err(Error::Entrada(m)) if m.contains("Faltan fuentes"))
        );
        assert_eq!(
            siguiente(repo, "dibujo").unwrap()["lote_id"],
            fase["lote_id"]
        );
        incorporar(repo, lote_actual(repo, parcial.clone()), Some(&fase)).unwrap();
        let estado = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(estado["estado"], "parcial");
        assert_eq!(estado["publicable"], true);
        assert_eq!(estado["progreso"]["revisadas"], 0);
        let fase = siguiente(repo, "dibujo").unwrap();
        assert_eq!(fase["accion_pendiente"], "confirmar");
        let confirmar =
            json!({"acciones":{"confirmar":{"profundidad":{"tipo":"lineal","actor":"Servicio"}}}});
        incorporar(repo, lote_actual(repo, confirmar), Some(&fase)).unwrap();
        let fase = siguiente(repo, "dibujo").unwrap();
        assert_eq!(fase["accion_pendiente"], "guardar");
        ficha["decisiones"] = json!(["¿Se admite la petición?"]);
        ficha["profundidad"] = json!({"tipo":"recorrido","actor":"Servicio","condiciones":{"¿Se admite la petición?":"verificar"}});
        ficha["flujo"]["pasos"][1]["actor"] = json!("Servicio");
        ficha["flujo"]["pasos"][1]["fuentes"] = json!([fuente]);
        let incompleto = json!({"acciones":{"guardar":ficha},"cobertura":{}});
        assert!(incorporar(repo, lote_actual(repo, incompleto), Some(&fase)).is_err());
        assert_eq!(
            siguiente(repo, "dibujo").unwrap()["lote_id"],
            fase["lote_id"]
        );
        let huella = &estado["mapa"]["acciones"]["guardar"]["fuentes"][0]["huella"];
        assert_eq!(
            estado["mapa"]["acciones"]["guardar"]["flujo"]["relaciones"][0]["fuentes"][0]["huella"],
            *huella
        );
        assert_eq!(
            estado["mapa"]["relaciones"][0]["fuentes"][0]["huella"],
            *huella
        );
        assert_ne!(*huella, fuente["huella"]);

        ficha["flujo"]["relaciones"]
            .as_array_mut()
            .unwrap()
            .push(salida("denegado", "rechazar", "no"));
        parcial = json!({"acciones":{"guardar":ficha},"cobertura":{}});
        let fase = siguiente(repo, "dibujo").unwrap();
        incorporar(repo, lote_actual(repo, parcial), Some(&fase)).unwrap();
        let completo = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(completo["estado"], "listo");
        assert_eq!(completo["mapa"]["relaciones"], estado["mapa"]["relaciones"]);

        fs::write(
            repo.join("servicio.ts"),
            "export const guardar = () => 2;\n",
        )
        .unwrap();
        let renovado = iniciar(repo, "dibujo", false).unwrap();
        assert_eq!(
            renovado["mapa"]["relaciones"],
            completo["mapa"]["relaciones"]
        );
        assert!(
            renovado["sintesis_pendiente"]
                .to_string()
                .contains("fuentes que cambiaron")
        );

        let invalido = json!({"acciones":{},"cobertura":{},"retirar_relaciones":["desconocida"]});
        assert!(
            matches!(entregar(repo, lote_actual(repo, invalido)), Err(Error::Entrada(m)) if m.contains("No existe"))
        );
        let revision = json!({
            "acciones":{},"cobertura":{"servicio.ts":"La llamada anterior ya no existe."},
            "pendientes":["Revisar el efecto del error con una prueba"]
        });
        entregar(repo, lote_actual(repo, revision)).unwrap();
        let fase = siguiente(repo, "dibujo").unwrap();
        assert_eq!(fase["relaciones_sintesis"][0]["id"], "usa-confirmar");
        ficha.as_object_mut().unwrap().remove("profundidad");
        let retiro = json!({
            "acciones":{"guardar":ficha},"cobertura":{},"retirar_relaciones":["usa-confirmar"]
        });
        incorporar(repo, lote_actual(repo, retiro), Some(&fase)).unwrap();
        let retirado = consultar_estado(repo, "dibujo").unwrap();
        assert_eq!(retirado["mapa"]["relaciones"], json!([]));
        assert_eq!(
            retirado["sintesis_pendiente"],
            json!(["confirmar: revisa la fuente modificada o retirada servicio.ts"])
        );
        assert_eq!(
            retirado["mapa"]["pendientes"],
            json!(["Revisar el efecto del error con una prueba"])
        );
        let guardado = &retirado["mapa"]["acciones"]["guardar"];
        let actualizada = &guardado["fuentes"][0]["huella"];
        assert_ne!(*actualizada, *huella);
        assert_eq!(
            *actualizada,
            guardado["flujo"]["relaciones"][0]["fuentes"][0]["huella"]
        );
        assert_eq!(guardado["motivo"], "Conservar la descripción del propósito");
    }
}
