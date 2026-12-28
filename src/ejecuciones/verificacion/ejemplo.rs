// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El programa recibe únicamente la entrada. Ni el comparador ni el valor
//! de referencia viven en la copia que puede modificar el ejecutor.
use super::*;
use crate::{agentes::contexto::Permisos, escenarios};
use serde_json::{Value, json};
use std::io::Seek;

fn copia_de_lectura(repo: &Path, dir: &Path) -> Result<tempfile::TempDir, Error> {
    let permisos: Permisos = leer(&dir.join("permisos.json"))?;
    let copia = tempfile::tempdir()?;
    for ruta in permisos.lectura {
        let p = parches::camino(repo, &ruta)?;
        if !p.exists() {
            continue;
        }
        let mut bytes = Vec::new();
        fs::File::open(p)?
            .take(2 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() > 2 * 1024 * 1024 {
            return Err(entrada("La fuente excede el límite de 2 MiB."));
        }
        escribir(&parches::camino(copia.path(), &ruta)?, &bytes)?;
    }
    Ok(copia)
}

pub(super) fn probar(
    repo: &Path,
    dir: &Path,
    r: &Revision,
    k: &str,
    log: &Path,
    referencia: Option<&String>,
    control: Option<&Control>,
) -> Result<Dictamen, Error> {
    let pendiente = |motivo: &str| {
        fs::write(log, motivo)?;
        Ok(Dictamen::Pendiente(motivo.to_owned()))
    };
    let Some(argv) = r
        .contenido
        .procedimientos
        .get(k)
        .filter(|a| escenarios::exacto(a))
    else {
        return pendiente("Cambiar un ejemplo aprobado requiere otra revisión.");
    };
    if let Some(motivo) = custodia::impedimento(repo, argv, referencia) {
        return pendiente(motivo);
    }
    escenarios::validar(&r.contenido)?;
    let ruta = &argv[1];
    let e = &r.contenido.escenarios[k].solicitado;
    let fallo = "No se pudo aislar la comprobación con sus archivos autorizados. Revisa el entorno y las rutas de lectura.";
    if aislamiento::comprobar().is_err() {
        return pendiente(fallo);
    }
    let Ok(copia) = copia_de_lectura(repo, dir) else {
        return pendiente(fallo);
    };
    if !copia.path().join(ruta).is_file() {
        return pendiente(fallo);
    }
    let programa = escenarios::interprete(ruta).ok_or_else(|| entrada(fallo))?;
    let mut cmd = aislamiento::comando(copia.path(), &[programa.into(), format!("./{ruta}")])?;
    let mut stdin = tempfile::tempfile()?;
    writeln!(stdin, "{}", e.entrada)?;
    stdin.rewind()?;
    let mut stdout = tempfile::tempfile()?;
    cmd.stdin(stdin)
        .stdout(stdout.try_clone()?)
        .stderr(fs::File::create(log)?);
    esperar(cmd, log, control, true, || {
        stdout.rewind()?;
        let mut bytes = Vec::new();
        stdout.take(65537).read_to_end(&mut bytes)?;
        let Some(real) = serde_json::from_slice::<Value>(&bytes)
            .ok()
            .filter(|_| bytes.len() <= 65536)
        else {
            return pendiente("El programa no devolvió un único resultado JSON de hasta 64 KiB.");
        };
        let esperado: Value = serde_json::from_str(&e.resultado).map_err(|_| entrada(fallo))?;
        json(
            log,
            &json!({"criterio":k,"comparado":true,"esperado":esperado,"observado":real}),
        )?;
        Ok(if esperado == real {
            Dictamen::Paso("La salida coincide con el ejemplo que confirmaste.".into())
        } else {
            Dictamen::Fallo("La salida difiere del ejemplo que confirmaste.".into())
        })
    })
}
