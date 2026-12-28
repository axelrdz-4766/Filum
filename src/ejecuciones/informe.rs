//! Un proceso puede terminar bien sin ejecutar la prueba que acredita el criterio.
use super::*;
use std::collections::BTreeMap;
use std::io::Read;

pub enum Dictamen {
    Paso(String),
    Fallo(String),
    Pendiente(String),
}
impl Dictamen {
    pub fn resultado(self) -> (String, String) {
        match self {
            Self::Paso(d) => ("pasó".into(), d),
            Self::Fallo(d) => ("falló".into(), d),
            Self::Pendiente(d) => ("pendiente".into(), d),
        }
    }
}

pub fn leer_salida(cmd: &[String], log: &Path) -> Result<Dictamen, Error> {
    let node =
        matches!(custodia::programa(cmd), "node" | "nodejs") && cmd.iter().any(|a| a == "--test");
    let mut bytes = Vec::new();
    const MAX: u64 = 4 * 1024 * 1024;
    fs::File::open(log)?.take(MAX + 1).read_to_end(&mut bytes)?;
    let texto = String::from_utf8_lossy(&bytes);
    let informe_node = texto
        .lines()
        .any(|l| l.starts_with("ℹ tests ") || l.starts_with("# cancelled "));
    if node || informe_node || texto.starts_with("TAP version ") {
        if bytes.len() as u64 > MAX {
            return Ok(Dictamen::Pendiente(
                "Informe demasiado largo para verificarlo. Acota los casos.".into(),
            ));
        }
        return Ok(resumen_node(&texto));
    }
    if sin_casos(&texto) {
        return Ok(Dictamen::Pendiente(
            "El informe no acredita ningún caso. Revisa el filtro y la prueba.".into(),
        ));
    }
    Ok(Dictamen::Paso("El procedimiento acordado terminó con código 0. Revisa qué comprueba si necesitas confirmar la cobertura.".into()))
}

fn sin_casos(texto: &str) -> bool {
    let mut rust = false;
    let mut casos = false;
    for linea in texto.lines() {
        if linea.starts_with("Ran 0 tests in ") || linea.ends_with("[no tests to run]") {
            return true;
        }
        // Cargo genera un resumen por binario y otro para la documentación.
        if let Some((n, _)) = linea
            .strip_prefix("test result: ok. ")
            .and_then(|s| s.split_once(" passed;"))
        {
            rust = true;
            casos |= n.parse::<u64>().is_ok_and(|v| v > 0);
        }
    }
    rust && !casos
}

// Un control del código puede pasar sin haber usado el programa.
fn tecnica(cmd: &[String]) -> bool {
    let programa = custodia::programa(cmd);
    let tiene = |v: &str| cmd.iter().skip(1).any(|arg| arg == v);
    tiene("--version")
        || tiene("--help")
        || tiene("--check")
        || match programa {
            "node" | "nodejs" => tiene("-c") || tiene("-v"),
            "python" | "python3" | "py" => {
                tiene("py_compile")
                    || tiene("compileall")
                    || (tiene("-c")
                        && cmd
                            .iter()
                            .any(|s| s.contains("compile(") && !s.contains("exec(")))
            }
            "ruby" | "bash" | "sh" | "zsh" => tiene("-n") || (programa == "ruby" && tiene("-c")),
            "php" => tiene("-l"),
            "tsc" | "eslint" | "prettier" | "rustfmt" | "ruff" | "mypy" | "flake8" | "pylint"
            | "shellcheck" | "git" => true,
            "cargo" => ["check", "build", "fmt", "clippy"].iter().any(|s| tiene(s)),
            "npm" | "npx" | "pnpm" | "bun" | "yarn" => {
                ["typecheck", "lint", "build", "tsc", "eslint", "--noEmit"]
                    .iter()
                    .any(|s| tiene(s))
            }
            "go" => tiene("vet") || tiene("build"),
            _ => false,
        }
}

pub fn impedimento(
    cmd: &[String],
    estado: &str,
    log: &Path,
) -> Result<Option<&'static str>, Error> {
    if estado == "pendiente" || crate::escenarios::exacto(cmd) {
        return Ok(None);
    }
    if tecnica(cmd) {
        return Ok(Some(
            "Es una comprobación técnica. Falta probar el comportamiento.",
        ));
    }
    if estado != "falló" {
        return Ok(None);
    }
    let mut bytes = Vec::new();
    fs::File::open(log)?
        .take(1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    let texto = String::from_utf8_lossy(&bytes).to_lowercase();
    if texto.contains("strict mode violation")
        || texto.contains("found multiple elements")
        || texto.contains("matched multiple elements")
        || texto.contains("resolved to ") && texto.contains(" elements")
    {
        return Ok(Some(
            "La prueba encontró varios elementos. Revisa qué debía seleccionar antes de cambiar el código.",
        ));
    }
    if ["timed out", "timeout", "time limit exceeded"]
        .iter()
        .any(|s| texto.contains(s))
    {
        return Ok(Some(
            "La prueba agotó su tiempo. Revisa el entorno antes de atribuir el fallo al cambio.",
        ));
    }
    Ok(None)
}

fn resumen_node(texto: &str) -> Dictamen {
    let incompleto = || {
        Dictamen::Pendiente(
            "No se pudo confirmar qué pruebas se ejecutaron. Usa el informe TAP de Node.".into(),
        )
    };
    let mut cifras = BTreeMap::new();
    let mut vacio = false;
    let mut caso = false;
    for linea in texto.lines() {
        let linea = linea.trim_end();
        if linea == "1..0" {
            vacio = true;
        }
        // Node puede contar como un éxito el archivo vacío o sin coincidencias del filtro.
        let nombre = linea.strip_prefix("# Subtest: ").or_else(|| {
            linea
                .strip_prefix("✔ ")
                .and_then(|n| n.rsplit_once(" (").map(|(s, _)| s))
        });
        if let Some(nombre) = nombre {
            let archivo = matches!(
                nombre.rsplit('.').next(),
                Some("js" | "mjs" | "cjs" | "ts" | "cts" | "mts")
            );
            vacio |= archivo;
            caso |= !archivo && !nombre.trim().is_empty();
        }
        caso |= linea.trim_start().starts_with("✔ ") && nombre.is_none();
        let Some((campo, valor)) = linea
            .strip_prefix("# ")
            .or_else(|| linea.strip_prefix("ℹ "))
            .and_then(|l| l.split_once(' '))
        else {
            continue;
        };
        if matches!(
            campo,
            "tests" | "pass" | "fail" | "cancelled" | "skipped" | "todo"
        ) {
            let Ok(n) = valor.parse::<u64>() else {
                return incompleto();
            };
            if cifras.insert(campo, n).is_some() {
                return incompleto();
            }
        }
    }
    let [
        Some(&total),
        Some(&pasan),
        Some(&fallan),
        Some(&canceladas),
        Some(&omitidas),
        Some(&pendientes),
    ] = ["tests", "pass", "fail", "cancelled", "skipped", "todo"].map(|k| cifras.get(k))
    else {
        return incompleto();
    };
    if fallan > 0 {
        return Dictamen::Fallo(format!("Fallaron {fallan} pruebas."));
    }
    if canceladas > 0 || omitidas > 0 || pendientes > 0 {
        return Dictamen::Pendiente(format!(
            "De {total} pruebas, {pasan} pasaron. Se omitieron {omitidas}, quedaron pendientes {pendientes} y se cancelaron {canceladas}. Comprueba este criterio por separado."
        ));
    }
    if vacio || !caso || pasan == 0 {
        return Dictamen::Pendiente("El informe incluye una ejecución sin casos identificables. Revisa el filtro y la prueba.".into());
    }
    if total != pasan {
        return incompleto();
    }
    Dictamen::Paso(format!("Pruebas de Node superadas · {pasan} de {total}."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn las_herramientas_de_analisis_no_ejercitan_el_flujo() {
        for cmd in [
            "node --check modulo.js",
            "node -c modulo.js",
            "python3 -m py_compile test.py",
            "cargo check",
            "tsc --noEmit",
            "npm run lint",
            "git diff --check",
        ] {
            assert!(tecnica(
                &cmd.split(' ').map(str::to_string).collect::<Vec<_>>()
            ));
        }
        assert!(!tecnica(&[
            "node".to_owned(),
            "--test".to_owned(),
            "caso.mjs".to_owned()
        ]));
    }
    #[test]
    fn distingue_un_filtro_vacio_de_una_suite_con_doc_tests_vacios() {
        let vacio = "test result: ok. 0 passed; 0 failed; 0 ignored";
        assert!(sin_casos(vacio));
        assert!(!sin_casos(&format!(
            "test result: ok. 2 passed; 0 failed\n{vacio}"
        )));
        assert!(sin_casos("Ran 0 tests in 0.01s"));
    }

    #[test]
    fn conserva_errores_aunque_el_proceso_padre_salga_bien() {
        let salida =
            "# tests 2\r\n# pass 1\r\n# fail 1\r\n# cancelled 0\r\n# skipped 0\r\n# todo 0\r\n";
        assert!(matches!(resumen_node(salida), Dictamen::Fallo(_)));
    }
    #[test]
    fn rechaza_resumenes_incompletos_o_duplicados() {
        let salida = "# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n";
        for extra in ["", "# todo 0\n# tests 1\n", "# todo -1\n"] {
            assert!(matches!(
                resumen_node(&format!("{salida}{extra}")),
                Dictamen::Pendiente(_)
            ));
        }
    }
}
