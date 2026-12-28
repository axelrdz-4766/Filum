//! Un criterio conserva la referencia aprobada incluso al reintentar con el parche ya aplicado.
use super::verificacion::{Pruebas, digest_archivo};
use super::*;
use std::collections::{BTreeMap, BTreeSet};

pub type Referencias = BTreeMap<String, String>;

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
pub enum Procedimientos {
    Fijados {
        comandos: Pruebas,
        referencias: Referencias,
    },
    Anteriores(Pruebas),
}

impl Procedimientos {
    pub fn fijar(repo: &Path, comandos: &Pruebas) -> Result<Self, Error> {
        let referencias = comandos
            .iter()
            .map(|(k, cmd)| Ok((k.clone(), huella(repo, cmd)?)))
            .collect::<Result<_, Error>>()?;
        Ok(Self::Fijados {
            comandos: comandos.clone(),
            referencias,
        })
    }
    pub fn separar(self) -> (Pruebas, Referencias) {
        match self {
            Self::Fijados {
                comandos,
                referencias,
            } => (comandos, referencias),
            Self::Anteriores(pruebas) => (pruebas, Referencias::new()),
        }
    }
}

pub fn programa(cmd: &[String]) -> &str {
    cmd.first()
        .and_then(|s| Path::new(s).file_stem())
        .and_then(|s| s.to_str())
        .unwrap_or("")
}

fn es_prueba(ruta: &str) -> bool {
    let nombre = ruta.rsplit('/').next().unwrap_or("");
    ruta.split('/')
        .any(|s| matches!(s, "tests" | "test" | "__tests__" | "spec"))
        || nombre.starts_with("test_")
        || nombre.starts_with("test.")
        || nombre.contains(".test.")
        || nombre.contains(".spec.")
        || nombre.contains("_test.")
        || matches!(
            nombre,
            "package.json" | "Cargo.toml" | "pyproject.toml" | "conftest.py" | "pytest.ini"
        )
}

pub(super) fn protegidos(repo: &Path, cmd: &[String]) -> Result<BTreeSet<String>, Error> {
    let mut archivos = BTreeSet::new();
    // El comparador está en Rust y la expectativa en el acuerdo sellado.
    // El programa bajo prueba sí debe poder cambiar con el parche.
    if crate::escenarios::exacto(cmd) {
        return Ok(archivos);
    }
    let mut conjunto = matches!(
        programa(cmd),
        "npm" | "pnpm" | "yarn" | "bun" | "pytest" | "cargo" | "go"
    );
    for (n, arg) in cmd.iter().enumerate() {
        // En «node --check ruta» la última ruta es el objeto del diagnóstico.
        // Sigue pasando por camino() y la orden completa conserva su huella.
        let objeto = n == 2
            && cmd.len() == 3
            && matches!(programa(cmd), "node" | "nodejs")
            && matches!(cmd[1].as_str(), "--check" | "-c")
            && !arg.starts_with('-');
        // Un fragmento en línea ya está cubierto por el vector de argumentos.
        if n > 0 && matches!(cmd[n - 1].as_str(), "-e" | "-c" | "--eval") {
            continue;
        }
        let ruta = if arg.starts_with('-') {
            let Some((_, valor)) = arg.split_once('=') else {
                continue;
            };
            valor
        } else {
            arg.as_str()
        };
        let p = Path::new(ruta);
        let relativa = p.strip_prefix(repo).unwrap_or(p);
        if relativa.is_absolute() || ruta.len() > 4096 || ruta.contains('\n') || ruta.is_empty() {
            continue;
        }
        if relativa
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(entrada("Usa rutas del proyecto para las pruebas locales."));
        }
        let ruta = relativa.strip_prefix(".").unwrap_or(relativa);
        if ruta.as_os_str().is_empty()
            || ruta
                .as_os_str()
                .as_encoded_bytes()
                .iter()
                .any(|b| b"*?[".contains(b))
        {
            conjunto = true;
            continue;
        }
        let nombre = ruta.to_string_lossy();
        let path = parches::camino(repo, &nombre)?;
        if objeto {
            continue;
        }
        if path.is_file() {
            archivos.insert(nombre.into_owned());
        } else if path.is_dir() {
            conjunto = true;
        }
    }
    if conjunto
        || (archivos.is_empty()
            && cmd
                .iter()
                .any(|a| matches!(a.as_str(), "--test" | "pytest" | "unittest")))
    {
        let git = crate::plataforma::programa("git")
            .current_dir(repo)
            .args([
                "ls-files",
                "-z",
                "--cached",
                "--others",
                "--exclude-standard",
            ])
            .output()?;
        if !git.status.success() {
            return Err(entrada("No se pudieron identificar las pruebas."));
        }
        let rutas = std::str::from_utf8(&git.stdout)
            .map_err(|_| entrada("Ruta ilegible en las pruebas."))?;
        for nombre in rutas.split('\0').filter(|r| es_prueba(r)) {
            if parches::camino(repo, nombre)?.is_file() {
                archivos.insert(nombre.to_owned());
            }
        }
    }
    Ok(archivos)
}
fn huella(repo: &Path, cmd: &[String]) -> Result<String, Error> {
    let archivos = protegidos(repo, cmd)?;
    // La referencia contiene una sola huella por criterio, sin volcar archivos de prueba.
    let mut digests = BTreeMap::new();
    for nombre in archivos {
        let h = digest_archivo(&parches::camino(repo, &nombre)?)?;
        digests.insert(nombre, h);
    }
    let bytes = serde_json::to_vec(&(cmd, digests)).map_err(|e| Error::Archivo(e.to_string()))?;
    Ok(sha(&bytes))
}

pub fn impedimento(
    repo: &Path,
    cmd: &[String],
    referencia: Option<&String>,
) -> Option<&'static str> {
    let Some(guardada) = referencia else {
        return Some(
            "Falta la referencia inicial. Revisa y guarda el procedimiento local antes de reintentar.",
        );
    };
    if cmd.is_empty() || !huella(repo, cmd).is_ok_and(|actual| actual == *guardada) {
        return Some(
            "La prueba cambió desde que se acordó. Recupera la original o revisa una independiente y guarda el procedimiento local.",
        );
    }
    if matches!(programa(cmd), "true" | "echo" | "printf") {
        return Some(
            "Este comando no comprueba el comportamiento. Elige una prueba que pueda fallar.",
        );
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_descubrimiento_detecta_otra_prueba_y_un_cambio_de_script() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path();
        assert!(
            Command::new("git")
                .current_dir(repo)
                .args(["init", "-q"])
                .status()
                .unwrap()
                .success()
        );
        let cmd = ["npm".to_owned(), "test".to_owned()];
        fs::write(repo.join("package.json"), "{}").unwrap();
        let h = huella(repo, &cmd).unwrap();
        fs::write(repo.join("saludo.js"), "nuevo").unwrap();
        assert!(impedimento(repo, &cmd, Some(&h)).is_none());
        fs::write(repo.join("saludo.test.js"), "cambio").unwrap();
        assert!(impedimento(repo, &cmd, Some(&h)).is_some());
        let h2 = huella(repo, &cmd).unwrap();
        fs::write(repo.join("package.json"), "otro").unwrap();
        assert!(impedimento(repo, &cmd, Some(&h2)).is_some());
    }

    #[test]
    fn un_procedimiento_antiguo_sin_referencia_requiere_revision() {
        let previo: Procedimientos = serde_json::from_str(r#"{"K1":["node","a.js"]}"#).unwrap();
        let (cmd, h) = previo.separar();
        assert!(impedimento(Path::new("."), &cmd["K1"], h.get("K1")).is_some());
    }
}
