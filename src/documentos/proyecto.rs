// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El índice portátil sólo propone archivos. La copia física y sus enlaces
//! se comprueban al listar, al abrir y de nuevo antes de guardar.
use super::*;
use std::collections::BTreeSet;
use std::io::{Seek, Write};

const INDICE: &str = ".filum/proyecto.json";
const LIMITE: usize = 256 * 1024;
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Indice {
    formato: u8,
    pizarras: Vec<String>,
}

pub(crate) fn inicio(dir: PathBuf, archivo: Option<String>) -> (PathBuf, Option<String>) {
    let Ok(raiz) = registro::raiz(&dir) else {
        return (dir, archivo);
    };
    let Some(nombre) = archivo else {
        return (raiz, None);
    };
    // Un archivo suelto elegido expresamente sigue siendo legible aunque
    // no figure en el catálogo del proyecto al que pertenece su carpeta.
    if let Ok(rel) = dir.join(&nombre).strip_prefix(&raiz)
        && let Some(ruta) = rel
            .to_str()
            .map(|s| s.replace(std::path::MAIN_SEPARATOR, "/"))
        && super::ruta(&raiz, &ruta).is_ok()
    {
        return (raiz, Some(ruta));
    }
    (dir, Some(nombre))
}

fn fallo() -> Error {
    entrada(
        "Revisa .filum/proyecto.json. Usa la versión 1 y rutas relativas de pizarras del proyecto.",
    )
}
fn directa(ruta: &Path, carpeta: bool) -> Result<(), Error> {
    let m = fs::symlink_metadata(ruta).map_err(|_| fallo())?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return Err(fallo());
        }
    }
    let valido = if carpeta { m.is_dir() } else { m.is_file() };
    if valido { Ok(()) } else { Err(fallo()) }
}

fn indice(repo: &Path) -> Result<(Indice, Option<Vec<u8>>), Error> {
    let carpeta = repo.join(".filum");
    let archivo = repo.join(INDICE);
    let vacio = || {
        Ok((
            Indice {
                formato: 1,
                pizarras: vec![],
            },
            None,
        ))
    };
    if fs::symlink_metadata(&carpeta).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) {
        return vacio();
    }
    directa(&carpeta, true)?;
    if fs::symlink_metadata(&archivo).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) {
        return vacio();
    }
    directa(&archivo, false)?;
    if fs::metadata(&archivo)?.len() > LIMITE as u64 {
        return Err(fallo());
    }
    let bytes = fs::read(archivo)?;
    let i: Indice = serde_json::from_slice(&bytes).map_err(|_| fallo())?;
    if i.formato != 1 || i.pizarras.len() > 2048 {
        return Err(fallo());
    }
    Ok((i, Some(bytes)))
}

fn verificar(repo: &Path, nombre: &str) -> Result<PathBuf, Error> {
    if nombre.len() > 1024
        || !nombre.ends_with(".filum")
        || !nombre.contains('/')
        || nombre.contains(['\\', ':'])
        || nombre.chars().any(char::is_control)
    {
        return Err(fallo());
    }
    let mut ruta = repo.to_owned();
    let mut partes = nombre.split('/').peekable();
    while let Some(p) = partes.next() {
        if p.is_empty()
            || p.starts_with('.')
            || p.ends_with(['.', ' '])
            || matches!(
                p.to_ascii_lowercase().as_str(),
                "node_modules"
                    | "target"
                    | "vendor"
                    | "dist"
                    | "build"
                    | "__pycache__"
                    | "venv"
                    | "bower_components"
            )
        {
            return Err(fallo());
        }
        ruta.push(p);
        let carpeta = partes.peek().is_some();
        directa(&ruta, carpeta)?;
        if carpeta && fs::symlink_metadata(ruta.join(".git")).is_ok() {
            return Err(fallo());
        }
    }
    if !ruta.canonicalize()?.starts_with(repo) {
        return Err(fallo());
    }
    Ok(ruta)
}

pub(super) fn registrada(repo: &Path, nombre: &str) -> Result<PathBuf, Error> {
    if !indice(repo)?.0.pizarras.iter().any(|n| n == nombre) {
        return Err(entrada("Elige una pizarra registrada en este proyecto."));
    }
    verificar(repo, nombre)
}

fn ignorados(repo: &Path, archivos: &[String]) -> Result<Vec<String>, Error> {
    let mut lista = tempfile::tempfile()?;
    for n in archivos
        .iter()
        .map(String::as_str)
        .chain(repo.join(INDICE).is_file().then_some(INDICE))
    {
        lista.write_all(n.as_bytes())?;
        lista.write_all(&[0])?;
    }
    lista.rewind()?;
    let salida = crate::plataforma::programa("git")
        .arg("-C")
        .arg(repo)
        .args(["check-ignore", "--stdin", "-z"])
        .stdin(lista)
        .output()?;
    if !matches!(salida.status.code(), Some(0 | 1)) {
        return Err(fallo());
    }
    Ok(String::from_utf8_lossy(&salida.stdout)
        .split_terminator('\0')
        .map(str::to_owned)
        .collect())
}
pub(super) fn incluir(repo: &Path, archivos: &mut Vec<String>) -> (Vec<String>, Vec<String>) {
    let mut avisos = vec![];
    match indice(repo) {
        Ok((i, _)) => {
            let mut rutas = BTreeSet::new();
            for n in i.pizarras {
                if verificar(repo, &n).is_ok() {
                    rutas.insert(n);
                } else if avisos.is_empty() {
                    avisos.push("Hay pizarras que faltan o salen del proyecto. Revisa .filum/proyecto.json.".into())
                }
            }
            archivos.extend(rutas);
        }
        Err(e) => avisos.push(e.mensaje()),
    }
    archivos.sort();
    let ignorados = ignorados(repo, archivos).unwrap_or_else(|_| {
        avisos.push("No se pudo comprobar qué pizarras ignora Git.".into());
        vec![]
    });
    (ignorados, avisos)
}

pub(crate) async fn registrar(
    State(repo): State<PathBuf>,
    Json(a): Json<Archivo>,
) -> Result<Json<bool>, Error> {
    disco(move || {
        if registro::raiz(&repo)? != repo {
            return Err(entrada(
                "Abre la carpeta del proyecto para añadir una pizarra.",
            ));
        }
        let _lock = registro::bloquear_documento(&repo, &a.rama)?;
        let (mut i, original) = indice(&repo)?;
        let ruta = verificar(&repo, &a.nombre).map_err(|_| {
            entrada("Elige un archivo .filum que ya exista dentro de una subcarpeta del proyecto.")
        })?;
        leer(&ruta)?;
        if i.pizarras.contains(&a.nombre) {
            return Ok(false);
        }
        i.pizarras.push(a.nombre);
        let mut bytes = serde_json::to_vec_pretty(&i).map_err(|_| fallo())?;
        bytes.push(b'\n');
        if bytes.len() > LIMITE || i.pizarras.len() > 2048 {
            return Err(fallo());
        }
        let dir = repo.join(".filum");
        fs::create_dir_all(&dir)?;
        directa(&dir, true)?;
        let mut temporal = NamedTempFile::new_in(&dir)?;
        temporal.write_all(&bytes)?;
        temporal.as_file().sync_all()?;
        registro::confirmar_documento(&repo, &a.rama)?;
        if indice(&repo)?.1 != original {
            return Err(Error::ConflictoDocumento);
        }
        let dest = repo.join(INDICE);
        if original.is_some() {
            temporal.persist(dest).map_err(|e| e.error)?;
        } else {
            temporal.persist_noclobber(dest).map_err(|e| e.error)?;
        }
        Ok(true)
    })
    .await
}
