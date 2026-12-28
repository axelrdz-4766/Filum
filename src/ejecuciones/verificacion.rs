mod ejemplo;
use super::informe::Dictamen;
use super::*;
use crate::agentes::Control;
use crate::documentos::{Recibo, Resultado};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::process::Stdio;
use std::{
    collections::{BTreeMap, BTreeSet},
    time::{Duration, Instant},
};
pub type Pruebas = BTreeMap<String, Vec<String>>;

pub fn configurar(
    repo: &Path,
    sello: &str,
    criterios: usize,
    pruebas: &Pruebas,
) -> Result<(), Error> {
    for (k, cmd) in pruebas {
        if !(1..=criterios).any(|n| *k == format!("K{n}"))
            || cmd.is_empty()
            || cmd[0].trim().is_empty()
            || cmd.iter().any(|a| a.contains('\0'))
        {
            return Err(entrada(
                "Cada procedimiento necesita un criterio y un ejecutable local.",
            ));
        }
    }
    json(
        &almacen(repo)?.join("procedimientos").join(sello),
        &custodia::Procedimientos::fijar(repo, pruebas)?,
    )
}
pub fn procedimientos(repo: &Path, sello: &str) -> Result<custodia::Procedimientos, Error> {
    let p = almacen(repo)?.join("procedimientos").join(sello);
    if p.is_file() {
        leer(&p)
    } else {
        Ok(custodia::Procedimientos::Anteriores(Pruebas::new()))
    }
}
/// Lectura compatible de recibos hasta v7. No acredita un índice ni un commit.
pub(super) fn version_anterior(repo: &Path) -> Result<String, Error> {
    let out = crate::plataforma::programa("git")
        .current_dir(repo)
        .args([
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ])
        .output()?;
    if !out.status.success() {
        return Err(entrada("No se pudo identificar el árbol evaluado."));
    }
    let mut arbol = Sha256::new();
    for nombre in out
        .stdout
        .split(|b| *b == 0)
        .filter(|r| !r.is_empty())
        .collect::<BTreeSet<_>>()
    {
        let ruta = std::str::from_utf8(nombre)
            .map_err(|_| entrada("El árbol contiene una ruta ilegible."))?;
        if ruta.ends_with(".filum") || ruta.starts_with(".filum/ejecuciones/") {
            continue;
        }
        let p = repo.join(ruta);
        arbol.update(nombre);
        arbol.update([0]);
        match fs::symlink_metadata(&p) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => arbol.update(b"ausente"),
            Err(e) => return Err(e.into()),
            Ok(m) if m.is_file() => {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    arbol.update((m.permissions().mode() & 0o111).to_be_bytes());
                }
                arbol.update(digest_archivo(&p)?.as_bytes());
            }
            Ok(m) if m.is_symlink() => {
                arbol.update(fs::read_link(p)?.as_os_str().as_encoded_bytes())
            }
            Ok(_) => {
                return Err(entrada(
                    "El árbol contiene un submódulo o archivo especial que requiere verificación manual.",
                ));
            }
        }
        arbol.update([0]);
    }
    Ok(arbol
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}
#[derive(Clone, Copy)]
enum Entorno<'a> {
    Local,
    Solo(&'a Path),
    Aislado(&'a Control),
    Directo(&'a Control),
    Diagnostico(&'a Control),
}
pub(super) fn diagnostico(
    repo: &Path,
    argv: &[String],
    log: &Path,
    control: &Control,
) -> Result<Dictamen, Error> {
    probar(repo, argv, log, None, Entorno::Diagnostico(control))
}
fn probar(
    repo: &Path,
    argv: &[String],
    log: &Path,
    referencia: Option<&String>,
    entorno: Entorno<'_>,
) -> Result<Dictamen, Error> {
    let custodia = matches!(
        entorno,
        Entorno::Local | Entorno::Directo(_) | Entorno::Solo(_)
    );
    let control = match entorno {
        Entorno::Local | Entorno::Solo(_) => None,
        Entorno::Aislado(c) | Entorno::Directo(c) | Entorno::Diagnostico(c) => Some(c),
    };
    if control.is_some_and(|c| c.comprobar().is_err()) {
        let s = "Se canceló la prueba.";
        fs::write(log, s)?;
        return Ok(Dictamen::Pendiente(s.into()));
    }
    if custodia && let Some(motivo) = custodia::impedimento(repo, argv, referencia) {
        fs::write(log, motivo)?;
        return Ok(Dictamen::Pendiente(motivo.into()));
    }
    let f = fs::File::create(log)?;
    let mut cmd = if let Entorno::Solo(copia) = entorno {
        if aislamiento::comprobar().is_err()
            || custodia::impedimento(copia, argv, referencia).is_some()
        {
            let motivo = "No se pudo aislar la comprobación con sus archivos autorizados. Revisa el entorno y las rutas de lectura.";
            fs::write(log, motivo)?;
            return Ok(Dictamen::Pendiente(motivo.into()));
        }
        aislamiento::comando(copia, argv)?
    } else if let Entorno::Aislado(control) = entorno {
        control.comprobar()?;
        aislamiento::comando(repo, argv)?
    } else {
        let mut cmd = crate::plataforma::sin_ventana(Command::new(&argv[0]));
        if matches!(entorno, Entorno::Directo(_) | Entorno::Diagnostico(_)) {
            cmd.env_clear();
            for clave in [
                "PATH",
                "HOME",
                "TMPDIR",
                "LANG",
                "LC_ALL",
                "SYSTEMROOT",
                "USERPROFILE",
                "TEMP",
                "PATHEXT",
                "RUSTUP_HOME",
                "CARGO_HOME",
                "VIRTUAL_ENV",
            ] {
                if let Some(valor) = std::env::var_os(clave) {
                    cmd.env(clave, valor);
                }
            }
            cmd.env("GIT_TERMINAL_PROMPT", "0");
        }
        #[cfg(target_os = "macos")]
        if let Some(path) = crate::plataforma::ruta_programas() {
            cmd.env("PATH", path);
        }
        // node:test no debe heredar el proceso que ensaya Filum.
        crate::agentes::sin_claves(&mut cmd)
            .env_remove("NODE_TEST_CONTEXT")
            .args(&argv[1..])
            .current_dir(repo);
        cmd
    };
    cmd.stdin(Stdio::null()).stdout(f.try_clone()?).stderr(f);
    let resultado = esperar(
        cmd,
        log,
        control,
        matches!(entorno, Entorno::Aislado(_) | Entorno::Solo(_)),
        || informe::leer_salida(argv, log),
    )?;
    if custodia && let Some(motivo) = custodia::impedimento(repo, argv, referencia) {
        return Ok(Dictamen::Pendiente(motivo.into()));
    }
    Ok(resultado)
}

fn esperar(
    mut cmd: Command,
    log: &Path,
    control: Option<&Control>,
    aislado: bool,
    al_pasar: impl FnOnce() -> Result<Dictamen, Error>,
) -> Result<Dictamen, Error> {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut hijo = match cmd.spawn() {
        Ok(h) => h,
        Err(e) => {
            let s = format!("No se pudo iniciar el procedimiento: {e}");
            fs::write(log, &s)?;
            return Ok(Dictamen::Pendiente(s));
        }
    };
    let fin = Instant::now() + Duration::from_secs(if aislado { 90 } else { 600 });
    loop {
        if let Some(s) = hijo.try_wait()? {
            if !s.success() {
                if aislado {
                    let mut inicio = Vec::new();
                    fs::File::open(log)?.take(1024).read_to_end(&mut inicio)?;
                    if inicio.starts_with(b"bwrap:")
                        || inicio.starts_with(b"prlimit:")
                        || s.code().is_none()
                    {
                        return Ok(Dictamen::Pendiente("No se pudo completar la comprobación aislada. Revisa el ejecutable, los permisos y los límites.".to_string()));
                    }
                }

                return Ok(Dictamen::Fallo(format!(
                    "El procedimiento terminó con error ({s})."
                )));
            }
            return al_pasar();
        }
        let cancelado = control.is_some_and(|c| c.comprobar().is_err());
        if cancelado || Instant::now() >= fin {
            #[cfg(unix)]
            let _ = Command::new("kill")
                .args(["-KILL", "--", &format!("-{}", hijo.id())])
                .status();
            let _ = hijo.kill();
            let _ = hijo.wait();
            return Ok(Dictamen::Pendiente(if cancelado {
                "Se canceló la prueba.".into()
            } else {
                "Se agotó el tiempo de la comprobación.".into()
            }));
        }
        std::thread::sleep(Duration::from_millis(80));
    }
}
pub(super) fn digest_archivo(p: &Path) -> Result<String, Error> {
    digest_lector(fs::File::open(p)?)
}
pub(super) fn digest_lector(mut f: impl std::io::Read) -> Result<String, Error> {
    let mut h = Sha256::new();
    let mut bloque = [0u8; 65536];
    loop {
        let n = f.read(&mut bloque)?;
        if n == 0 {
            break;
        }
        h.update(&bloque[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
pub fn terminar(repo: &Path, dir: &Path, i: &mut Intento, aplicado: bool) -> Result<(), Error> {
    let base = procedencia::base(repo)?;
    let inicio = if aplicado && base.rama == i.destino.rama {
        manifiesto::carpeta(repo).ok()
    } else {
        None
    };
    let mut lectura = evaluar(repo, dir, i, aplicado, inicio.is_some(), None)?;
    let estable = inicio.is_some()
        && inicio == manifiesto::carpeta(repo).ok()
        && base == procedencia::base(repo)?;
    let foto = inicio.filter(|_| estable);
    if aplicado && !estable {
        for r in &mut lectura.resultados {
            r.estado = "pendiente".into();
            r.detalle = "La copia cambió durante las pruebas o no pudo identificarse.".into();
        }
    }
    let _lock = registro::bloquear(repo)?;
    guardar(dir, i, aplicado, base, foto, lectura)
}

pub(super) struct Lectura {
    pub resultados: Vec<Resultado>,
    pub diagnosticos: Vec<crate::documentos::Diagnostico>,
    artefactos: BTreeMap<String, String>,
}

pub(super) fn evaluar(
    repo: &Path,
    dir: &Path,
    i: &Intento,
    aplicado: bool,
    legible: bool,
    control: Option<&Control>,
) -> Result<Lectura, Error> {
    evaluar_mientras(repo, dir, i, aplicado, legible, control, || Ok(()))
}

pub(super) fn evaluar_mientras(
    repo: &Path,
    dir: &Path,
    i: &Intento,
    aplicado: bool,
    legible: bool,
    control: Option<&Control>,
    vigencia: impl Fn() -> Result<(), Error>,
) -> Result<Lectura, Error> {
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    let pruebas: Pruebas = leer(&dir.join("procedimientos.json"))?;
    // Los intentos anteriores a la custodia no tienen una referencia verificable.
    let referencias: custodia::Referencias =
        leer(&dir.join("referencias.json")).unwrap_or_default();
    let mut resultados = vec![];
    let mut artefactos = BTreeMap::new();
    for (n, c) in rev.contenido.criterios.iter().enumerate() {
        let k = format!("K{}", n + 1);
        let argv = pruebas.get(&k);
        let log = format!("{k}.log");
        let declaradas = rev
            .contenido
            .entradas
            .get(&k)
            .map(Vec::as_slice)
            .unwrap_or_default();
        let mut entradas = if aplicado && legible && argv.is_some() {
            entradas::capturar(repo, declaradas)
        } else {
            declaradas.iter().map(|ruta| (ruta.clone(), None)).collect()
        };
        let dictamen = if !aplicado {
            Dictamen::Pendiente(i.detalle.clone())
        } else if !legible {
            Dictamen::Pendiente("La versión del árbol requiere revisión.".into())
        } else if argv.is_some() && entradas.values().any(Option::is_none) {
            Dictamen::Pendiente("Falta una entrada declarada o no puede leerse con seguridad. Revisa los archivos generados.".into())
        } else if let Err(motivo) = vigencia() {
            Dictamen::Pendiente(mensaje(motivo))
        } else if let Some(argv) = argv {
            let base = dir.join("base");
            let resultado = if crate::escenarios::exacto(argv) {
                ejemplo::probar(
                    repo,
                    dir,
                    &rev,
                    &k,
                    &dir.join(&log),
                    referencias.get(&k),
                    control,
                )?
            } else {
                probar(
                    repo,
                    argv,
                    &dir.join(&log),
                    referencias.get(&k),
                    match (i.modo, control) {
                        (Modo::Asistido, Some(c)) => Entorno::Aislado(c),
                        (Modo::Directo, Some(c)) => Entorno::Directo(c),
                        (Modo::Controlado, None) if rev.contenido.solo_comprobar => {
                            Entorno::Solo(&base)
                        }
                        (Modo::Controlado, None) => Entorno::Local,
                        _ => return Err(entrada("Falta el control de esta ejecución.")),
                    },
                )?
            };
            artefactos.insert(log.clone(), digest_archivo(&dir.join(&log))?);
            let tras = entradas::capturar(repo, declaradas);
            if entradas != tras {
                for (ruta, h) in entradas.iter_mut() {
                    if tras.get(ruta) != Some(h) {
                        *h = None;
                    }
                }
                Dictamen::Pendiente("Una entrada cambió durante la comprobación. Vuelve a probar con una copia estable.".into())
            } else {
                resultado
            }
        } else {
            Dictamen::Pendiente("Sin procedimiento local acordado.".into())
        };
        let (mut estado, mut detalle) = dictamen.resultado();
        let mut cobertura = rev
            .contenido
            .escenarios
            .contains_key(&k)
            .then(|| crate::escenarios::observada(&rev.contenido, &k, argv, &dir.join(&log)));
        let estado_procedimiento = argv.map(|_| estado.clone());
        if let Some(args) = argv
            && let Some(s) = informe::impedimento(args, &estado, &dir.join(&log))?
        {
            estado = "pendiente".into();
            detalle = s.into();
            cobertura = Some(crate::escenarios::Cobertura::Pendiente);
        }
        if estado == "pasó"
            && let Some(nivel) = cobertura
            && nivel != crate::escenarios::Cobertura::Directa
        {
            estado = "pendiente".into();
            detalle = if nivel == crate::escenarios::Cobertura::Parcial {
                "La prueba pasó con otro ejemplo o cubre solo parte de lo solicitado."
            } else {
                "El procedimiento pasó sin identificar el ejemplo acordado."
            }
            .into();
        }
        resultados.push(Resultado {
            cobertura,
            estado_procedimiento,
            entradas,
            id: k,
            criterio: c.clone(),
            procedimiento: argv
                .map(|a| {
                    a.iter()
                        .map(|s| {
                            if Path::new(s).is_absolute() {
                                Path::new(s)
                                    .file_name()
                                    .unwrap_or_default()
                                    .to_string_lossy()
                                    .into_owned()
                            } else if s.len() > 120 || s.contains('\n') {
                                "[argumento en evidencia local]".into()
                            } else {
                                s.clone()
                            }
                        })
                        .collect()
                })
                .unwrap_or_default(),
            estado,
            detalle,
        });
    }
    Ok(Lectura {
        resultados,
        diagnosticos: vec![],
        artefactos,
    })
}

/// Publicar el recibo con el bloqueo del proyecto y la foto que acreditó las pruebas.
pub(super) fn guardar(
    dir: &Path,
    i: &mut Intento,
    aplicado: bool,
    base: Base,
    foto: Option<manifiesto::Archivos>,
    lectura: Lectura,
) -> Result<(), Error> {
    let Lectura {
        resultados,
        diagnosticos,
        mut artefactos,
    } = lectura;
    for n in 1..=diagnosticos.len() {
        let log = format!("diagnostico-{n}.log");
        artefactos.insert(log.clone(), digest_archivo(&dir.join(log))?);
    }
    if let Some(archivos) = &foto {
        json(&dir.join("manifiesto.json"), archivos)?;
    }
    let envio = if aplicado
        && !leer::<Revision>(&dir.join("acuerdo.json"))?
            .contenido
            .solo_comprobar
    {
        Some(leer::<PrimerParche>(&dir.join("primer-envio.json"))?)
    } else {
        None
    };
    let resultado = if !aplicado {
        i.estado.clone()
    } else if resultados.iter().any(|r| r.estado == "falló") {
        "pruebas_fallidas".into()
    } else if !resultados.is_empty()
        && resultados.iter().all(|r| r.estado == "pasó")
        && diagnosticos.iter().all(|d| d.estado == "pasó")
    {
        "comprobado".into()
    } else {
        "pruebas_pendientes".into()
    };
    for n in [
        "encargo.json",
        "consumidores.md",
        "primer-envio.json",
        "respuesta-codex.json",
        "procedimientos.json",
        "referencias.json",
        "aislamiento.json",
        "directo.json",
        "primer.patch",
        "aplicado.patch",
        "copia.patch",
    ] {
        if dir.join(n).is_file() && (aplicado || n != "aplicado.patch") {
            artefactos.insert(n.into(), digest_archivo(&dir.join(n))?);
        }
    }
    let mut fuentes_aplicadas = BTreeMap::new();
    if let Some(envio) = envio {
        for cambio in envio.cambios {
            if let std::collections::btree_map::Entry::Vacant(e) =
                fuentes_aplicadas.entry(cambio.ruta)
            {
                let huella = foto
                    .as_ref()
                    .and_then(|a| a.get(e.key()))
                    .map(|a| a.sha256.clone());
                if foto.is_some() {
                    e.insert(huella);
                }
            }
        }
    }
    let recibo = Recibo {
        diagnosticos,
        traza: traza::construir(dir, i)?,
        fuentes_aplicadas,
        aceptacion_humana: None,
        intento: i.id.clone(),
        contrato: i.contrato.clone(),
        revision: i.revision,
        sello: i.sello.clone(),
        partida: i.destino.clone(),
        probado: base,
        captura: Some(crate::documentos::Captura {
            cuando_ms: entrega::ahora(),
            anterior: leer(&dir.join("anterior.json")).ok(),
        }),
        arbol: foto.as_ref().map(manifiesto::huella),
        estado: resultado.clone(),
        criterios: resultados,
        artefactos,
    };
    json(&dir.join("recibo.json"), &recibo)?;
    i.estado = resultado;
    json(&dir.join("intento.json"), i)
}

/// El sondeo puede haber leído el intento justo antes de publicar el recibo.
/// En ese caso se entrega la instantánea anterior hasta el siguiente sondeo.
pub(crate) fn del_intento(dir: &Path, i: &Intento) -> Result<Option<Recibo>, Error> {
    let ruta = dir.join("recibo.json");
    if !ruta.try_exists()? {
        return Ok(None);
    }
    let r: Recibo = leer(&ruta)?;
    if r.intento != i.id
        || r.contrato != i.contrato
        || r.revision != i.revision
        || r.sello != i.sello
        || r.partida != i.destino
    {
        return Err(Error::Conflicto(
            "El recibo local no corresponde a este intento.".into(),
        ));
    }
    Ok((r.estado == i.estado).then_some(r))
}

pub fn del_documento(repo: &Path, doc: &str) -> Result<Vec<Recibo>, Error> {
    let carpeta = almacen(repo)?;
    if !carpeta.is_dir() {
        return Ok(vec![]);
    }
    let mut r = vec![];
    for d in fs::read_dir(carpeta)? {
        let p = d?.path();
        if p.join("recibo.json").is_file() {
            let i: Intento = leer(&p.join("intento.json"))?;
            if i.documento == doc
                && let Some(recibo) = del_intento(&p, &i)?
            {
                r.push(recibo);
            }
        }
    }
    r.sort_by(|a: &Recibo, b| a.intento.cmp(&b.intento));
    Ok(r)
}
pub(super) fn carpeta_evidencia(repo: &Path, id: &str) -> Result<PathBuf, Error> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| entrada("Identidad del recibo inválida."))?;
    let mut p = repo.to_owned();
    for n in [".filum", "ejecuciones", &id.to_string()] {
        p.push(n);
        registro::comprobar_tipo(&p, true)?;
    }
    Ok(p)
}
fn artefacto(n: &str) -> bool {
    matches!(
        n,
        "encargo.json"
            | "consumidores.md"
            | "primer-envio.json"
            | "respuesta-codex.json"
            | "procedimientos.json"
            | "referencias.json"
            | "aislamiento.json"
            | "directo.json"
            | "primer.patch"
            | "aplicado.patch"
            | "copia.patch"
    ) || n
        .strip_prefix("diagnostico-")
        .and_then(|s| s.strip_suffix(".log"))
        .is_some_and(|n| matches!(n, "1" | "2" | "3" | "4" | "5" | "6"))
        || n.strip_prefix('K')
            .and_then(|n| n.strip_suffix(".log"))
            .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
}
pub fn comprobar_carpeta(p: &Path, r: &Recibo) -> Result<(), Error> {
    if !p.is_dir() {
        return Err(entrada("Los archivos de evidencia no están en esta copia."));
    }
    for (n, h) in &r.artefactos {
        if !artefacto(n) {
            return Err(entrada("Nombre de evidencia inválido."));
        }
        let f = p.join(n);
        registro::comprobar_tipo(&f, false)?;
        if !f.is_file() || digest_archivo(&f)? != *h {
            return Err(entrada(&format!("Falta o cambió la evidencia {n}.")));
        }
    }
    Ok(())
}
pub(super) fn comprobar_exportacion(p: &Path, r: &Recibo) -> Result<(), Error> {
    comprobar_carpeta(p, r)?;
    let f = p.join("recibo.json");
    registro::comprobar_tipo(&f, false)?;
    let mut recibido: Recibo = leer(&f)?;
    recibido.aceptacion_humana = r.aceptacion_humana.clone();
    if recibido != *r {
        return Err(entrada("El recibo exportado difiere del documento."));
    }
    Ok(())
}
pub fn exportar(repo: &Path, dir: &Path, r: &Recibo) -> Result<PathBuf, Error> {
    let _g = registro::bloquear(repo)?;
    let p = carpeta_evidencia(repo, &r.intento)?;
    if !p.exists() {
        comprobar_carpeta(dir, r)?;
        let parent = p.parent().unwrap();
        fs::create_dir_all(parent)?;
        let tmp = tempfile::tempdir_in(parent)?;
        for n in r.artefactos.keys() {
            fs::copy(dir.join(n), tmp.path().join(n))?;
        }
        json(&tmp.path().join("recibo.json"), r)?;
        comprobar_carpeta(tmp.path(), r)?;
        fs::rename(tmp.path(), &p)?;
    }
    comprobar_exportacion(&p, r)?;
    Ok(p.strip_prefix(repo).unwrap().to_owned())
}
