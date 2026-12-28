// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! La comprobación de un perfil y su ejecución deben localizar el mismo programa.
//! El escritorio puede heredar un PATH distinto del de la terminal.
use std::{env, ffi::OsString, path::PathBuf, process::Command};

#[cfg(windows)]
pub(crate) fn sin_redireccion(m: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    // También rechazar uniones de directorios (FILE_ATTRIBUTE_REPARSE_POINT).
    m.file_attributes() & 0x400 == 0
}
#[cfg(not(windows))]
pub(crate) fn sin_redireccion(m: &std::fs::Metadata) -> bool {
    !m.is_symlink()
}

fn directorios() -> Vec<PathBuf> {
    let rutas = env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .collect::<Vec<_>>();
    #[cfg(target_os = "macos")]
    let rutas = {
        let mut rutas = rutas;
        rutas.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
        if let Some(home) = env::home_dir() {
            rutas.extend([home.join(".local/bin"), home.join(".cargo/bin")]);
        }
        rutas
    };
    rutas
}

pub(crate) fn ruta_programas() -> Option<OsString> {
    if cfg!(target_os = "macos") {
        env::join_paths(directorios()).ok()
    } else {
        env::var_os("PATH")
    }
}

fn lanzador(nombre: &str, rutas: &[PathBuf], windows: bool) -> Option<Command> {
    let paquete = match nombre {
        "codex" => Some("@openai/codex/bin/codex.js"),
        "claude" => Some("@anthropic-ai/claude-code/cli.js"),
        "gemini" => Some("@google/gemini-cli/dist/index.js"),
        _ => None,
    };
    for dir in rutas {
        let programa = if windows {
            dir.join(format!("{nombre}.exe"))
        } else {
            dir.join(nombre)
        };
        if programa.is_file() {
            return Some(Command::new(programa));
        }
        // Resolver la entrada de npm sin pasar el encargo por cmd.exe ni por un .ps1.
        if windows && let Some(paquete) = paquete {
            let script = dir.join("node_modules").join(paquete);
            if script.is_file()
                && let Some(mut node) = lanzador("node", rutas, true)
            {
                node.arg(script);
                return Some(node);
            }
        }
    }
    None
}

pub(crate) fn disponible(nombre: &str) -> bool {
    lanzador(nombre, &directorios(), cfg!(windows)).is_some()
}

/// Para Git, Node y los agentes conocidos por Filum.
pub(crate) fn programa(nombre: &str) -> Command {
    let mut cmd =
        lanzador(nombre, &directorios(), cfg!(windows)).unwrap_or_else(|| Command::new(nombre));
    if cfg!(target_os = "macos")
        && let Some(ruta) = ruta_programas()
    {
        cmd.env("PATH", ruta);
    }
    sin_ventana(cmd)
}

/// Una prueba aprobada conserva su propio ejecutable y sus argumentos literales.
pub(crate) fn sin_ventana(cmd: Command) -> Command {
    #[cfg(windows)]
    let cmd = {
        use std::os::windows::process::CommandExt;
        let mut cmd = cmd;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd
    };
    cmd
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn usa_el_orden_de_busqueda_y_respeta_las_rutas_con_espacios() {
        let t = tempfile::tempdir().unwrap();
        let dirs = [t.path().join("Mis programas"), t.path().join("Otros")];
        for dir in &dirs {
            fs::create_dir_all(dir).unwrap();
            fs::write(dir.join("git.exe"), "").unwrap();
        }
        assert_eq!(
            lanzador("git", &dirs, true).unwrap().get_program(),
            dirs[0].join("git.exe")
        );
        assert!(lanzador("git", &dirs, false).is_none());
        fs::write(dirs[1].join("git"), "").unwrap();
        assert_eq!(
            lanzador("git", &dirs, false).unwrap().get_program(),
            dirs[1].join("git")
        );
    }

    #[test]
    fn npm_necesita_node_y_el_script_se_pasa_como_un_solo_argumento() {
        let t = tempfile::tempdir().unwrap();
        let dirs = [t.path().join("App Data"), t.path().join("Node")];
        let script = dirs[0].join("node_modules/@openai/codex/bin/codex.js");
        fs::create_dir_all(script.parent().unwrap()).unwrap();
        fs::write(&script, "").unwrap();
        fs::write(dirs[0].join("codex.cmd"), "").unwrap();
        assert!(lanzador("codex", &dirs, true).is_none());
        fs::create_dir_all(&dirs[1]).unwrap();
        let node = dirs[1].join("node.exe");
        fs::write(&node, "").unwrap();
        let cmd = lanzador("codex", &dirs, true).unwrap();
        assert_eq!(cmd.get_program(), node);
        let argumentos: Vec<_> = cmd.get_args().collect();
        assert_eq!(argumentos.len(), 1);
        // Windows admite ambos separadores. Se debe resolver el mismo archivo.
        assert_eq!(
            fs::canonicalize(argumentos[0]).unwrap(),
            fs::canonicalize(&script).unwrap()
        );
        fs::write(dirs[0].join("codex.exe"), "").unwrap();
        assert_eq!(
            lanzador("codex", &dirs, true).unwrap().get_program(),
            dirs[0].join("codex.exe")
        );
    }
}
