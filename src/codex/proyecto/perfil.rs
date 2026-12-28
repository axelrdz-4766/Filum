// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Datos de la instalación en el equipo. Una copia de Git nunca los aporta.
use super::*;
use std::{
    fs,
    io::Write,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};
use tempfile::NamedTempFile;

#[cfg(windows)]
mod windows;

pub(super) fn ahora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
pub(in crate::codex) struct Alta {
    #[serde(default)]
    pub modo: Modo,
    #[serde(default)]
    pub revision: String,
    #[serde(default)]
    pub(super) reserva: Option<permanente::Reserva>,
    #[serde(default)]
    pub duracion: Duracion,
    #[serde(default)]
    pub sesion: Option<String>,
    pub hasta: u64,
    pub permiso: accesos::Permiso,
}
#[derive(Serialize, Deserialize)]
pub(super) struct Preferencias {
    pub secreto: String,
    pub clientes: std::collections::BTreeMap<String, Alta>,
    #[serde(default)]
    pub vinculos: std::collections::BTreeMap<String, Eleccion>,
}
impl Default for Preferencias {
    fn default() -> Self {
        Self {
            secreto: format!("{}{}", Uuid::new_v4(), Uuid::new_v4()),
            clientes: Default::default(),
            vinculos: Default::default(),
        }
    }
}

pub(super) fn archivo(path: &Path) -> Result<Option<Vec<u8>>, Error> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Ok(m) if m.is_file() && escritorio::sin_redireccion(&m) && m.len() <= 4 * 1024 * 1024 => {
            Ok(Some(fs::read(path)?))
        }
        _ => Err(entrada(
            "Revisa la configuración local. Se necesita un archivo normal de hasta 4 MiB.",
        )),
    }
}
pub(super) fn crear(path: &Path) -> Result<(), Error> {
    if !path.is_absolute() || crate::registro::hay_marca_git(path) {
        return Err(entrada(
            "Usa una carpeta de configuración fuera de cualquier proyecto.",
        ));
    }
    if !path.exists() {
        let mut dir = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            dir.mode(0o700);
        }
        dir.recursive(true).create(path)?;
    }
    if !escritorio::directorio(path) || crate::registro::hay_marca_git(&path.canonicalize()?) {
        return Err(entrada(
            "La configuración debe estar en una carpeta privada sin redirecciones.",
        ));
    }
    Ok(())
}

pub(super) fn escribir(
    path: &Path,
    anterior: Option<&[u8]>,
    contenido: &[u8],
) -> Result<(), Error> {
    let carpeta = path.parent().ok_or_else(conflicto)?;
    crear(carpeta)?;
    let mut tmp = NamedTempFile::new_in(carpeta)?;
    tmp.write_all(contenido)?;
    tmp.as_file().sync_all()?;
    if archivo(path)?.as_deref() != anterior {
        return Err(entrada(
            "La configuración cambió mientras la revisabas. Vuelve a abrir la conexión.",
        ));
    }
    if anterior.is_none() {
        tmp.persist_noclobber(path).map_err(|e| e.error)?;
    } else {
        tmp.persist(path).map_err(|e| e.error)?;
    }
    Ok(())
}

// El proceso puede terminar sin ejecutar Drop. Windows retira este archivo
// al cerrar el último identificador, también si se interrumpe el servidor.
// Se publica completo y sin sustituir un anuncio ajeno.
#[cfg(windows)]
pub(super) fn anunciar(path: &Path, puerto: u16) -> Result<fs::File, Error> {
    use std::os::windows::fs::OpenOptionsExt;
    const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x0400_0000;
    let carpeta = path.parent().ok_or_else(conflicto)?;
    crear(carpeta)?;
    let mut tmp = tempfile::Builder::new().make_in(carpeta, |ruta| {
        fs::File::options()
            .create_new(true)
            .write(true)
            .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
            .open(ruta)
    })?;
    write!(tmp, "{puerto}")?;
    Ok(tmp.persist_noclobber(path).map_err(|e| e.error)?)
}

#[derive(Clone)]
pub(super) struct Copia {
    pub id: String,
    pub raiz: PathBuf,
    pub dir: PathBuf,
}
impl Copia {
    pub fn desde(repo: &Path) -> Result<Self, Error> {
        Self::con_raiz(registro::raiz(repo)?)
    }

    // El editor puede arrancar sin Git en su PATH. Para localizar el perfil
    // basta la copia física más cercana. Un marcador de otra copia (también
    // un worktree) corta la búsqueda aunque no esté autorizada. La aplicación
    // conserva la comprobación con Git de raíz y rama antes de entregar datos.
    pub fn del_cliente(carpeta: &Path) -> Result<Self, Error> {
        if ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR"]
            .iter()
            .any(|k| std::env::var_os(k).is_some())
        {
            return Self::desde(carpeta);
        }
        let ruta = carpeta.canonicalize()?;
        if !ruta.is_dir() {
            return Err(conflicto());
        }
        for dir in ruta.ancestors() {
            match fs::symlink_metadata(dir.join(".git")) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Ok(m) if (m.is_file() || m.is_dir()) && escritorio::sin_redireccion(&m) => {
                    return Self::con_raiz(dir.to_path_buf());
                }
                _ => return Err(conflicto()),
            }
        }
        Err(conflicto())
    }

    fn con_raiz(raiz: PathBuf) -> Result<Self, Error> {
        let mut identidad = raiz.as_os_str().as_encoded_bytes().to_vec();
        // Reponer el clon en la misma ruta tampoco renueva la autorización.
        #[cfg(windows)]
        {
            let marcador = fs::symlink_metadata(raiz.join(".git"))?;
            if !(marcador.is_dir() || marcador.is_file()) || !escritorio::sin_redireccion(&marcador)
            {
                return Err(conflicto());
            }
            identidad.extend(windows::identidad(&raiz)?);
        }
        #[cfg(not(windows))]
        {
            let meta = fs::metadata(&raiz)?;
            match meta.created() {
                Ok(nacida) => identidad.extend(
                    nacida
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                        .to_be_bytes(),
                ),
                #[cfg(unix)]
                Err(_) => {
                    use std::os::unix::fs::MetadataExt;
                    identidad.extend(meta.dev().to_be_bytes());
                    identidad.extend(meta.ino().to_be_bytes());
                }
                #[cfg(not(unix))]
                Err(e) => return Err(e.into()),
            }
        }
        let id = sha(&identidad);
        let base = escritorio::base()?.join("filum").join("copias-v1");
        if base.starts_with(&raiz) {
            return Err(entrada(
                "La configuración de Filum está dentro del proyecto.",
            ));
        }
        let dir = base.join(&id);
        Ok(Self { id, raiz, dir })
    }
    pub fn leer(&self) -> Result<Option<Preferencias>, Error> {
        if self.dir.exists() && !escritorio::directorio(&self.dir) {
            return Err(conflicto());
        }
        archivo(&self.dir.join("local.json"))?
            .map(|s| {
                serde_json::from_slice(&s)
                    .map_err(|_| entrada("Revisa la conexión local de este proyecto."))
            })
            .transpose()
    }
    pub fn guardar(&self, p: &Preferencias) -> Result<(), Error> {
        let path = self.dir.join("local.json");
        let anterior = archivo(&path)?;
        if p.clientes.is_empty() {
            if anterior.is_some() {
                fs::remove_file(path)?;
            }
        } else {
            escribir(
                &path,
                anterior.as_deref(),
                &serde_json::to_vec(p).map_err(|_| conflicto())?,
            )?;
        }
        Ok(())
    }
    pub fn bloquear(&self) -> Result<fs::File, Error> {
        let raiz = self.dir.parent().ok_or_else(conflicto)?;
        crear(raiz)?;
        let lock = raiz.join(".cambios");
        registro::comprobar_tipo(&lock, false)?;
        let f = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(lock)?;
        f.lock()?;
        Ok(f)
    }
    pub fn otras(&self, cliente: &str, permanente: bool) -> Result<bool, Error> {
        for f in fs::read_dir(self.dir.parent().ok_or_else(conflicto)?)? {
            let f = f?;
            if f.file_type()?.is_dir()
                && f.path() != self.dir
                && f.file_name().len() == 64
                && let Some(datos) = archivo(&f.path().join("local.json"))?
            {
                let p: Preferencias = serde_json::from_slice(&datos).map_err(|_| conflicto())?;
                if p.clientes
                    .get(cliente)
                    .is_some_and(|x| !permanente || x.modo == Modo::Permanente)
                {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
}

#[test]
fn un_perfil_no_se_crea_bajo_un_proyecto_incompleto() {
    let base = tempfile::tempdir().unwrap();
    let perfil = base.path().join("config").join("agente");
    let marca = base.path().join(".git");
    fs::create_dir(&marca).unwrap();
    fs::write(marca.join("HEAD"), b"").unwrap();
    assert!(crear(&perfil).is_err());
    assert!(!perfil.exists());
}
