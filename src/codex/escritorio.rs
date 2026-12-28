// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Un proyecto local independiente para el chat. No instala nada en el repositorio
//! del usuario ni escribe en la configuración o el registro de confianza de Codex.
use super::*;
use crate::{PuertoMcp, ejecuciones::entrada, procedencia::sha};
use std::{fs, io::Write, path::Path};

const GUIA: &str = include_str!("plantillas/AGENTS.md");
const CONTROLES: &str = include_str!("plantillas/hooks.json");
const CONFIG: &str = include_str!("plantillas/config.toml");
static CREACION: Mutex<()> = Mutex::new(());

pub(super) fn base() -> Result<PathBuf, Error> {
    let absoluta = |p: &PathBuf| p.is_absolute();
    std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(absoluta)
        .or_else(|| {
            if cfg!(windows) {
                std::env::var_os("LOCALAPPDATA")
                    .map(PathBuf::from)
                    .filter(absoluta)
            } else {
                None
            }
        })
        .or_else(|| {
            std::env::home_dir()
                .map(|p| p.join(".config"))
                .filter(absoluta)
        })
        .ok_or_else(|| entrada("No se encontró tu carpeta de configuración."))
}

pub(super) fn directorio(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_dir() && sin_redireccion(&m))
}

pub(super) use crate::plataforma::sin_redireccion;

fn exacto(dir: &Path, archivos: &[(&str, &str)]) -> bool {
    let codex = dir.join(".codex");
    directorio(dir)
        && directorio(&codex)
        && [dir, codex.as_path()]
            .iter()
            .all(|d| fs::read_dir(d).is_ok_and(|mut it| it.by_ref().take(3).count() == 2))
        && archivos.iter().all(|(ruta, original)| {
            let p = dir.join(ruta);
            fs::symlink_metadata(&p).is_ok_and(|m| {
                m.is_file() && sin_redireccion(&m) && m.len() == original.len() as u64
            }) && fs::read(p).is_ok_and(|bytes| bytes == original.as_bytes())
        })
}

fn crear(base: &Path, proyecto: Option<&Path>, puerto: u16) -> Result<PathBuf, Error> {
    let _turno = CREACION.lock().map_err(|_| conflicto())?;
    if puerto == 0 || !base.is_absolute() {
        return Err(entrada("No hay una dirección de chat disponible."));
    }
    // La ubicación y el puerto vienen del proceso de Filum. El documento y la
    // petición HTTP no eligen ni una ruta de escritura ni un servidor.
    let root = base.join("filum");
    if crate::registro::hay_marca_git(base) || proyecto.is_some_and(|p| root.starts_with(p)) {
        return Err(entrada(
            "La carpeta de configuración está dentro de un proyecto. Elige una ubicación de configuración separada para Filum.",
        ));
    }
    fs::create_dir_all(&root)?;
    if !directorio(&root)
        || crate::registro::hay_marca_git(&root.canonicalize()?)
        || proyecto.is_some_and(|p| root.canonicalize().is_ok_and(|r| r.starts_with(p)))
    {
        return Err(entrada(
            "Revisa la carpeta de configuración de Filum antes de preparar el chat.",
        ));
    }
    let config = CONFIG.replace("127.0.0.1:4371", &format!("127.0.0.1:{puerto}"));
    let archivos = [
        ("AGENTS.md", GUIA),
        (".codex/config.toml", &config),
        (".codex/hooks.json", CONTROLES),
    ];
    let huella = sha(format!("{GUIA}\0{config}\0{CONTROLES}").as_bytes());
    let nombre = format!("Chat-Filum-{}", &huella[..10]);
    for n in 1..=32 {
        let dir = if n == 1 {
            root.join(&nombre)
        } else {
            root.join(format!("{nombre}-{n}"))
        };
        match fs::create_dir(&dir) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                if exacto(&dir, &archivos) {
                    return Ok(dir);
                }
                continue;
            }
            Err(e) => return Err(e.into()),
            Ok(()) => {}
        }
        fs::create_dir(dir.join(".codex"))?;
        for (ruta, contenido) in archivos {
            fs::File::create_new(dir.join(ruta))?.write_all(contenido.as_bytes())?;
        }
        if exacto(&dir, &archivos) {
            return Ok(dir);
        }
        return Err(entrada(
            "La carpeta cambió mientras se preparaba. Vuelve a intentarlo.",
        ));
    }
    Err(entrada(
        "Las carpetas de chat tienen cambios locales. Revisa la configuración de Filum.",
    ))
}

pub(super) async fn preparar(
    State(t): State<Taller>,
    axum::Extension(PuertoMcp(puerto)): axum::Extension<PuertoMcp>,
    headers: axum::http::HeaderMap,
) -> Result<impl axum::response::IntoResponse, Error> {
    let proyecto = {
        let mut e = t.estado()?;
        let a = estado_compartido(&t, &mut e)?;
        if headers.get("X-Filum-Sesion").map(|h| h.as_bytes()) != Some(a.vista.sesion.as_bytes()) {
            return Err(conflicto());
        }
        if t.rama_destino(&a.vista).is_some() {
            Some(t.destino(&a.vista)?)
        } else {
            None
        }
    };
    let dir = tokio::task::spawn_blocking(move || crear(&base()?, proyecto.as_deref(), puerto))
        .await
        .map_err(|_| entrada("No se pudo crear el espacio de chat."))??;
    Ok((
        [("cache-control", "no-store")],
        Json(json!({"carpeta":dir})),
    ))
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn cada_puerto_tiene_su_carpeta_y_los_cambios_personales_sobreviven() -> Result<(), Error> {
        let tmp = tempfile::tempdir()?;
        let base = tmp.path().join("config");
        let repo = tmp.path().join("repo");
        fs::create_dir(&repo)?;
        let primera = crear(&base, Some(&repo), 50000)?;
        let otra = crear(&base, Some(&repo), 50001)?;
        assert_ne!(primera, otra);
        assert!(
            fs::read_to_string(primera.join(".codex/config.toml"))?
                .contains("127.0.0.1:50000/mcp?canal=codex")
        );
        assert_eq!(crear(&base, Some(&repo), 50001)?, otra);
        fs::write(otra.join("AGENTS.md"), "personal")?;
        assert_ne!(crear(&base, Some(&repo), 50001)?, otra);
        assert_eq!(fs::read_to_string(otra.join("AGENTS.md"))?, "personal");
        assert!(crear(&repo, Some(&repo), 50002).is_err());
        Ok(())
    }
}
