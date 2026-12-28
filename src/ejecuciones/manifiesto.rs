//! Un espacio de nombres para la carpeta, el índice y los objetos locales de Git.
//! La huella se calcula sobre el contenido crudo, sin filtros ni normalización de texto.
use super::{Error, entrada, fs, verificacion::digest_archivo};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    io::{self, BufRead, BufReader, Read, Write},
    path::{Component, Path},
    process::{Command, Stdio},
};

#[derive(Serialize, Deserialize, PartialEq, Eq, Clone)]
pub(super) struct Archivo {
    pub(super) modo: String,
    pub(super) sha256: String,
}
pub(super) type Archivos = BTreeMap<String, Archivo>;

pub(super) fn huella(archivos: &Archivos) -> String {
    let mut h = Sha256::new();
    h.update(b"filum-entrega-1\0");
    for (ruta, archivo) in archivos {
        for parte in [ruta, &archivo.modo, &archivo.sha256] {
            h.update(parte.as_bytes());
            h.update([0]);
        }
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}
fn incluir(ruta: &str) -> bool {
    !ruta.ends_with(".filum") && !ruta.starts_with(".filum/ejecuciones/")
}
fn nombre(bytes: &[u8]) -> Result<&str, Error> {
    let s = std::str::from_utf8(bytes).map_err(|_| entrada("El árbol tiene rutas ilegibles."))?;
    if s.is_empty()
        || Path::new(s)
            .components()
            .any(|p| !matches!(p, Component::Normal(_)))
    {
        return Err(entrada("Ruta no válida en el árbol."));
    }
    Ok(s)
}
fn git(repo: &Path) -> Command {
    let mut orden = crate::plataforma::programa("git");
    orden.current_dir(repo).args([
        "--no-lazy-fetch",
        "--no-replace-objects",
        "--no-optional-locks",
    ]);
    orden
}
fn listar(repo: &Path, args: &[&str]) -> Result<Vec<u8>, Error> {
    let r = git(repo).args(args).output()?;
    if !r.status.success() {
        return Err(entrada("Git no pudo leer este destino local."));
    }
    Ok(r.stdout)
}

pub(super) fn carpeta(repo: &Path) -> Result<Archivos, Error> {
    let lista = listar(
        repo,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )?;
    let mut archivos = Archivos::new();
    for linea in lista.split(|b| *b == 0).filter(|s| !s.is_empty()) {
        let ruta = nombre(linea)?;
        if !incluir(ruta) || archivos.contains_key(ruta) {
            continue;
        }
        let path = repo.join(ruta);
        // Si una carpeta fue reemplazada por un enlace, nunca seguirlo hacia otra copia.
        let mut dir = repo.to_owned();
        if let Some(parent) = Path::new(ruta).parent() {
            for parte in parent {
                dir.push(parte);
                registro_directorio(&dir)?;
            }
        }
        let m = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.into()),
        };
        let (modo, sha256) = if m.is_file() {
            #[cfg(unix)]
            let ejecutable = {
                use std::os::unix::fs::PermissionsExt;
                m.permissions().mode() & 0o100 != 0
            };
            #[cfg(not(unix))]
            let ejecutable = false;
            (
                if ejecutable { "100755" } else { "100644" },
                digest_archivo(&path)?,
            )
        } else if m.is_symlink() {
            (
                "120000",
                crate::procedencia::sha(fs::read_link(&path)?.as_os_str().as_encoded_bytes()),
            )
        } else {
            return Err(entrada(
                "Submódulo o archivo especial. Revisa este destino por separado.",
            ));
        };
        archivos.insert(
            ruta.to_owned(),
            Archivo {
                modo: modo.into(),
                sha256,
            },
        );
    }
    Ok(archivos)
}
fn registro_directorio(p: &Path) -> Result<(), Error> {
    crate::registro::comprobar_tipo(p, true)
        .map_err(|_| entrada("Cambió el tipo de una carpeta del proyecto."))
}

pub(super) fn indice(repo: &Path) -> Result<Vec<u8>, Error> {
    // ls-files presenta un "add -N" como un blob vacío aunque no entrará en el commit.
    let cambios = |modo: &str| {
        listar(
            repo,
            &[
                "diff",
                "--cached",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--raw",
                "-z",
                modo,
            ],
        )
    };
    if cambios("--ita-invisible-in-index")? != cambios("--ita-visible-in-index")? {
        return Err(entrada("Quedan archivos con intención de añadir."));
    }
    listar(repo, &["ls-files", "--stage", "-z"])
}
pub(super) fn commit(repo: &Path, oid: &str) -> Result<Vec<u8>, Error> {
    if !oid_valido(oid)
        || listar(repo, &["rev-parse", "--verify", oid])?.strip_suffix(b"\n")
            != Some(oid.as_bytes())
    {
        return Err(entrada("Se necesita el nombre completo del commit local."));
    }
    if listar(repo, &["cat-file", "-t", oid])? != b"commit\n" {
        return Err(entrada("Falta el commit local."));
    }
    listar(repo, &["ls-tree", "-rz", "--full-tree", oid])
}
pub(super) fn oid_valido(oid: &str) -> bool {
    matches!(oid.len(), 40 | 64) && oid.bytes().all(|b| b.is_ascii_hexdigit())
}

// Un solo proceso por destino, sin materializar los archivos ni cargar los blobs en memoria.
pub(super) fn objetos(
    repo: &Path,
    lista: &[u8],
    cache: &mut HashMap<String, String>,
) -> Result<Archivos, Error> {
    let mut proceso = git(repo)
        .args(["cat-file", "--batch"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let resultado = (|| {
        let mut enviar = proceso.stdin.take().ok_or_else(error_objeto)?;
        let mut leer = BufReader::new(proceso.stdout.take().ok_or_else(error_objeto)?);
        let mut arbol = Archivos::new();
        for linea in lista.split(|b| *b == 0).filter(|l| !l.is_empty()) {
            let tab = linea
                .iter()
                .position(|b| *b == b'\t')
                .ok_or_else(error_objeto)?;
            let ruta = nombre(&linea[tab + 1..])?;
            if !incluir(ruta) {
                continue;
            }
            let mut datos = std::str::from_utf8(&linea[..tab])
                .map_err(|_| error_objeto())?
                .split_ascii_whitespace();
            let (modo, oid) = match (datos.next(), datos.next(), datos.next(), datos.next()) {
                (Some(modo), Some("blob"), Some(oid), None)
                | (Some(modo), Some(oid), Some("0"), None)
                    if matches!(modo, "100644" | "100755" | "120000") && oid_valido(oid) =>
                {
                    (modo, oid)
                }
                _ => {
                    return Err(entrada(
                        "Hay conflictos, un submódulo o una entrada de Git sin resolver.",
                    ));
                }
            };
            let sha256 = if let Some(v) = cache.get(oid) {
                v.clone()
            } else {
                writeln!(enviar, "{oid}")?;
                let mut linea = String::new();
                leer.read_line(&mut linea)?;
                let n = linea
                    .trim_end()
                    .strip_prefix(&format!("{oid} blob "))
                    .and_then(|s| s.parse::<u64>().ok())
                    .ok_or_else(error_objeto)?;
                let mut blob = leer.by_ref().take(n);
                let v = super::verificacion::digest_lector(&mut blob)?;
                if blob.limit() != 0 {
                    return Err(error_objeto());
                }
                let mut fin = [0u8];
                leer.read_exact(&mut fin)?;
                if fin != *b"\n" {
                    return Err(error_objeto());
                }
                cache.insert(oid.into(), v.clone());
                v
            };
            if arbol
                .insert(
                    ruta.into(),
                    Archivo {
                        modo: modo.into(),
                        sha256,
                    },
                )
                .is_some()
            {
                return Err(error_objeto());
            }
        }
        Ok(arbol)
    })();
    if !proceso.wait()?.success() {
        return Err(error_objeto());
    }
    resultado
}

fn error_objeto() -> Error {
    entrada("Falta un objeto de Git o no pudo leerse completo.")
}

/// Sólo acepta identificadores ya leídos por objetos(). Nunca interpreta una ruta como revisión.
pub(super) fn texto_git(repo: &Path, cache: &HashMap<String, String>, sha: &str) -> Option<String> {
    let (oid, _) = cache.iter().find(|(_, h)| *h == sha)?;
    let tamano = listar(repo, &["cat-file", "-s", oid]).ok()?;
    let n = std::str::from_utf8(&tamano)
        .ok()?
        .trim()
        .parse::<usize>()
        .ok()?;
    if n > 2 * 1024 * 1024 {
        return None;
    }
    let texto = listar(repo, &["cat-file", "blob", oid]).ok()?;
    if texto.len() != n || texto.contains(&0) || crate::procedencia::sha(&texto) != sha {
        return None;
    }
    String::from_utf8(texto).ok()
}
