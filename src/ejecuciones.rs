pub(crate) mod aislamiento;
mod asistido;
pub(crate) mod correccion;
mod custodia;
mod directo;
pub(crate) mod encargo;
pub(crate) mod entradas;
pub(crate) mod entrega;
pub(crate) mod fragmento;
mod informe;
mod manifiesto;
mod parches;
pub(crate) mod rastro;
mod recuperacion;
mod tramos;
pub(crate) mod traza;
pub mod verificacion;
use crate::{
    contratos::Revision,
    inventario,
    procedencia::{self, Base, sha},
    registro::{self, Error},
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::Command,
};
use tempfile::NamedTempFile;

pub(crate) fn entrada(s: &str) -> Error {
    Error::Entrada(s.into())
}
pub(crate) fn mensaje(e: Error) -> String {
    e.mensaje()
}
pub(crate) fn escribir(p: &Path, bytes: &[u8]) -> Result<(), Error> {
    let dir = p.parent().ok_or_else(|| entrada("Falta la carpeta"))?;
    fs::create_dir_all(dir)?;
    let mut f = NamedTempFile::new_in(dir)?;
    f.write_all(bytes)?;
    f.as_file().sync_all()?;
    f.persist(p).map_err(|e| e.error)?;
    #[cfg(unix)]
    fs::File::open(dir)?.sync_all()?;
    Ok(())
}
pub(crate) fn json<T: Serialize>(p: &Path, v: &T) -> Result<(), Error> {
    escribir(
        p,
        &serde_json::to_vec_pretty(v).map_err(|e| Error::Archivo(e.to_string()))?,
    )
}
pub(crate) fn leer<T: DeserializeOwned>(p: &Path) -> Result<T, Error> {
    serde_json::from_slice(&fs::read(p)?).map_err(|e| Error::Archivo(e.to_string()))
}

#[derive(
    Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default, schemars::JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Modo {
    #[default]
    Controlado,
    Asistido,
    Directo,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Intento {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    recuperacion: Option<recuperacion::Recuperacion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    archivos_aplicados: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) reclamante: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) entregante: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) perfil: Option<traza::Perfil>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) serie: Option<correccion::Serie>,
    #[serde(default)]
    pub(crate) corrigiendo: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) operacion: Option<String>,
    #[serde(default)]
    pub(crate) modo: Modo,
    pub id: String,
    pub documento: String,
    pub contrato: String,
    pub revision: u32,
    pub sello: String,
    pub destino: Base,
    pub estado: String,
    pub detalle: String,
    pub primer_envio: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aviso_mapa: Option<String>,
}
#[derive(Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Tramo {
    pub intento: String,
    pub sha256: String,
    pub desde: usize,
    pub hasta: usize,
}
#[derive(Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Cambio {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tramo: Option<Tramo>,
    pub ruta: String,
    /// Texto exacto y único de partida. Null para crear un archivo.
    pub antes: Option<String>,
    /// Sustitución. Null para borrar un archivo cuyo contenido completo figura en antes.
    pub despues: Option<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrimerParche {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) comandos: Vec<directo::Orden>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pregunta: Option<String>,
    pub cambios: Vec<Cambio>,
}
pub fn almacen(repo: &Path) -> Result<PathBuf, Error> {
    let o = crate::plataforma::programa("git")
        .current_dir(repo)
        .args(["rev-parse", "--absolute-git-dir"])
        .output()?;
    if !o.status.success() {
        return Err(entrada("Vincula el repositorio de destino."));
    }
    Ok(Path::new(String::from_utf8_lossy(&o.stdout).trim()).join("filum-ejecuciones"))
}
pub fn directorio(repo: &Path, id: &str) -> Result<PathBuf, Error> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| entrada("Intento inválido."))?;
    Ok(almacen(repo)?.join(id.to_string()))
}
pub struct Encargo<'a> {
    pub reclamante: Option<String>,
    pub mapa: Option<crate::mapa::Actualizacion>,
    pub documento: &'a str,
    pub contrato: &'a str,
    pub revision: &'a Revision,
    pub rama: &'a str,
    pub automatico: bool,
    pub(crate) correcciones: u8,
    pub(crate) modo: Modo,
    pub conexiones: crate::agentes::Conexiones,
    pub ampliacion: crate::agentes::contexto::Permisos,
    pub reintentar: Option<&'a str>,
    pub fuentes_revisadas: Option<&'a str>,
}
pub fn clave(doc: &str, contrato: &str, sello: &str, rama: &str) -> String {
    sha(serde_json::to_string(&(doc, contrato, sello, rama))
        .unwrap()
        .as_bytes())
}
fn ultimo(repo: &Path, clave: &str) -> Result<Option<Intento>, Error> {
    let path = almacen(repo)?.join("vigentes").join(clave);
    match fs::read_to_string(path) {
        Ok(id) => Ok(Some(leer(&directorio(repo, &id)?.join("intento.json"))?)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}
fn captura(
    repo: &Path,
    dir: &Path,
    rev: &Revision,
    permisos: &crate::agentes::contexto::Permisos,
    archivos: &[serde_json::Value],
) -> Result<Vec<serde_json::Value>, Error> {
    let base = dir.join("base");
    fs::create_dir_all(&base)?;

    let mut accesibles = Vec::new();
    for a in archivos {
        let ruta = a["ruta"]
            .as_str()
            .ok_or_else(|| entrada("Ruta sin identificar."))?;
        if !permisos.puede_leer(ruta) {
            continue;
        }
        let path = repo.join(ruta);
        if fs::metadata(&path)?.len() > 2 * 1024 * 1024 {
            continue;
        }
        let h = a["huella"].as_str().unwrap_or("");
        match crate::fuente::texto_acreditado(repo, ruta, h) {
            Ok(s) => {
                escribir(&base.join(ruta), s.as_bytes())?;
                accesibles.push(a.clone());
            }
            Err(e)
                if rev
                    .origenes
                    .iter()
                    .any(|o| o.fuentes.iter().any(|f| f.ruta == ruta)) =>
            {
                return Err(e);
            }
            Err(_) => (),
        }
    }
    json(&dir.join("permisos.json"), &permisos)?;
    json(&dir.join("inventario.json"), &archivos)?;
    json(&dir.join("acuerdo.json"), rev)?;
    Ok(accesibles)
}

pub(crate) fn comprobar_destino(repo: &Path, revision: &Revision) -> Result<(), Error> {
    if !revision.contenido.solo_comprobar
        && revision.contenido.impacto.is_empty()
        && procedencia::base(repo)?.commit.is_none()
    {
        return Err(entrada(
            "Aprueba los archivos que se crearán en el proyecto vacío.",
        ));
    }
    for fila in &revision.contenido.impacto {
        use crate::experiencia::Uso;
        if matches!(fila.uso, Uso::Crear | Uso::Modificar) {
            let existe = parches::camino(repo, &fila.ruta)?.try_exists()?;
            if (fila.uso == Uso::Crear) == existe {
                return Err(Error::Conflicto(format!(
                    "Revisa si corresponde crear o modificar la ruta {}.",
                    fila.ruta
                )));
            }
        }
    }
    Ok(())
}

pub fn comenzar(
    repo: &Path,
    q: Encargo,
    vigente: impl Fn() -> Result<(), Error> + Send + 'static,
) -> Result<Intento, Error> {
    let candado = registro::bloquear(repo)?;
    parches::recuperar(repo)?;
    registro::confirmar_rama(repo, q.rama)?;
    let sello = q
        .revision
        .sello
        .as_deref()
        .ok_or_else(|| entrada("Aprueba la revisión."))?;
    let llave = clave(q.documento, q.contrato, sello, q.rama);
    let anterior = if let Some(mut i) = ultimo(repo, &llave)? {
        recuperacion::conciliar(repo, &mut i)?;
        if q.reintentar != Some(i.id.as_str()) {
            return Ok(i);
        }
        if i.corrigiendo
            || matches!(
                i.estado.as_str(),
                "preparando" | "codex" | "aplicando" | "verificando"
            )
        {
            return Err(entrada("El intento sigue en curso."));
        }
        Some(i.id)
    } else {
        None
    };
    let solo = q.revision.contenido.solo_comprobar;
    if solo && q.modo != Modo::Controlado {
        return Err(entrada("Para comprobar sin editar usa el modo controlado."));
    }
    let reserva = directo::reservar(repo, q.modo)?;
    let (comandos, referencias) = verificacion::procedimientos(repo, sello)?.separar();
    if solo && comandos.is_empty() {
        return Err(entrada(
            "Revisa y autoriza las comprobaciones locales antes de continuar.",
        ));
    }
    let sesion = (q.automatico && !solo)
        .then(|| {
            q.conexiones
                .iniciar(crate::agentes::Operacion::Ejecutar, repo)
        })
        .transpose()?;
    let inv = inventario::reconocer(repo)?;
    let archivos = inv["archivos"]
        .as_array()
        .ok_or_else(|| entrada("Inventario incompleto."))?;
    let mut diferencias = vec![];
    for c in q.revision.origenes.iter().flat_map(|o| &o.fuentes) {
        let h = archivos
            .iter()
            .find(|a| a["ruta"] == c.ruta)
            .and_then(|a| a["huella"].as_str());
        if h.is_none() || h != c.huella.as_deref() {
            diferencias.push((&c.ruta, h));
        }
    }
    let contraste = sha(&serde_json::to_vec(&diferencias).unwrap());
    if !diferencias.is_empty() && q.fuentes_revisadas != Some(&contraste) {
        return Err(Error::RevisarFuentes {
            rutas: diferencias
                .iter()
                .map(|(p, _)| p.as_str())
                .collect::<Vec<_>>()
                .join(", "),
            contraste,
        });
    }
    let destino = procedencia::base(repo)?;
    let mut permisos = crate::agentes::contexto::Permisos::desde(q.revision, &q.ampliacion)?;
    if archivos.is_empty() && !solo {
        permisos.delimitado = true;
        if !q.ampliacion.escritura.is_empty() {
            return Err(entrada(
                "Aprueba los archivos que se crearán en el proyecto vacío.",
            ));
        }
    }
    comprobar_destino(repo, q.revision)?;
    let id = uuid::Uuid::new_v4().to_string();
    let dir = directorio(repo, &id)?;
    let accesibles = captura(repo, &dir, q.revision, &permisos, archivos)?;
    if q.modo == Modo::Directo {
        directo::abrir(repo, &dir)?;
    }
    if let Some(previo) = anterior {
        json(&dir.join("anterior.json"), &previo)?;
    }
    json(&dir.join("procedimientos.json"), &comandos)?;
    json(&dir.join("referencias.json"), &referencias)?;
    if let Some(mapa) = q.mapa {
        json(&dir.join("mapa.json"), &mapa)?;
    }
    let mut i = Intento {
        recuperacion: None,
        archivos_aplicados: None,
        reclamante: q.reclamante,
        entregante: None,
        perfil: Some(if solo {
            traza::Perfil::comprobacion()
        } else {
            traza::Perfil::desde(sesion.as_ref())
        }),
        serie: None,
        corrigiendo: false,
        operacion: sesion.as_ref().map(|s| s.id.clone()),
        aviso_mapa: None,
        modo: q.modo,
        id,
        documento: q.documento.into(),
        contrato: q.contrato.into(),
        revision: q.revision.numero,
        sello: sello.into(),
        destino,
        estado: if solo {
            "verificando"
        } else if q.automatico {
            "codex"
        } else {
            "esperando_parche"
        }
        .into(),
        detalle: String::new(),
        primer_envio: None,
    };
    if let Some(s) = &sesion {
        correccion::abrir(repo, &dir, &mut i, q.correcciones, s)?;
    }
    if !solo {
        encargo::fijar(
            &dir,
            &i,
            q.revision,
            &permisos,
            &accesibles,
            q.conexiones.idioma,
        )?;
    }
    json(&dir.join("intento.json"), &i)?;
    escribir(
        &almacen(repo)?.join("vigentes").join(llave),
        i.id.as_bytes(),
    )?;
    if solo {
        let guardia = fs::File::create(dir.join("pruebas.lock"))?;
        guardia.lock()?;
        drop(candado);
        vigente()?;
        verificacion::terminar(repo, &dir, &mut i, true)?;
        return Ok(i);
    }
    if let Some(sesion) = sesion {
        let worker = fs::File::create(dir.join("worker.lock"))?;
        worker.lock()?;
        let repo = repo.to_owned();
        std::thread::spawn(move || {
            let _reserva = reserva;
            if let Err(e) =
                correccion::trabajar(&repo, dir, worker, &sesion, &q.conexiones, &vigente)
            {
                eprintln!(
                    "Filum · No se pudo finalizar el registro del intento: {}",
                    mensaje(e)
                );
            }
        });
    }
    drop(candado);
    Ok(i)
}
fn invocar(dir: &Path, sesion: &crate::agentes::Sesion) -> Result<PrimerParche, Error> {
    let texto = serde_json::json!({"type":["string","null"]});
    let tramo = serde_json::json!({"anyOf":[{"type":"null"},{"type":"object","properties":{"intento":{"type":"string"},"sha256":{"type":"string"},"desde":{"type":"integer"},"hasta":{"type":"integer"}},"required":["intento","sha256","desde","hasta"],"additionalProperties":false}]});
    let cambio = serde_json::json!({"type":"object","properties":{"ruta":{"type":"string"},"antes":texto,"despues":texto,"tramo":tramo},"required":["ruta","antes","despues","tramo"],"additionalProperties":false});
    let mut formato = serde_json::json!({"type":"object","properties":{"cambios":{"type":"array","items":cambio},"pregunta":texto},"required":["cambios","pregunta"],"additionalProperties":false});
    let texto = fs::read_to_string(dir.join("encargo.json"))?;
    if leer::<Intento>(&dir.join("intento.json"))?.modo == Modo::Directo {
        formato["properties"]["comandos"] = serde_json::json!({"type":"array","maxItems":6,"items":{"type":"object","properties":{"accion":{"type":"string","enum":["sintaxis_js","sintaxis_python","revisar_diff"]},"ruta":{"type":"string"}},"required":["accion","ruta"],"additionalProperties":false}});
        formato["required"] = serde_json::json!(["cambios", "pregunta", "comandos"]);
    }
    // El esquema es privado hasta invocar al agente. Windows puede impedir
    // sustituir el archivo mientras siga abierto. Escribimos en el mismo.
    let schema = NamedTempFile::new()?;
    serde_json::to_writer_pretty(schema.as_file(), &formato)
        .map_err(|e| Error::Archivo(format!("No se pudo preparar el formato del parche: {e}")))?;
    let respuesta = sesion.invocar(crate::agentes::Peticion {
        lote: None,
        operacion: crate::agentes::Operacion::Ejecutar,
        carpeta: &dir.join("base"),
        texto: &texto,
        esquema: Some(schema.path()),
    })?;
    json(
        &dir.join("respuesta-recibida.json"),
        &sha(respuesta.as_bytes()),
    )?;
    serde_json::from_str(&respuesta).map_err(|_| entrada("El agente devolvió una respuesta incompleta o inválida. Revisa el intento antes de volver a pedirlo."))
}
pub fn recibir(
    repo: &Path,
    dir: &Path,
    p: PrimerParche,
    entregante: Option<String>,
    vigente: impl Fn() -> Result<(), Error>,
    control: Option<&crate::agentes::Control>,
    conexiones: &crate::agentes::Conexiones,
) -> Result<Intento, Error> {
    let _lock = registro::bloquear(repo)?;
    parches::recuperar(repo)?;
    let path = dir.join("intento.json");
    let mut i: Intento = leer(&path)?;
    if i.primer_envio.is_none() && !matches!(i.estado.as_str(), "codex" | "esperando_parche") {
        return Err(Error::Conflicto(
            "Este intento ya no admite una entrega.".into(),
        ));
    }
    let bytes = serde_json::to_vec_pretty(&p).map_err(|e| Error::Archivo(e.to_string()))?;
    let h = sha(&bytes);
    if let Some(primer) = &i.primer_envio {
        if primer == &h {
            return Ok(i);
        }
        return Err(Error::Conflicto(
            "Este intento ya conserva su primer parche.".into(),
        ));
    }
    let _reserva = if control.is_none() {
        if i.modo != Modo::Controlado {
            return Err(entrada(
                "Un chat externo solo puede entregar en modo controlado.",
            ));
        }
        Some(directo::reservar(repo, Modo::Controlado)?)
    } else {
        None
    };
    let envio = dir.join("primer-envio.json");
    if envio.try_exists()? {
        return Err(entrada("Ya existe una primera entrega distinta."));
    }
    escribir(&envio, &bytes)?;
    i.entregante = entregante;
    i.primer_envio = Some(h);
    i.estado = "parche_recibido".into();
    json(&path, &i)?;
    if i.modo != Modo::Controlado
        && p.pregunta.is_none()
        && !p.cambios.is_empty()
        && (p.comandos.is_empty() || i.modo == Modo::Directo)
    {
        let control = control.ok_or_else(|| entrada("Falta autorización de la sesión."))?;
        let guardia = fs::File::create(dir.join("pruebas.lock"))?;
        guardia.lock()?;
        i.estado = "verificando".into();
        i.detalle = if i.modo == Modo::Directo {
            "Comprobando la carpeta antes de editar…"
        } else {
            "Probando una copia aislada. Tu carpeta sigue intacta."
        }
        .into();
        json(&path, &i)?;
        drop(_lock);
        let res = if i.modo == Modo::Directo {
            directo::ejecutar(repo, dir, &mut i, &p, &vigente, control)
        } else {
            asistido::comprobar(repo, dir, &mut i, &p, &vigente, control)
        };
        if let Err(e) = res {
            let guard = registro::bloquear(repo)?;
            parches::recuperar(repo)?;
            i.estado = if matches!(e, Error::Conflicto(_)) {
                "conflicto"
            } else {
                "fallo"
            }
            .into();
            i.detalle = mensaje(e);
            if i.modo == Modo::Directo {
                directo::interrumpido(repo, dir, &i)?;
                i.detalle
                    .push_str(" Se conservan las escrituras realizadas en la carpeta.");
            }
            json(&path, &i)?;
            drop(guard);
            verificacion::terminar(repo, dir, &mut i, false)?;
        }
        if i.serie.is_none()
            && (i.estado == "comprobado"
                || (i.modo == Modo::Directo && dir.join("aplicado.patch").is_file()))
            && control.comprobar().is_ok()
            && vigente().is_ok()
        {
            actualizar_mapa(repo, dir, &mut i, conexiones)?;
        }
        return Ok(i);
    }
    if let Err(e) = registro::confirmar_rama(repo, &i.destino.rama)
        .and_then(|_| vigente())
        .and_then(|_| match &p.pregunta {
            _ if !p.comandos.is_empty() => Err(entrada(
                "Las órdenes adicionales requieren un parche en YOLO directo.",
            )),
            Some(pregunta) if p.cambios.is_empty() && !pregunta.trim().is_empty() => {
                i.estado = "decision_pendiente".into();
                i.detalle = pregunta.trim().into();
                Ok(())
            }
            Some(_) => Err(entrada("Entrega una pregunta concreta con cambios vacíos.")),
            None if p.cambios.is_empty() => Err(entrada("La entrega está vacía.")),
            None => parches::aplicar(repo, dir, &mut i, &p),
        })
    {
        parches::recuperar(repo)?;
        i.estado = if matches!(e, Error::Conflicto(_)) {
            "conflicto"
        } else {
            "fallo"
        }
        .into();
        i.detalle = mensaje(e);
        json(&path, &i)?;
    }
    directo::interrumpido(repo, dir, &i)?;
    let aplicado = i.estado == "aplicado";
    let guardia = fs::File::create(dir.join("pruebas.lock"))?;
    guardia.lock()?;
    if aplicado {
        i.estado = "verificando".into();
        json(&path, &i)?;
    }
    drop(_lock);
    verificacion::terminar(repo, dir, &mut i, aplicado)?;
    // Sólo la primera aplicación puede pedir este trabajo. Consultas y reenvíos nunca lo lanzan.
    if aplicado {
        actualizar_mapa(repo, dir, &mut i, conexiones)?;
    }
    Ok(i)
}
fn actualizar_mapa(
    repo: &Path,
    dir: &Path,
    i: &mut Intento,
    conexiones: &crate::agentes::Conexiones,
) -> Result<(), Error> {
    let path = dir.join("intento.json");
    if dir.join("mapa.json").is_file() {
        let resultado = leer::<crate::mapa::Actualizacion>(&dir.join("mapa.json"))
            .and_then(|m| m.solicitar(repo, conexiones));
        i.aviso_mapa = Some(match resultado {
            Ok(v) if v["estado"] == "sin_cambios" => "El inventario del mapa ya coincidía.".into(),
            Ok(v) if v["estado"] == "en_espera" => "Revisión del mapa en espera.".into(),
            Ok(_) => "Se solicitó actualizar las acciones afectadas.".into(),
            Err(_) => "Revisa la copia y pulsa Actualizar mapa para contrastar este parche.".into(),
        });
        json(&path, &i)?;
    }
    Ok(())
}
/// El índice y el intento deben pertenecer al mismo instante. Una corrección
/// puede haber reemplazado al intento anterior mientras se esperaba el bloqueo.
impl Intento {
    pub(crate) fn escritura_confirmada(&self, dir: &Path) -> Result<bool, Error> {
        if let Some(n) = self.archivos_aplicados {
            return Ok(n > 0);
        }
        Ok(verificacion::del_intento(dir, self)?
            .is_some_and(|r| r.artefactos.contains_key("aplicado.patch")))
    }
}

pub fn consultar(repo: &Path, clave: &str) -> Result<Option<Intento>, Error> {
    let _g = registro::bloquear(repo)?;
    consultar_bloqueado(repo, clave)
}

// Actividad ya retiene el bloqueo al reunir los contratos de la pizarra.
pub(crate) fn consultar_bloqueado(repo: &Path, clave: &str) -> Result<Option<Intento>, Error> {
    parches::recuperar(repo)?;
    let Some(mut i) = ultimo(repo, clave)? else {
        return Ok(None);
    };
    recuperacion::conciliar(repo, &mut i)?;
    Ok(Some(i))
}

pub(crate) fn comprobar_acceso(repo: &Path) -> Result<(), Error> {
    let _reserva = directo::reservar(repo, Modo::Directo)?;
    let _prueba = NamedTempFile::new_in(repo)
        .map_err(|_| entrada("Filum no puede escribir en esta carpeta."))?;
    Ok(())
}
