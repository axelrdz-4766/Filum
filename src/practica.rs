//! El laboratorio nace fuera del trabajo de la persona y carece de remotos.
//! La carpeta solo se conserva una vez que la ventana o el servidor arranca.
use std::path::Path;
use tempfile::{Builder, TempDir};

const MARCA: &str = ".git/filum-pedido";
const PROGRAMA: &str = include_str!("../metodo/practica/programa.mjs.txt");
const PRUEBAS: &str = include_str!("../metodo/practica/pruebas.mjs.txt");

pub(crate) fn es_pedido(carpeta: &Path) -> bool {
    carpeta.join(MARCA).is_file()
}

fn git(carpeta: &Path, argumentos: &[&str]) -> Result<bool, String> {
    let proceso = crate::plataforma::programa("git")
        .current_dir(carpeta)
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "")
        .args([
            "-c",
            "user.name=Filum",
            "-c",
            "user.email=practica@example.invalid",
        ])
        .args(argumentos)
        .output()
        .map_err(|_| "No se pudo iniciar Git para crear la práctica.")?;
    Ok(proceso.status.success())
}

/// Crea un repositorio temporal bajo la carpeta elegida. El llamante decide
/// conservarlo con TempDir::keep únicamente si pudo abrirlo.
fn subcarpeta(padre: &Path, prefijo: &str) -> Result<TempDir, String> {
    for variable in [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
    ] {
        if std::env::var_os(variable).is_some() {
            return Err(format!("Abre Filum en una sesión sin {variable}."));
        }
    }
    let padre = padre
        .canonicalize()
        .map_err(|_| "Elige una carpeta existente.")?;
    if !padre.is_dir() {
        return Err("Elige una carpeta existente.".into());
    }
    if crate::registro::hay_marca_git(&padre) || git(&padre, &["rev-parse", "--git-dir"])? {
        return Err(
            "Elige una carpeta fuera de un repositorio para mantener la práctica separada.".into(),
        );
    }
    Builder::new()
        .prefix(prefijo)
        .tempdir_in(padre)
        .map_err(|_| "No se pudo crear la subcarpeta. Comprueba tus permisos.".into())
}

pub(crate) fn crear_base(padre: &Path) -> Result<TempDir, String> {
    let dir = subcarpeta(padre, "filum-proyecto-")
        .map_err(|_| "Elige una carpeta con permiso de escritura fuera de otro proyecto Git.")?;
    if !git(
        dir.path(),
        &["init", "--quiet", "--template=", "-b", "main"],
    )? {
        return Err("No se pudo crear el proyecto en la rama main.".into());
    }
    Ok(dir)
}

pub fn crear_practica(padre: &Path) -> Result<TempDir, String> {
    let temporal = subcarpeta(padre, "filum-pedido-")?;
    let ruta = temporal.path();
    for (nombre, contenido) in [("pedidos.mjs", PROGRAMA), ("pedidos.test.mjs", PRUEBAS)] {
        std::fs::write(ruta.join(nombre), contenido)
            .map_err(|_| "No se pudo preparar el ejemplo de pedidos.")?;
    }
    for args in [
        &["init", "--quiet", "--template=", "-b", "main"][..],
        &["add", "--", "pedidos.mjs", "pedidos.test.mjs"],
        &["commit", "--quiet", "-m", "Preparar el primer pedido"],
    ] {
        if !git(ruta, args)? {
            return Err(
                "Git no pudo preparar la práctica. Comprueba que admite la rama inicial main."
                    .into(),
            );
        }
    }
    std::fs::write(ruta.join(MARCA), b"1\n")
        .map_err(|_| "No se pudo identificar el proyecto nuevo.")?;
    Ok(temporal)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn cancelar_la_apertura_descarta_solo_la_carpeta_provisional() {
        let base = tempfile::tempdir().unwrap();
        std::fs::write(base.path().join("notas"), "se quedan").unwrap();
        let ruta = {
            let prueba = crear_practica(base.path()).unwrap();
            assert!(es_pedido(prueba.path()));
            prueba.path().to_owned()
        };
        assert!(!ruta.exists());
        assert_eq!(
            std::fs::read_to_string(base.path().join("notas")).unwrap(),
            "se quedan"
        );
    }
}
