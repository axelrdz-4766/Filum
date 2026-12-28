//! Alcance de una relectura semántica entre dos inventarios efectivos de la pizarra.
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

fn filas(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}

fn archivos(v: &Value) -> BTreeMap<&str, &Value> {
    filas(&v["archivos"])
        .filter_map(|f| Some((f["ruta"].as_str()?, &f["huella"])))
        .collect()
}

fn conexiones(v: &Value) -> BTreeSet<(&str, &str)> {
    filas(&v["conexiones"])
        .filter_map(|c| Some((c["desde"].as_str()?, c["hasta"].as_str()?)))
        .collect()
}

// Git compara la revisión de partida con el árbol abierto. Las huellas distinguen
// una edición posterior de otra que ya estaba en el mapa antes de hacer commit.
fn diff_git(repo: &Path, commit: &Value) -> Option<BTreeSet<String>> {
    let sha = commit.as_str()?;
    if !matches!(sha.len(), 40 | 64) || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let out = crate::plataforma::programa("git")
        .arg("-C")
        .arg(repo)
        .args([
            "diff",
            "--no-ext-diff",
            "--no-renames",
            "--name-only",
            "-z",
            sha,
            "--",
        ])
        .output()
        .ok()?;
    out.status.success().then(|| {
        out.stdout
            .split(|b| *b == 0)
            .filter_map(|b| {
                std::str::from_utf8(b)
                    .ok()
                    .filter(|s| !s.is_empty())
                    .map(String::from)
            })
            .collect()
    })
}

pub fn actualizar(repo: &Path, anterior: &Value, nuevo: &Value, mapa: &mut Value) -> Value {
    let antes = archivos(anterior);
    let ahora = archivos(nuevo);
    let cambiados: BTreeSet<_> = antes
        .keys()
        .chain(ahora.keys())
        .copied()
        .filter(|ruta| antes.get(ruta) != ahora.get(ruta))
        .collect();
    let git = diff_git(repo, &anterior["commit"]);
    let archivos_actuales: BTreeMap<_, _> = filas(&nuevo["archivos"])
        .filter_map(|f| Some((f["ruta"].as_str()?, f)))
        .collect();
    let archivos_base: BTreeMap<_, _> = filas(&anterior["archivos"])
        .filter_map(|f| Some((f["ruta"].as_str()?, f)))
        .collect();
    let mut cambios = BTreeMap::new();
    for &ruta in &cambiados {
        let estado = match (antes.contains_key(ruta), ahora.contains_key(ruta)) {
            (_, false) => "eliminado",
            (false, _) => "nuevo",
            _ => "modificado",
        };
        let en_git = git.as_ref().map(|g| g.contains(ruta));
        let mut cambio = json!({"estado": estado, "en_diff_git": en_git});
        // Los rangos del commit solo representan la base mapeada si ese archivo estaba limpio.
        if en_git == Some(true)
            && estado == "modificado"
            && archivos_base[ruta]["local"] == false
            && archivos_base[ruta]["analisis"] != "grande"
            && archivos_base[ruta]["analisis"] != "binario"
            && archivos_actuales[ruta]["analisis"] != "grande"
            && archivos_actuales[ruta]["analisis"] != "binario"
            && let Some(sha) = anterior["commit"].as_str()
            && let Ok(diff) = crate::plataforma::programa("git")
                .arg("-C")
                .arg(repo)
                .args([
                    "--literal-pathspecs",
                    "diff",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--unified=0",
                    sha,
                    "--",
                    ruta,
                ])
                .output()
            && diff.status.success()
        {
            let cabeceras = String::from_utf8_lossy(&diff.stdout);
            cambio["rangos_git"] = json!(
                cabeceras
                    .lines()
                    .filter_map(|linea| linea
                        .strip_prefix("@@ ")?
                        .split_once(" @@")
                        .map(|(rango, _)| rango))
                    .take(64)
                    .collect::<Vec<_>>()
            );
        }
        cambios.insert(ruta, cambio);
    }
    let previas = conexiones(anterior);
    let nuevas = conexiones(nuevo);
    let mut revisar = cambiados.clone();
    // Releer los consumidores directos y los dos extremos de un enlace nuevo o perdido.
    for &(desde, hasta) in previas.union(&nuevas) {
        if cambiados.contains(hasta) {
            revisar.insert(desde);
        }
    }
    for &(desde, hasta) in previas.symmetric_difference(&nuevas) {
        revisar.extend([desde, hasta]);
    }

    let mut acciones = BTreeSet::new();
    for (id, f) in mapa["acciones"].as_object().into_iter().flatten() {
        let fuentes: Vec<_> = crate::fichas::fuentes_del_recorrido(f)
            .filter_map(|f| f["ruta"].as_str())
            .collect();
        if fuentes.iter().any(|r| revisar.contains(r))
            || filas(&f["consumidores_base"])
                .filter_map(Value::as_str)
                .any(|r| cambiados.contains(r))
        {
            acciones.insert(id.clone());
        }
    }
    for id in &acciones {
        if let Some(ficha) = mapa["acciones"][id].as_object_mut() {
            ficha.remove("profundidad");
            ficha.remove("error_revision");
            ficha.remove("preguntas_abiertas");
        }
    }
    if let Some(cobertura) = mapa["cobertura"].as_object_mut() {
        cobertura.retain(|ruta, _| {
            ahora.contains_key(ruta.as_str()) && !revisar.contains(ruta.as_str())
        });
    }
    let vigentes: BTreeSet<_> = filas(&nuevo["rutas"])
        .filter_map(|r| {
            let archivo = r["archivo"].as_str()?;
            (!revisar.contains(archivo)).then(|| {
                format!(
                    "{} {} {}",
                    archivo,
                    r["metodo"].as_str().unwrap_or(""),
                    r["ruta"].as_str().unwrap_or("")
                )
            })
        })
        .collect();
    let mut grupos = acciones.clone();
    if let Some(entradas) = mapa["entradas"].as_object_mut() {
        entradas.retain(|clave, id| {
            if vigentes.contains(clave) {
                return true;
            }
            if let Some(id) = id.as_str() {
                grupos.insert(id.to_owned());
            }
            false
        });
    }
    if let Some(g) = mapa["agrupaciones"].as_object_mut() {
        g.retain(|id, _| !grupos.contains(id));
    }
    json!({"commit_base":anterior["commit"],"rama_base":anterior["rama"],"cambios":cambios,
           "acciones":acciones, "archivos_a_revisar":revisar.into_iter().filter(|r| ahora.contains_key(r)).collect::<Vec<_>>()})
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn reabre_el_rotulo_y_su_consumidor_y_conserva_la_cobertura_ajena() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path();
        let git = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .arg("-C")
                .arg(repo)
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success());
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        git(&["init", "-q"]);
        std::fs::write(repo.join("boton.ts"), "export const texto = 'Guardar';\n").unwrap();
        git(&["add", "boton.ts"]);
        git(&[
            "-c",
            "user.name=Filum",
            "-c",
            "user.email=filum@example.invalid",
            "-c",
            "commit.gpgSign=false",
            "commit",
            "-qm",
            "Inicial",
        ]);
        let base = json!({"commit":git(&["rev-parse","HEAD"]), "archivos":[
            {"ruta":"boton.ts","huella":"a","local":false},{"ruta":"vista.ts","huella":"b"},
            {"ruta":"independiente.ts","huella":"c"}], "conexiones":[{"desde":"vista.ts","hasta":"boton.ts"}]});
        std::fs::write(
            repo.join("boton.ts"),
            "export const texto = 'Guardar dibujo';\n",
        )
        .unwrap();
        let mut nuevo = base.clone();
        nuevo["archivos"][0]["huella"] = json!("d");
        nuevo["archivos"]
            .as_array_mut()
            .unwrap()
            .push(json!({"ruta":"nuevo.ts","huella":"e"}));
        let mut mapa = json!({"acciones":{"guardar":{"fuentes":[{"ruta":"boton.ts"}]}},
            "cobertura":{"boton.ts":"Leído","vista.ts":"Leído","independiente.ts":"Leído"}});
        mapa["acciones"]["guardar"]["profundidad"] = json!({"tipo":"lineal","actor":"Servicio"});
        mapa["acciones"]["otra"] = json!({"fuentes":[{"ruta":"independiente.ts"}],"profundidad":{"tipo":"lineal","actor":"Editor"}});
        let a = actualizar(repo, &base, &nuevo, &mut mapa);
        assert!(mapa["acciones"]["guardar"].get("profundidad").is_none());
        assert_eq!(mapa["acciones"]["otra"]["profundidad"]["actor"], "Editor");
        assert_eq!(a["cambios"]["boton.ts"]["rangos_git"], json!(["-1 +1"]));
        assert_eq!(a["cambios"]["nuevo.ts"]["en_diff_git"], false);
        assert_eq!(a["acciones"], json!(["guardar"]));
        assert_eq!(mapa["cobertura"], json!({"independiente.ts":"Leído"}));
        assert_eq!(
            actualizar(repo, &nuevo, &nuevo, &mut mapa)["archivos_a_revisar"],
            json!([])
        );
    }
}
