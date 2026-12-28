use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;

#[derive(Debug)]
pub enum Error {
    Entrada(String),
    Conflicto(String),
    ConflictoDocumento,
    ReenviarIndice,
    ReleerContexto(&'static str),
    RevisarFuentes { rutas: String, contraste: String },
    Archivo(String),
}

impl Error {
    pub(crate) fn mensaje(self) -> String {
        match self {
            Self::ReenviarIndice => "Reenvía el índice.".into(),
            Self::ReleerContexto(mensaje) => mensaje.into(),
            Self::RevisarFuentes { rutas, contraste } => format!(
                "Revisa las fuentes en esta copia: {rutas}. Si el acuerdo sigue vigente confirma esta comparación: {contraste}"
            ),
            Self::ConflictoDocumento => {
                "El archivo ya existe o cambió en disco. Tu edición sigue aquí.".into()
            }
            Self::Entrada(s) | Self::Conflicto(s) | Self::Archivo(s) => s,
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Self::Archivo(format!("Error de acceso al proyecto: {e}"))
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Diseno {
    formato: u8,
    pub(crate) accion: String,
    pub(crate) regla: String,
    pub(crate) motivo: String,
    pub(crate) borrador: String,
}

#[derive(Serialize)]
pub struct Proyecto {
    repo: PathBuf,
    rama: String,
    diseno: Option<Diseno>,
}

#[derive(Deserialize)]
pub struct Guardado {
    repo: PathBuf,
    rama: String,
    anterior: Option<Diseno>,
    diseno: Diseno,
}

fn git(repo: &Path, args: &[&str]) -> Result<String, Error> {
    let salida = crate::plataforma::programa("git")
        .arg("-C")
        .arg(repo)
        .args(args)
        .output()
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound => Error::Archivo(
                "Filum no encontró Git. Instala Git y reinicia Filum para abrir este proyecto. \
                 Para ver la pizarra sin Git, abre una copia del archivo .filum fuera del proyecto."
                    .into(),
            ),
            _ => e.into(),
        })?;
    if !salida.status.success() {
        return Err(Error::Entrada(format!(
            "Git: {}",
            String::from_utf8_lossy(&salida.stderr).trim()
        )));
    }
    String::from_utf8(salida.stdout)
        .map(|s| s.trim_end_matches(['\n', '\r']).to_owned())
        .map_err(|_| Error::Entrada("La vista necesita una ruta Git legible en UTF-8.".into()))
}

pub(crate) fn raiz(ruta: &Path) -> Result<PathBuf, Error> {
    let raiz = git(ruta, &["rev-parse", "--show-toplevel"])?;
    Ok(fs::canonicalize(raiz)?)
}

pub(crate) fn rama(repo: &Path) -> Result<String, Error> {
    if let Ok(nombre) = git(repo, &["symbolic-ref", "--quiet", "--short", "HEAD"]) {
        Ok(nombre)
    } else {
        Ok(format!(
            "HEAD separado · {}",
            git(repo, &["rev-parse", "--verify", "HEAD"])?
        ))
    }
}

pub(crate) const ARCHIVO_LOCAL: &str = "Archivo local";

/// Un .git vacío en un antepasado (p. ej. HOME) no es un proyecto.
/// Ante datos, enlaces o errores de lectura se conserva la protección de Git.
/// La identidad del cliente MCP se comprueba aparte contra la copia autorizada.
pub(crate) fn hay_marca_git(carpeta: &Path) -> bool {
    carpeta.ancestors().any(|p| {
        let marca = p.join(".git");
        match fs::symlink_metadata(&marca) {
            Err(e) => e.kind() != ErrorKind::NotFound,
            Ok(m) => {
                p == carpeta
                    || !m.is_dir()
                    || !crate::plataforma::sin_redireccion(&m)
                    || !fs::read_dir(marca).is_ok_and(|mut datos| datos.next().is_none())
            }
        }
    })
}

pub(crate) fn rama_documento(carpeta: &Path) -> Result<String, Error> {
    match rama(carpeta) {
        Err(_) if std::env::var_os("GIT_DIR").is_none() && !hay_marca_git(carpeta) => {
            Ok(ARCHIVO_LOCAL.into())
        }
        otra => otra,
    }
}

pub(crate) fn confirmar_documento(carpeta: &Path, esperada: &str) -> Result<(), Error> {
    comparar_rama(&rama_documento(carpeta)?, esperada)
}

pub(crate) fn exigir_repositorio(carpeta: &Path, esperada: Option<&str>) -> Result<(), Error> {
    let actual = rama_documento(carpeta)?;
    if let Some(esperada) = esperada {
        comparar_rama(&actual, esperada)?;
    }
    if actual == ARCHIVO_LOCAL {
        return Err(Error::Entrada(
            "Abre el archivo en el repositorio para contrastar sus fuentes o actualizar el mapa."
                .into(),
        ));
    }
    Ok(())
}

pub(crate) fn comprobar_tipo(ruta: &Path, directorio: bool) -> Result<(), Error> {
    match fs::symlink_metadata(ruta) {
        Ok(m) if (directorio && m.is_dir()) || (!directorio && m.is_file()) => Ok(()),
        Ok(_) => Err(Error::Entrada(format!(
            "Tipo de archivo inesperado en {}.",
            ruta.display()
        ))),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

pub(crate) fn leer(repo: &Path) -> Result<Option<Diseno>, Error> {
    let carpeta = repo.join(".filum");
    comprobar_tipo(&carpeta, true)?;
    let archivo = carpeta.join("taller.json");
    comprobar_tipo(&archivo, false)?;
    match fs::read(archivo) {
        Ok(bytes) => {
            let diseno: Diseno = serde_json::from_slice(&bytes)
                .map_err(|e| Error::Entrada(format!("No se pudo leer el diseño guardado: {e}")))?;
            validar(&diseno)?;
            Ok(Some(diseno))
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn validar(diseno: &Diseno) -> Result<(), Error> {
    if diseno.formato != 1 || diseno.accion.trim().is_empty() || diseno.regla.trim().is_empty() {
        return Err(Error::Entrada(
            "Se necesita un diseño de formato 1 con acción y regla.".into(),
        ));
    }
    Ok(())
}

pub fn abrir(ruta: &Path) -> Result<Proyecto, Error> {
    let repo = raiz(ruta)?;
    let destino = rama(&repo)?;
    let diseno = leer(&repo)?;
    confirmar_rama(&repo, &destino)?;
    Ok(Proyecto {
        repo,
        rama: destino,
        diseno,
    })
}

pub(crate) fn confirmar_rama(repo: &Path, esperada: &str) -> Result<(), Error> {
    comparar_rama(&rama(repo)?, esperada)
}

fn comparar_rama(actual: &str, esperada: &str) -> Result<(), Error> {
    if actual != esperada {
        return Err(Error::Conflicto(format!(
            "Estabas editando en {esperada}. Ahora estás en {actual}. Tu edición sigue aquí. Vuelve a {esperada} para guardarla."
        )));
    }
    Ok(())
}

pub fn guardar(pedido: Guardado) -> Result<Proyecto, Error> {
    validar(&pedido.diseno)?;
    let repo = raiz(&pedido.repo)?;
    if repo != pedido.repo {
        return Err(Error::Conflicto(
            "Cambió la raíz del proyecto. Tu edición sigue aquí.".into(),
        ));
    }
    // Serializa los guardados incluso entre dos instancias de la pizarra.
    let _lock = bloquear(&repo)?;
    confirmar_rama(&repo, &pedido.rama)?;
    let previo = leer(&repo)?;
    if previo != pedido.anterior {
        return Err(Error::Conflicto("El diseño guardado cambió. Tu edición sigue aquí. Revisa la copia actual antes de continuar.".into()));
    }
    if let Some(anterior) = &previo
        && anterior.regla != pedido.diseno.regla
    {
        return Err(Error::Entrada(
            "Propón cambios de la regla en el borrador.".into(),
        ));
    }
    let carpeta = repo.join(".filum");
    fs::create_dir_all(&carpeta)?;
    let mut temporal = NamedTempFile::new_in(&carpeta)?;
    serde_json::to_writer_pretty(&mut temporal, &pedido.diseno)
        .map_err(|e| Error::Archivo(e.to_string()))?;
    writeln!(temporal)?;
    temporal.as_file().sync_all()?;
    confirmar_rama(&repo, &pedido.rama)?;
    temporal
        .persist(carpeta.join("taller.json"))
        .map_err(|e| e.error)?;
    Ok(Proyecto {
        repo,
        rama: pedido.rama,
        diseno: Some(pedido.diseno),
    })
}

pub(crate) fn bloquear(repo: &Path) -> Result<File, Error> {
    let git_dir = git(repo, &["rev-parse", "--absolute-git-dir"])?;
    bloquear_archivo(&Path::new(&git_dir).join("filum-taller.lock"))
}

pub(crate) fn bloquear_documento(carpeta: &Path, rama: &str) -> Result<File, Error> {
    confirmar_documento(carpeta, rama)?;
    if rama != ARCHIVO_LOCAL {
        return bloquear(carpeta);
    }
    #[cfg(unix)]
    {
        let lock = File::open(carpeta)?;
        lock.lock()?;
        Ok(lock)
    }
    #[cfg(windows)]
    return bloqueo_local_windows(&carpeta.join(".filum-guardado.lock"));
    #[cfg(not(any(unix, windows)))]
    bloquear_archivo(&carpeta.join(".filum-guardado.lock"))
}

#[cfg(windows)]
fn bloqueo_local_windows(ruta: &Path) -> Result<File, Error> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};

    const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x0400_0000;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

    // Se mantiene la ruta de versiones anteriores para que dos procesos
    // compartan el candado. Sólo el archivo creado aquí puede autodestruirse.
    let abrir = || {
        let nuevo = File::options()
            .read(true)
            .write(true)
            .create_new(true)
            .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
            .open(ruta);
        match nuevo {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => File::options()
                .read(true)
                .write(true)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(ruta),
            otro => otro,
        }
    };

    // Entre crear y abrir puede desaparecer el último identificador de otro
    // proceso. Windows también niega la apertura mientras termina de borrarlo.
    let mut reintentos = 10;
    loop {
        match abrir() {
            Ok(lock) => {
                let m = lock.metadata()?;
                if !m.is_file() || m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                    return Err(Error::Entrada("El candado no es un archivo normal.".into()));
                }
                lock.lock()?;
                return Ok(lock);
            }
            Err(e)
                if reintentos > 0
                    && matches!(e.kind(), ErrorKind::NotFound | ErrorKind::PermissionDenied) =>
            {
                reintentos -= 1;
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            Err(e) => return Err(e.into()),
        }
    }
}

fn bloquear_archivo(lock_path: &Path) -> Result<File, Error> {
    comprobar_tipo(lock_path, false)?;
    let lock = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(lock_path)?;
    lock.lock()?;
    Ok(lock)
}

#[cfg(test)]
mod marcas_git {
    use super::*;

    #[test]
    fn solo_se_omite_un_directorio_vacio_en_un_antepasado() {
        let base = tempfile::tempdir().unwrap();
        let config = base.path().join("perfil");
        fs::create_dir(&config).unwrap();
        let git = base.path().join(".git");
        fs::create_dir(&git).unwrap();
        assert!(!hay_marca_git(&config));
        assert!(hay_marca_git(base.path()));
        fs::write(git.join("HEAD"), "dañado").unwrap();
        assert!(hay_marca_git(&config));
        fs::remove_dir_all(&git).unwrap();
        fs::write(&git, "gitdir: ../otro").unwrap();
        assert!(hay_marca_git(&config));
        #[cfg(unix)]
        {
            fs::remove_file(&git).unwrap();
            std::os::unix::fs::symlink(&config, &git).unwrap();
            assert!(hay_marca_git(&config));
        }
    }
}
