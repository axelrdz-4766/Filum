use crate::{
    inventario,
    registro::{self, Error},
};
use axum::{
    Json,
    extract::{Query, State},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs::File, io::Read, path::PathBuf};

mod ruta;

#[derive(Deserialize)]
pub struct Cita {
    ruta: String,
    linea: usize,
    huella: String,
}
#[derive(Serialize)]
pub struct Fragmento {
    primera: usize,
    lineas: Vec<String>,
    vigente: bool,
}

pub async fn abrir(
    State(repo): State<PathBuf>,
    Query(c): Query<Cita>,
) -> Result<Json<Fragmento>, Error> {
    tokio::task::spawn_blocking(move || fragmento(repo, c))
        .await
        .map_err(|e| Error::Archivo(e.to_string()))?
        .map(Json)
}

fn fragmento(repo: PathBuf, c: Cita) -> Result<Fragmento, Error> {
    registro::exigir_repositorio(&repo, None)?;
    let root = registro::raiz(&repo)?;
    let inv = inventario::reconocer(&root)?;
    let archivo = inv["archivos"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|f| f["ruta"] == c.ruta)
        .ok_or_else(|| {
            Error::Entrada("Esta fuente ya no está en el inventario de la copia abierta.".into())
        })?;
    let actual = archivo["huella"].as_str().unwrap_or_default();
    let texto = texto_acreditado(&root, &c.ruta, actual)?;
    if c.linea == 0 || texto.lines().nth(c.linea - 1).is_none() {
        return Err(Error::Entrada(
            "La línea citada ya no existe en esta copia.".into(),
        ));
    }
    let primera = c.linea.saturating_sub(4).max(1);
    let lineas = texto
        .lines()
        .skip(primera - 1)
        .take(c.linea - primera + 5)
        .map(str::to_owned)
        .collect();
    Ok(Fragmento {
        primera,
        lineas,
        vigente: actual == c.huella,
    })
}

/// Lector compartido por las citas y por la recepción de referencias del agente.
pub fn texto_acreditado(
    root: &std::path::Path,
    relativa: &str,
    esperada: &str,
) -> Result<String, Error> {
    let ruta = root.join(relativa);
    if !ruta::coincide(&ruta, &ruta.canonicalize()?) || !ruta.is_file() {
        return Err(Error::Entrada(
            "La ruta ya no identifica el archivo inventariado.".into(),
        ));
    }
    let mut bytes = Vec::new();
    File::open(ruta)?
        .take(2 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    let huella = Sha256::digest(&bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    if bytes.len() > 2 * 1024 * 1024 || bytes.contains(&0) || esperada != huella {
        return Err(Error::Entrada(
            "La fuente cambió durante la lectura o no admite vista de texto.".into(),
        ));
    }
    String::from_utf8(bytes).map_err(|_| Error::Entrada("La fuente no es texto UTF-8.".into()))
}
