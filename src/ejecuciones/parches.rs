use super::*;
use std::collections::BTreeMap;
use std::io::{ErrorKind, Read};
use std::path::Component;

#[derive(Serialize, Deserialize, Clone)]
pub(super) struct Edicion {
    pub(super) ruta: String,
    pub(super) antes: Option<String>,
    pub(super) despues: Option<String>,
    #[cfg(unix)]
    pub(super) modo: Option<u32>,
}
#[derive(Serialize, Deserialize)]
struct Diario {
    intento: String,
    rama: String,
    iniciados: usize,
    cambios: Vec<Edicion>,
}

pub(super) fn camino(root: &Path, ruta: &str) -> Result<PathBuf, Error> {
    let mut p = root.to_path_buf();
    if ruta.contains('\\') || ruta.is_empty() {
        return Err(entrada("Ruta de parche inválida."));
    }
    for parte in Path::new(ruta).components() {
        let Component::Normal(nombre) = parte else {
            return Err(entrada("El parche requiere rutas relativas."));
        };
        if nombre.eq_ignore_ascii_case(".git") {
            return Err(entrada("Ruta interna de Git."));
        }
        p.push(nombre);
        match fs::symlink_metadata(&p) {
            Ok(m) if m.is_symlink() || !(m.is_dir() || m.is_file()) => {
                return Err(entrada("La ruta dejó de ser un archivo regular."));
            }
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
            _ => (),
        }
    }
    Ok(p)
}
fn contenido(p: &Path) -> Result<Option<String>, Error> {
    match fs::File::open(p) {
        Ok(f) => {
            let mut bytes = vec![];
            f.take(2 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
            if bytes.len() > 2 * 1024 * 1024 || bytes.contains(&0) {
                return Err(entrada(
                    "Este parche requiere archivos de texto de hasta 2 MiB.",
                ));
            }
            String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| entrada("La fuente no es texto UTF-8."))
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}
fn guardar_archivo(
    p: &Path,
    texto: Option<&str>,
    #[cfg(unix)] modo: Option<u32>,
) -> Result<(), Error> {
    if let Some(s) = texto {
        let dir = p.parent().ok_or_else(|| entrada("Ruta sin carpeta."))?;
        fs::create_dir_all(dir)?;
        let mut f = NamedTempFile::new_in(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Some(m) = modo {
                f.as_file().set_permissions(fs::Permissions::from_mode(m))?;
            }
        }
        f.write_all(s.as_bytes())?;
        f.as_file().sync_all()?;
        f.persist(p).map_err(|e| e.error)?;
    } else if p.exists() {
        fs::remove_file(p)?
    }
    #[cfg(unix)]
    if let Some(d) = p.parent() {
        fs::File::open(d)?.sync_all()?
    }
    Ok(())
}
fn registrar_diff(carpeta: &Path, cambios: &[Edicion]) -> Result<(), Error> {
    let tmp = tempfile::tempdir()?;
    let mut salida = Vec::new();
    for c in cambios.iter().filter(|c| c.antes != c.despues) {
        let par = [("a", &c.antes), ("b", &c.despues)]
            .into_iter()
            .map(|(lado, texto)| {
                if let Some(s) = texto {
                    let p = Path::new(lado).join(&c.ruta);
                    escribir(&tmp.path().join(&p), s.as_bytes())?;
                    Ok(p)
                } else {
                    Ok(PathBuf::from("/dev/null"))
                }
            })
            .collect::<Result<Vec<_>, Error>>()?;
        let d = crate::plataforma::programa("git")
            .current_dir(tmp.path())
            .args([
                "diff",
                "--no-index",
                "--no-color",
                "--no-ext-diff",
                "--no-textconv",
                "--no-prefix",
                "--",
            ])
            .args(par)
            .output()?;
        if d.status.code() != Some(1) {
            return Err(entrada("No se pudo registrar el diff del parche."));
        }
        salida.extend(d.stdout);
    }
    escribir(carpeta, &salida)
}
fn unir(
    ruta: &str,
    base: &Option<String>,
    actual: &Option<String>,
    nuevo: &Option<String>,
) -> Result<Option<String>, Error> {
    if base == actual || actual == nuevo {
        return Ok(nuevo.clone());
    }
    if base == nuevo {
        return Ok(actual.clone());
    }
    if let (Some(base), Some(actual), Some(nuevo)) = (base, actual, nuevo) {
        let t = tempfile::tempdir()?;
        for (n, s) in [("base", base), ("actual", actual), ("parche", nuevo)] {
            fs::write(t.path().join(n), s)?;
        }
        let m = crate::plataforma::programa("git")
            .current_dir(t.path())
            .args(["merge-file", "-p", "actual", "base", "parche"])
            .output()?;
        if m.status.success() {
            return String::from_utf8(m.stdout)
                .map(Some)
                .map_err(|_| entrada("Texto ilegible."));
        }
    }
    Err(Error::Conflicto(format!(
        "Se superponen tus cambios en {ruta}. Tu copia y el primer parche están disponibles para revisarlos."
    )))
}
pub(super) fn preparar(
    repo: &Path,
    dir: &Path,
    intento: &str,
    p: &PrimerParche,
) -> Result<Vec<Edicion>, Error> {
    let permisos = dir.join("permisos.json");
    let declarado = encargo::recuperar(dir)?
        .and_then(|mut e| e.get_mut("permisos").map(serde_json::Value::take));
    if declarado.is_some() || permisos.try_exists()? {
        let efectivo = leer::<crate::agentes::contexto::Permisos>(&permisos)?;
        if declarado.as_ref() != Some(&serde_json::json!(efectivo)) {
            return Err(entrada("No coinciden los permisos del intento."));
        }
        efectivo.validar(&p.cambios)?;
    }
    let mut archivos: BTreeMap<String, Edicion> = BTreeMap::new();
    let rutas: Vec<String> = p.cambios.iter().map(|c| c.ruta.clone()).collect();
    if !rutas.is_empty() && inventario::rutas_permitidas(&rutas)?.len() != rutas.len() {
        return Err(entrada("El parche alcanza una ruta excluida del proyecto."));
    }
    let inventario: Vec<serde_json::Value> = leer(&dir.join("inventario.json"))?;
    for c in &super::tramos::resolver(dir, intento, &p.cambios)? {
        let _path = camino(repo, &c.ruta)?;
        if !archivos.contains_key(&c.ruta) {
            let base = contenido(&camino(&dir.join("base"), &c.ruta)?)?;
            let esperada = inventario
                .iter()
                .find(|a| a["ruta"] == c.ruta)
                .and_then(|a| a["huella"].as_str());
            if base.as_ref().map(|s| sha(s.as_bytes())).as_deref() != esperada {
                return Err(entrada("Esta fuente no estaba disponible en la captura."));
            }
            if base.is_none()
                && crate::plataforma::programa("git")
                    .current_dir(repo)
                    .args(["check-ignore", "--quiet", "--", &c.ruta])
                    .status()?
                    .success()
            {
                return Err(entrada("El nuevo archivo está excluido por Git."));
            }
            #[cfg(unix)]
            let modo = {
                use std::os::unix::fs::PermissionsExt;
                fs::metadata(_path).ok().map(|m| m.permissions().mode())
            };
            archivos.insert(
                c.ruta.clone(),
                Edicion {
                    ruta: c.ruta.clone(),
                    antes: base.clone(),
                    despues: base,
                    #[cfg(unix)]
                    modo,
                },
            );
        }
        let ed = archivos.get_mut(&c.ruta).unwrap();
        ed.despues = match (&ed.despues, &c.antes, &c.despues) {
            (None, None, Some(nuevo)) => Some(nuevo.clone()),
            (Some(old), Some(a), None) if old == a => None,
            (Some(old), Some(a), Some(d)) if !a.is_empty() && old.matches(a).count() == 1 => {
                Some(old.replacen(a, d, 1))
            }
            _ => {
                return Err(entrada(&format!(
                    "El fragmento de {} no identifica un único cambio sobre la captura.",
                    c.ruta
                )));
            }
        };
    }
    let originales = archivos.into_values().collect::<Vec<_>>();
    registrar_diff(&dir.join("primer.patch"), &originales)?;
    let copia = originales
        .iter()
        .map(|e| {
            let mut c = e.clone();
            c.despues = contenido(&camino(repo, &c.ruta)?)?;
            Ok(c)
        })
        .collect::<Result<Vec<_>, Error>>()?;
    registrar_diff(&dir.join("copia.patch"), &copia)?;
    originales
        .into_iter()
        .map(|mut e| {
            let actual = contenido(&camino(repo, &e.ruta)?)?;
            let combinado = unir(&e.ruta, &e.antes, &actual, &e.despues)?;
            e.antes = actual;
            e.despues = combinado;
            Ok(e)
        })
        .collect()
}
/// Con el bloqueo del worktree, revierte solo archivos que continúan exactamente como los escribió el intento.
pub(super) fn recuperar(repo: &Path) -> Result<(), Error> {
    let j = almacen(repo)?.join("transaccion.json");
    if !j.exists() {
        return Ok(());
    }
    let d: Diario = leer(&j)?;
    registro::confirmar_rama(repo, &d.rama)?;
    let dir = directorio(repo, &d.intento)?;
    let mut i: Intento = leer(&dir.join("intento.json"))?;
    if i.estado == "aplicando" && i.modo == Modo::Directo {
        i.estado = "interrumpido".into();
        i.detalle="Se interrumpió la escritura directa. Se conservan las ediciones de la carpeta. Compara el estado observado antes de continuar.".into();
        directo::interrumpido(repo, &dir, &i)?;
        json(&dir.join("intento.json"), &i)?;
    } else if i.estado == "aplicando" {
        for c in d.cambios.iter().take(d.iniciados).rev() {
            let p = camino(repo, &c.ruta)?;
            if contenido(&p)? == c.despues {
                guardar_archivo(
                    &p,
                    c.antes.as_deref(),
                    #[cfg(unix)]
                    c.modo,
                )?;
            }
        }
        i.estado = "interrumpido".into();
        i.detalle="Aplicación interrumpida. Se restauraron los archivos escritos que seguían intactos; se conservaron las ediciones posteriores.".into();
        json(&dir.join("intento.json"), &i)?;
    }
    fs::remove_file(j)?;
    Ok(())
}
pub(super) fn aplicar(
    repo: &Path,
    dir: &Path,
    i: &mut Intento,
    p: &PrimerParche,
) -> Result<(), Error> {
    let cambios = preparar(repo, dir, &i.id, p)?;
    aplicar_ediciones(repo, dir, i, cambios)
}
pub(super) fn aplicar_ediciones(
    repo: &Path,
    dir: &Path,
    i: &mut Intento,
    cambios: Vec<Edicion>,
) -> Result<(), Error> {
    let j = almacen(repo)?.join("transaccion.json");
    let mut d = Diario {
        intento: i.id.clone(),
        rama: i.destino.rama.clone(),
        iniciados: 0,
        cambios,
    };
    registrar_diff(&dir.join("aplicado.patch"), &d.cambios)?;
    for c in &d.cambios {
        if contenido(&camino(repo, &c.ruta)?)? != c.antes {
            return Err(Error::Conflicto(format!(
                "{} cambió durante la preparación.",
                c.ruta
            )));
        }
    }
    json(&j, &d)?;
    i.estado = "aplicando".into();
    json(&dir.join("intento.json"), i)?;
    for n in 0..d.cambios.len() {
        d.iniciados = n + 1;
        json(&j, &d)?;
        let c = &d.cambios[n];
        let p = camino(repo, &c.ruta)?;
        registro::confirmar_rama(repo, &d.rama)?;
        if contenido(&p)? != c.antes {
            return Err(Error::Conflicto(format!(
                "Cambió {} durante la aplicación.",
                c.ruta
            )));
        }
        if c.antes != c.despues {
            guardar_archivo(
                &p,
                c.despues.as_deref(),
                #[cfg(unix)]
                c.modo,
            )?;
        }
    }
    i.archivos_aplicados = Some(d.cambios.iter().filter(|c| c.antes != c.despues).count());
    i.estado = "aplicado".into();
    i.detalle = format!(
        "{} archivo(s) modificados.",
        d.cambios.iter().filter(|c| c.antes != c.despues).count()
    );
    json(&dir.join("intento.json"), i)?;
    fs::remove_file(j)?;
    Ok(())
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn recuperar_interrupcion_respeta_ediciones_posteriores() {
        let t = tempfile::tempdir().unwrap();
        let repo = t.path();
        assert!(
            Command::new("git")
                .args(["init", "-q", "-b", "main"])
                .current_dir(repo)
                .status()
                .unwrap()
                .success()
        );
        let id = uuid::Uuid::new_v4().to_string();
        let dir = directorio(repo, &id).unwrap();
        let i = Intento {
            recuperacion: None,
            archivos_aplicados: None,
            reclamante: None,
            entregante: None,
            perfil: None,
            operacion: None,
            serie: None,
            corrigiendo: false,
            modo: Modo::Controlado,
            aviso_mapa: None,
            id: id.clone(),
            documento: "doc".into(),
            contrato: "c".into(),
            revision: 1,
            sello: "s".into(),
            destino: procedencia::base(repo).unwrap(),
            estado: "aplicando".into(),
            detalle: String::new(),
            primer_envio: None,
        };
        json(&dir.join("intento.json"), &i).unwrap();
        let cambios: Vec<_> = ["uno", "dos", "tres"]
            .into_iter()
            .map(|n| Edicion {
                ruta: n.into(),
                antes: Some("inicial".into()),
                despues: Some("agente".into()),
                #[cfg(unix)]
                modo: None,
            })
            .collect();
        // Corte inmediatamente antes o después de cada escritura confirmada.
        for iniciados in 0..=cambios.len() {
            for escritos in iniciados.saturating_sub(1)..=iniciados {
                let mut simulado = i.clone();
                simulado.modo = Modo::Asistido;
                json(&dir.join("intento.json"), &simulado).unwrap();
                json(
                    &almacen(repo).unwrap().join("transaccion.json"),
                    &Diario {
                        intento: id.clone(),
                        rama: "main".into(),
                        iniciados,
                        cambios: cambios.clone(),
                    },
                )
                .unwrap();
                for (n, ed) in cambios.iter().enumerate() {
                    fs::write(
                        repo.join(&ed.ruta),
                        if n < escritos { "agente" } else { "inicial" },
                    )
                    .unwrap();
                }
                recuperar(repo).unwrap();
                recuperar(repo).unwrap();
                for ed in &cambios {
                    assert_eq!(fs::read_to_string(repo.join(&ed.ruta)).unwrap(), "inicial");
                }
            }
        }
        // En directo el diario identifica la escritura parcial. No se deshace.
        for escritos in 0..=cambios.len() {
            let mut intento = i.clone();
            intento.modo = Modo::Directo;
            for ed in &cambios {
                fs::write(repo.join(&ed.ruta), "inicial").unwrap();
            }
            let _ = fs::remove_file(dir.join("directo.json"));
            directo::abrir(repo, &dir).unwrap();
            json(&dir.join("intento.json"), &intento).unwrap();
            json(
                &almacen(repo).unwrap().join("transaccion.json"),
                &Diario {
                    intento: id.clone(),
                    rama: "main".into(),
                    iniciados: escritos,
                    cambios: cambios.clone(),
                },
            )
            .unwrap();
            for ed in cambios.iter().take(escritos) {
                fs::write(repo.join(&ed.ruta), "agente").unwrap();
            }
            recuperar(repo).unwrap();
            recuperar(repo).unwrap();
            for (n, ed) in cambios.iter().enumerate() {
                assert_eq!(
                    fs::read_to_string(repo.join(&ed.ruta)).unwrap(),
                    if n < escritos { "agente" } else { "inicial" }
                );
            }
            let registro: serde_json::Value = leer(&dir.join("directo.json")).unwrap();
            assert_eq!(registro["diferencias"].as_array().unwrap().len(), escritos);
        }
        json(&dir.join("intento.json"), &i).unwrap();
        json(
            &almacen(repo).unwrap().join("transaccion.json"),
            &Diario {
                intento: id,
                rama: "main".into(),
                iniciados: 2,
                cambios,
            },
        )
        .unwrap();
        for (p, s) in [
            ("uno", "agente"),
            ("dos", "edición posterior"),
            ("tres", "inicial"),
        ] {
            fs::write(repo.join(p), s).unwrap()
        }
        recuperar(repo).unwrap();
        recuperar(repo).unwrap();
        assert_eq!(fs::read_to_string(repo.join("uno")).unwrap(), "inicial");
        assert_eq!(
            fs::read_to_string(repo.join("dos")).unwrap(),
            "edición posterior"
        );
        assert_eq!(fs::read_to_string(repo.join("tres")).unwrap(), "inicial");
        assert_eq!(
            leer::<Intento>(&dir.join("intento.json")).unwrap().estado,
            "interrumpido"
        );
    }
}
