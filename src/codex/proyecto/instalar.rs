// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Una sección independiente en el perfil del cliente. La confianza la concede
//! el cliente. No se modifica el proyecto recibido ni su configuración.
use super::*;
use perfil::{archivo, escribir};
pub(super) fn programa() -> Result<PathBuf, Error> {
    elegir(std::env::current_exe()?, crate::APLICACION.get().is_some())
}
fn elegir(actual: PathBuf, aplicacion: bool) -> Result<PathBuf, Error> {
    if !aplicacion {
        return Ok(actual);
    }
    let dir = actual.parent().ok_or_else(conflicto)?;
    let base = if dir.ends_with("Contents/MacOS") {
        dir.ancestors().nth(3).ok_or_else(conflicto)?
    } else {
        dir
    };
    let soporte = base.join("Soporte");
    if !soporte.try_exists()? {
        // La instalación individual y las compilaciones de desarrollo también
        // despachan --mcp y --hook antes de iniciar la ventana.
        return Ok(actual);
    }
    let exe = soporte.join(format!("filum-web{}", std::env::consts::EXE_SUFFIX));
    if !escritorio::directorio(&soporte)
        || !fs::symlink_metadata(&exe).is_ok_and(|m| m.is_file() && escritorio::sin_redireccion(&m))
    {
        return Err(entrada(
            "Revisa la carpeta Soporte. Extrae todo el ZIP de Filum en una carpeta nueva.",
        ));
    }
    Ok(exe)
}
const INICIO: &str = "\n# Filum proyecto v1 ";
const FIN: &str = "# Fin Filum proyecto v1\n";
fn bloque() -> Result<String, Error> {
    let exe = programa()?;
    let exe = exe
        .to_str()
        .ok_or_else(conflicto)?
        .trim_start_matches(r"\\?\");
    let config = escritorio::base()?;
    let base = config.to_str().ok_or_else(conflicto)?;
    let mut bloque = format!(
        "[mcp_servers.filum_proyecto]\ncommand = {}\nargs = [\"--mcp\", \"codex\"]\nenv = {{ XDG_CONFIG_HOME = {} }}\n",
        json!(exe),
        json!(base)
    );
    for (evento, tipo, extra) in [
        ("UserPromptSubmit", "mensaje", ""),
        (
            "PreToolUse",
            "herramienta",
            ", herramienta = \"${tool_name}\"",
        ),
    ] {
        bloque.push_str(&format!(r#"
[[hooks.{evento}]]
[[hooks.{evento}.hooks]]
type = "mcp_tool"
server = "filum_proyecto"
tool = "turno_filum"
timeout = {segundos}
input = {{ evento = "{tipo}", conversacion = "${{session_id}}", carpeta = "${{cwd}}", turno = "${{turn_id}}"{extra} }}
"#, segundos = PLAZO_CLIENTE.as_secs()));
    }
    Ok(format!("{INICIO}{}\n{bloque}{FIN}", sha(bloque.as_bytes())))
}
// El formato v1 termina en la entrada de PreToolUse. Codex Desktop puede
// insertar tablas de confianza después de ella y antes del comentario final.
fn partes<'a>(contenido: &'a str, huella: &str) -> Option<(&'a str, &'a str)> {
    if sha(contenido.as_bytes()) == huella {
        return Some((contenido, ""));
    }
    let (_, ultimo) = contenido.split_once("\n[[hooks.PreToolUse.hooks]]\n")?;
    let (_, entrada) = ultimo.split_once("\ninput = ")?;
    let (_, tablas) = entrada.split_once('\n')?;
    let propio = &contenido[..contenido.len() - tablas.len()];
    if sha(propio.as_bytes()) != huella {
        return None;
    }
    // Una clave suelta modificaría el último hook. Sólo una tabla independiente
    // puede sobrevivir por sí sola al retirar el conector.
    let inicio = tablas
        .lines()
        .map(str::trim_start)
        .find(|l| !l.is_empty() && !l.starts_with('#'));
    if inicio.is_some_and(|l| !l.starts_with('[')) {
        return None;
    }
    let extra: toml::Table = toml::from_str(tablas).ok()?;
    if extra
        .get("mcp_servers")
        .and_then(|t| t.get("filum_proyecto"))
        .is_some()
        || extra
            .get("hooks")
            .is_some_and(|t| t.get("UserPromptSubmit").is_some() || t.get("PreToolUse").is_some())
    {
        return None;
    }
    Some((propio, tablas))
}

fn integrar(previo: &str, reemplazo: &str) -> Result<String, Error> {
    let alterado = || {
        entrada(
            "Se editó la sección de Filum en config.toml. Revisa esa sección antes de sustituirla.",
        )
    };
    let Some((a, resto)) = previo.split_once(INICIO) else {
        if previo.contains(FIN) {
            return Err(alterado());
        }
        return Ok(format!("{previo}{reemplazo}"));
    };
    let (huella, resto) = resto.split_once('\n').ok_or_else(alterado)?;
    let (contenido, b) = resto.split_once(FIN).ok_or_else(alterado)?;
    if a.contains(FIN) || contenido.contains(INICIO) || b.contains(INICIO) || b.contains(FIN) {
        return Err(alterado());
    }
    let (propio, tablas) = partes(contenido, huella).ok_or_else(alterado)?;
    if !reemplazo.is_empty() && reemplazo == format!("{INICIO}{huella}\n{propio}{FIN}") {
        return Ok(previo.into());
    }
    let mut nuevo = a.to_owned();
    for parte in [tablas, b, reemplazo] {
        if !parte.is_empty()
            && !nuevo.is_empty()
            && !nuevo.ends_with('\n')
            && !parte.starts_with('\n')
        {
            nuevo.push('\n');
        }
        nuevo.push_str(parte);
    }
    Ok(nuevo)
}
pub(super) fn ajustar(cliente: &str, activar: bool, puerto: Option<u16>) -> Result<(), Error> {
    if cliente != "codex" {
        return super::clientes::ajustar(super::clientes::Cliente::de(cliente)?, activar, puerto);
    }
    let dir = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::home_dir().map(|p| p.join(".codex")))
        .ok_or_else(conflicto)?;
    let path = dir.join("config.toml");
    let anterior = archivo(&path)?;
    let texto =
        std::str::from_utf8(anterior.as_deref().unwrap_or_default()).map_err(|_| conflicto())?;
    let reemplazo = if activar { bloque()? } else { String::new() };
    let nuevo = integrar(texto, &reemplazo)?;
    if nuevo == texto {
        return Ok(());
    }
    let _:toml::Table=toml::from_str(&nuevo).map_err(|_|entrada("Revisa config.toml. Puede existir otro servidor filum_proyecto. Se conservó tu configuración."))?;
    escribir(&path, anterior.as_deref(), nuevo.as_bytes())
}

#[cfg(test)]
mod pruebas {
    use super::*;
    const DECISIONES: &str = r#"
[hooks.state."control de prueba"]
trusted_hash = "primero"

[hooks.state."otro control"]
trusted_hash = "segundo"

[projects."C:/Proyectos/Mi cine"]
trust_level = "trusted"
"#;

    #[test]
    fn al_desvincular_se_conservan_las_tablas_intercaladas_por_codex() {
        let original = "model = \"ejemplo\"\n";
        let configurado = format!("{original}{}", bloque().unwrap());
        let con_confianza = configurado.replace(FIN, &format!("{DECISIONES}{FIN}"));
        assert_eq!(
            integrar(&con_confianza, "").unwrap(),
            format!("{original}{DECISIONES}")
        );
    }

    #[test]
    fn al_cambiar_de_paquete_se_reemplaza_solo_el_programa_anterior() {
        let nuevo = bloque().unwrap();
        let (_, con_marca) = nuevo.split_once(INICIO).unwrap();
        let (_, cuerpo) = con_marca.split_once('\n').unwrap();
        let antiguo = cuerpo
            .strip_suffix(FIN)
            .unwrap()
            .replace("--mcp", "--version-anterior");
        let otras = "# Conservar tal cual\n[features]\nprueba = true";
        let texto = format!(
            "# Mis opciones{INICIO}{}\n{antiguo}{DECISIONES}{FIN}{otras}",
            sha(antiguo.as_bytes())
        );
        let cambiado = integrar(&texto, &nuevo).unwrap();
        let sin_filum = format!("# Mis opciones{DECISIONES}{otras}");
        assert_eq!(cambiado, format!("{sin_filum}{nuevo}"));
        assert!(toml::from_str::<toml::Table>(&cambiado).is_ok());
        assert_eq!(integrar(&cambiado, &nuevo).unwrap(), cambiado);
        assert_eq!(integrar(&cambiado, "").unwrap(), sin_filum);
    }

    #[test]
    fn si_se_modifica_un_control_o_se_duplican_los_limites_no_hay_sustitucion() {
        let propio = bloque().unwrap();
        let alterar = |texto: &str| propio.replace(FIN, &format!("{texto}\n{FIN}"));
        for caso in [
            propio.replace("--mcp", "--otro"),
            propio.replace(FIN, ""),
            format!("{propio}{propio}"),
            format!("{propio}{FIN}"),
            format!("{FIN}{propio}"),
            alterar("# dentro del control\nextra = 1"),
            alterar("[[hooks.PreToolUse.hooks]]\ntype = \"otro\""),
            alterar("[hooks.UserPromptSubmit]"),
            alterar("[mcp_servers.filum_proyecto.env]"),
            alterar("[tabla incompleta"),
        ] {
            for reemplazo in ["", propio.as_str()] {
                assert!(integrar(&caso, reemplazo).is_err());
            }
        }
    }

    #[test]
    fn el_paquete_elige_el_servidor_aunque_cambie_el_nombre_del_escritorio() {
        let carpeta = tempfile::tempdir().unwrap();
        let raiz = carpeta.path().join("Versión de prueba");
        let soporte = raiz.join("Soporte");
        fs::create_dir_all(&soporte).unwrap();
        let sufijo = std::env::consts::EXE_SUFFIX;
        let servidor = soporte.join(format!("filum-web{sufijo}"));
        fs::write(&servidor, "cli").unwrap();
        for nombre in ["Filum", "Filum.app/Contents/MacOS/Filum"] {
            let principal = raiz.join(format!("{nombre}{sufijo}"));
            fs::create_dir_all(principal.parent().unwrap()).unwrap();
            fs::write(&principal, "ventana").unwrap();
            assert_eq!(elegir(principal.clone(), true).unwrap(), servidor);
            // El ejecutable CLI puede tener cualquier nombre y siempre se usa
            // a sí mismo. Un binario vecino no es parte de la instalación.
            assert_eq!(elegir(principal.clone(), false).unwrap(), principal);
        }
    }
    #[test]
    fn el_instalado_individual_atiende_la_orden_y_el_paquete_incompleto_avisa() {
        let carpeta = tempfile::tempdir().unwrap();
        let aplicacion = carpeta.path().join("filum");
        fs::write(&aplicacion, "programa").unwrap();
        assert_eq!(elegir(aplicacion.clone(), true).unwrap(), aplicacion);
        fs::create_dir(carpeta.path().join("Soporte")).unwrap();
        assert!(elegir(aplicacion, true).is_err());
    }
}
