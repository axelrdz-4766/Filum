//! Sólo archivos de salida nombrados en el acuerdo. Nunca se descubren leyendo el entorno.
use super::{manifiesto::Archivos, *};
use crate::documentos::Recibo;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

pub(crate) type Declaraciones = BTreeMap<String, Vec<String>>;
pub(crate) type Huellas = BTreeMap<String, Option<String>>;

fn ruta_permitida(ruta: &str) -> bool {
    if ruta.len() > 400 || ruta.contains(['\\', ':']) || ruta.chars().any(char::is_control) {
        return false;
    }
    let Some((raiz, _)) = ruta.split_once('/') else {
        return false;
    };
    if !matches!(
        raiz,
        "dist" | "out" | "build" | "generated" | "generados" | "target"
    ) {
        return false;
    }
    if ruta.split('/').any(|parte| {
        let s = parte.to_lowercase();
        parte.trim() != parte
            || s.is_empty()
            || s.starts_with('.')
            || [
                "secret",
                "secreto",
                "password",
                "clave",
                "token",
                "credencial",
                "credential",
                "id_rsa",
                "private",
                "privad",
                "passwd",
                "local.md",
                "node_modules",
                "apikey",
                "api_key",
                "auth",
                "cookie",
                "sesion",
                "session",
                "certificado",
                "llave",
            ]
            .iter()
            .any(|p| s.contains(p))
    }) {
        return false;
    }
    matches!(
        ruta.rsplit_once('.').map(|(_, e)| e),
        Some(
            "txt"
                | "html"
                | "js"
                | "mjs"
                | "cjs"
                | "css"
                | "json"
                | "svg"
                | "xml"
                | "csv"
                | "wasm"
                | "md"
                | "ts"
                | "map"
        )
    )
}

pub(crate) fn validar(lista: &Declaraciones, criterios: &[String]) -> Result<(), Error> {
    let mut n = 0;
    for (k, rutas) in lista {
        let criterio = criterios
            .iter()
            .enumerate()
            .any(|(i, c)| k == &format!("K{}", i + 1) && !c.trim().is_empty());
        n += rutas.len();
        if !criterio
            || rutas.is_empty()
            || rutas.len() > 8
            || n > 32
            || rutas.iter().collect::<HashSet<_>>().len() != rutas.len()
            || rutas.iter().any(|p| !ruta_permitida(p))
        {
            return Err(entrada(
                "Asocia cada entrada a un criterio. Usa hasta ocho archivos generados distintos por criterio en dist/, out/, build/, generated/, generados/ o target/, sin secretos ni rutas externas (32 por acuerdo).",
            ));
        }
    }
    Ok(())
}

#[derive(PartialEq, Eq)]
enum Lectura {
    Disponible(String),
    Ausente,
    Inaccesible,
}

fn leer_archivo(repo: &Path, ruta: &str) -> Lectura {
    if !ruta_permitida(ruta) {
        return Lectura::Inaccesible;
    }
    let Ok(path) = parches::camino(repo, ruta) else {
        return Lectura::Inaccesible;
    };
    let meta = match fs::symlink_metadata(&path) {
        Ok(m) if m.is_file() && m.len() <= 16 * 1024 * 1024 => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Lectura::Ausente,
        _ => return Lectura::Inaccesible,
    };
    let Ok(archivo) = fs::File::open(&path) else {
        return Lectura::Inaccesible;
    };
    let Ok(abierto) = archivo.metadata() else {
        return Lectura::Inaccesible;
    };
    if !abierto.is_file() || meta.len() != abierto.len() {
        return Lectura::Inaccesible;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if abierto.nlink() != 1 || abierto.dev() != meta.dev() || abierto.ino() != meta.ino() {
            return Lectura::Inaccesible;
        }
    }
    match verificacion::digest_lector(archivo) {
        Ok(h) => Lectura::Disponible(h),
        Err(_) => Lectura::Inaccesible,
    }
}

pub(super) fn capturar(repo: &Path, nombres: &[String]) -> Huellas {
    nombres
        .iter()
        .map(|ruta| {
            let h = match leer_archivo(repo, ruta) {
                Lectura::Disponible(h) => Some(h),
                _ => None,
            };
            (ruta.clone(), h)
        })
        .collect()
}

fn contraste(r: &Recibo, leer: impl Fn(&str) -> Lectura) -> Value {
    let mut salida = json!({});
    for k in r.criterios.iter().filter(|k| !k.entradas.is_empty()) {
        let lista = k
            .entradas
            .iter()
            .map(|(ruta, esperada)| {
                let estado = match (esperada, leer(ruta)) {
                    (None, _) => "sin_referencia",
                    (_, Lectura::Ausente) => "ausente",
                    (_, Lectura::Inaccesible) => "inaccesible",
                    (Some(a), Lectura::Disponible(b)) if a == &b => "coincide",
                    _ => "difiere",
                };
                json!({"ruta":ruta,"estado":estado})
            })
            .collect::<Vec<_>>();
        salida[&k.id] = Value::Array(lista);
    }
    salida
}
pub(super) fn carpeta(repo: &Path, r: &Recibo) -> Value {
    contraste(r, |p| leer_archivo(repo, p))
}
pub(super) fn git(archivos: &Archivos, r: &Recibo) -> Value {
    contraste(r, |p| match archivos.get(p) {
        None => Lectura::Ausente,
        Some(a) if a.modo == "120000" => Lectura::Inaccesible,
        Some(a) => Lectura::Disponible(a.sha256.clone()),
    })
}
