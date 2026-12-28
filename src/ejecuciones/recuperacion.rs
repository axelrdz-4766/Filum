// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Se consulta con el bloqueo del proyecto. Nunca invoca un proveedor ni aplica cambios.
use super::*;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Entrega {
    Ausente,
    Incierta,
    Registrada,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Recuperacion {
    respuesta: bool,
    entrega: Entrega,
    // Sólo se cuenta una escritura que Filum confirmó. Un diff puede existir antes.
    archivos: Option<usize>,
}

fn ocupado(ruta: &Path) -> Result<bool, Error> {
    let archivo = match fs::File::options().read(true).write(true).open(ruta) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.into()),
    };
    match archivo.try_lock() {
        Ok(()) => Ok(false),
        Err(fs::TryLockError::WouldBlock) => Ok(true),
        Err(fs::TryLockError::Error(e)) => Err(e.into()),
    }
}

fn estado(dir: &Path, i: &Intento) -> Result<Recuperacion, Error> {
    let envio = dir.join("primer-envio.json");
    let entrega = match (&i.primer_envio, envio.try_exists()?) {
        (None, false) => Entrega::Ausente,
        (Some(h), true) if &verificacion::digest_archivo(&envio)? == h => Entrega::Registrada,
        _ => Entrega::Incierta,
    };
    let respuesta = leer::<String>(&dir.join("respuesta-recibida.json"))
        .is_ok_and(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()));
    let archivos = i.archivos_aplicados.or_else(|| {
        matches!(
            i.estado.as_str(),
            "codex" | "esperando_parche" | "parche_recibido" | "preparando"
        )
        .then_some(0)
    });
    Ok(Recuperacion {
        respuesta,
        entrega,
        archivos,
    })
}

// El recibo se publica antes de cambiar el estado. Un cierre entre esas dos
// escrituras no debe borrar el resultado ni volver a probar otra copia.
fn terminado(dir: &Path, i: &mut Intento) -> Result<(), Error> {
    let r: crate::documentos::Recibo = leer(&dir.join("recibo.json"))?;
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    i.estado = r.estado.clone();
    if verificacion::del_intento(dir, i)?.is_none()
        || r.artefactos.get("primer-envio.json") != i.primer_envio.as_ref()
        || rev.sello.as_ref() != Some(&r.sello)
        || r.traza.as_ref().is_some_and(|t| !t.validar(&r, &rev))
        || !rev
            .contenido
            .criterios
            .iter()
            .eq(r.criterios.iter().map(|k| &k.criterio))
    {
        return Err(entrada("El recibo local no corresponde a este intento."));
    }
    i.detalle = "Se recuperó el recibo original sin repetir las pruebas.".into();
    json(&dir.join("intento.json"), i)
}

pub(super) fn conciliar(repo: &Path, i: &mut Intento) -> Result<(), Error> {
    let dir = directorio(repo, &i.id)?;
    let incoherente =
        i.estado == "esperando_parche" && dir.join("primer-envio.json").try_exists()?;
    let sin_recibo = i.estado == "interrumpido" && !dir.join("recibo.json").try_exists()?;
    let pendiente = incoherente
        || sin_recibo
        || matches!(
            i.estado.as_str(),
            "preparando" | "codex" | "parche_recibido" | "aplicando" | "aplicado" | "verificando"
        );
    if !pendiente && !i.corrigiendo {
        return Ok(());
    }
    if ocupado(&dir.join("worker.lock"))? || ocupado(&dir.join("pruebas.lock"))? {
        return Ok(());
    }
    let path = dir.join("intento.json");
    if i.corrigiendo {
        i.corrigiendo = false;
        if !pendiente {
            i.detalle
                .push_str(" Se interrumpió la serie. Revisa el resultado guardado.");
            return json(&path, i);
        }
    }
    if dir.join("recibo.json").try_exists()? {
        // El sondeo puede ver la espera anterior a la entrega. Sin su huella
        // no atribuimos un recibo más reciente a esta foto del intento.
        if incoherente {
            i.detalle =
                "La entrega y el recibo aún no coinciden. Consulta el mismo intento.".into();
            return Ok(());
        }
        return terminado(&dir, i);
    }
    directo::interrumpido(repo, &dir, i)?;
    if i.recuperacion.is_none() {
        i.recuperacion = Some(estado(&dir, i)?)
    }
    if !sin_recibo {
        i.estado = "interrumpido".into();
        i.detalle =
            "Se perdió la conexión con el proceso. Revisa el intento antes de continuar.".into();
    }
    json(&path, i)?;
    // Ya se posee el bloqueo. El dictamen es pendiente y no se lanza ninguna orden.
    let lectura = verificacion::evaluar(repo, &dir, i, false, false, None)?;
    verificacion::guardar(&dir, i, false, procedencia::base(repo)?, None, lectura)
}
