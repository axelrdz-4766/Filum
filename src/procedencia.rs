use crate::{
    fuente::texto_acreditado,
    inventario,
    registro::{self, Error},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Component, Path};

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Base {
    pub rama: String,
    pub commit: Option<String>,
}

#[derive(Clone, Deserialize, schemars::JsonSchema)]
pub struct Consulta {
    pub ruta: String,
    pub linea: usize,
    pub huella: String,
    pub commit: Option<String>,
}
#[derive(Serialize)]
pub struct Extracto {
    pub primera: usize,
    pub lineas: Vec<String>,
}
#[derive(Serialize)]
pub struct Comparacion {
    pub estado: &'static str,
    pub actual: Option<Extracto>,
    pub historica: Option<Extracto>,
    pub copia: Base,
    pub huella_actual: Option<String>,
}
pub fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
pub fn base(repo: &Path) -> Result<Base, Error> {
    let rama = registro::rama(repo)?;
    let out = crate::plataforma::programa("git")
        .current_dir(repo)
        .args(["rev-parse", "--verify", "HEAD"])
        .output()?;
    let commit = out
        .status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned());
    Ok(Base { rama, commit })
}
fn extracto(texto: &str, linea: usize) -> Extracto {
    let fin = texto.lines().count();
    let centro = linea.min(fin);
    let primera = centro.saturating_sub(4).max(1);
    Extracto {
        primera,
        lineas: texto
            .lines()
            .skip(primera - 1)
            .take(centro.saturating_sub(primera) + 6)
            .map(str::to_owned)
            .collect(),
    }
}
pub fn comparar(repo: &Path, c: &Consulta) -> Result<Comparacion, Error> {
    let root = registro::raiz(repo)?;
    if c.linea == 0
        || !Path::new(&c.ruta)
            .components()
            .all(|p| matches!(p, Component::Normal(_)))
        || !inventario::rutas_permitidas(std::slice::from_ref(&c.ruta))?.contains(&c.ruta)
    {
        return Err(Error::Entrada(
            "La cita no identifica una fuente pública del proyecto.".into(),
        ));
    }
    let inv = inventario::reconocer(&root)?;
    let huella = inv["archivos"]
        .as_array()
        .and_then(|a| a.iter().find(|a| a["ruta"] == c.ruta))
        .and_then(|a| a["huella"].as_str());
    let actual = huella
        .map(|h| texto_acreditado(&root, &c.ruta, h))
        .transpose()?
        .map(|s| extracto(&s, c.linea));
    let coincide = huella == Some(c.huella.as_str());
    let mut historica = None;
    if !coincide
        && let Some(oid) = &c.commit
        && matches!(oid.len(), 40 | 64)
        && oid.bytes().all(|b| b.is_ascii_hexdigit())
    {
        let objeto = format!("{oid}:{}", c.ruta);
        let git = |op: &str| {
            crate::plataforma::programa("git")
                .current_dir(&root)
                .args(["--no-lazy-fetch", "cat-file", op, &objeto])
                .output()
        };
        let size = git("-s")?;
        if size.status.success()
            && String::from_utf8_lossy(&size.stdout)
                .trim()
                .parse::<usize>()
                .is_ok_and(|n| n <= 2 * 1024 * 1024)
        {
            let blob = git("blob")?;
            if blob.status.success()
                && sha(&blob.stdout) == c.huella
                && let Ok(s) = String::from_utf8(blob.stdout)
            {
                historica = Some(extracto(&s, c.linea));
            }
        }
    }
    Ok(Comparacion {
        estado: if coincide {
            "coincide"
        } else if historica.is_some() {
            "historica"
        } else {
            "original_no_disponible"
        },
        actual,
        historica,
        copia: base(&root)?,
        huella_actual: huella.map(str::to_owned),
    })
}
