// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Una conversación recibe un solo código. El registro se bloquea antes
//! del estado de una ventana y de sus permisos, nunca al revés.
use super::*;

pub(super) fn grupo(t: &Taller) -> Option<Arc<Mutex<Grupo>>> {
    t.grupo.get()?.upgrade()
}
pub(super) fn quitar_otras(grupo: &[Ventana], t: &Taller, clave: &str) -> Result<(), Error> {
    for ventana in grupo {
        let otra = ventana.read().map_err(|_| conflicto())?.clone();
        if let Some(v) = otra
            && !Arc::ptr_eq(&t.activa, &v.activa)
        {
            v.accesos.0.lock().map_err(|_| conflicto())?.remove(clave);
        }
    }
    Ok(())
}

struct Opcion {
    destino: String,
    ventana: Ventana,
    t: Taller,
    sesion: String,
    documento: String,
}

fn opciones(grupo: &[Ventana]) -> Result<Vec<Opcion>, Error> {
    let mut opciones = Vec::new();
    for ventana in grupo {
        let Some(t) = ventana.read().map_err(|_| conflicto())?.clone() else {
            continue;
        };
        let e = t.estado()?;
        if let Some(a) = e
            .as_ref()
            .filter(|a| a.ultimo.elapsed() < Duration::from_secs(45))
        {
            opciones.push(Opcion {
                destino: proyecto::huella(&t, &a.vista),
                ventana: ventana.clone(),
                t: t.clone(),
                sesion: a.vista.sesion.clone(),
                documento: a.vista.documento.id.clone(),
            });
        }
    }
    Ok(opciones)
}

fn ofrecer(opciones: &[Opcion], clave: &str, modelo: &Cliente) -> Result<(), Error> {
    for v in opciones {
        let mut llaves = v.t.accesos.0.lock().map_err(|_| conflicto())?;
        llaves.retain(|_, c| {
            c.vigente(Instant::now()) && c.sesion == v.sesion && c.documento == v.documento
        });
        if llaves.len() >= 32 && !llaves.contains_key(clave) {
            return Err(entrada("Hay demasiados clientes. Revisa MCP local."));
        }
    }
    for v in opciones {
        let mut c = modelo.clone();
        c.sesion.clone_from(&v.sesion);
        c.documento.clone_from(&v.documento);
        v.t.accesos
            .0
            .lock()
            .map_err(|_| conflicto())?
            .insert(clave.to_string(), c);
    }
    Ok(())
}

pub(super) fn cambiar(grupo: &[Ventana], t: &Taller, id: &str) -> Result<Json<Value>, Error> {
    let mut v = opciones(grupo)?;
    if v.len() < 2 {
        return Err(entrada("Abre otra pizarra antes de cambiar."));
    }
    let (clave, mut c) = {
        let lista = t.accesos.0.lock().map_err(|_| conflicto())?;
        lista
            .iter()
            .find(|(_, c)| {
                c.id == id
                    && c.movil
                    && c.vigente(Instant::now())
                    && c.permiso.is_some()
                    && v.iter().any(|o| {
                        Arc::ptr_eq(&o.t.activa, &t.activa)
                            && o.sesion == c.sesion
                            && o.documento == c.documento
                    })
            })
            .map(|(k, c)| (k.clone(), c.clone()))
            .ok_or_else(conflicto)?
    };
    if let Some(o) = &c.origen {
        v.retain(|p| p.t.puerta.corresponde(&o.id));
        if v.len() < 2 {
            return Err(entrada("Abre otra pizarra de este proyecto."));
        }
    }
    if let Some(o) = &mut c.origen {
        o.soltar(t)?;
    }
    c.id = Uuid::new_v4().to_string();
    c.permiso = None;
    c.lectura = None;
    c.dialogos = false;
    c.canal = canal::Canal::nuevo(c.canal.escritorio);
    c.fecha = Instant::now();
    ofrecer(&v, &clave, &c)?;
    Ok(Json(c.publico()))
}

pub(super) fn resolver(
    grupo: &[Ventana],
    clave: &str,
    nombre: &str,
    consulta: Option<&str>,
    origen: Option<&proyecto::Origen>,
) -> Result<(Taller, Ventana), Error> {
    let mut v = opciones(grupo)?;
    if let Some(o) = origen {
        v.retain(|p| p.t.puerta.corresponde(&o.id));
        if let Some(destino) = o.destino() {
            v.retain(|p| p.destino == destino);
            if v.is_empty() {
                return Err(entrada(
                    "Vuelve a abrir la pizarra elegida o cambia el vínculo de esta conversación.",
                ));
            }
        }
    }
    let Some(principal) = v.first() else {
        return Err(entrada("Abre una pizarra para conectar el chat."));
    };
    let mut pendiente = None;
    let ahora = Instant::now();
    for o in &v {
        let llaves = o.t.accesos.0.lock().map_err(|_| conflicto())?;
        if let Some(c) = llaves.get(clave).filter(|c| {
            c.vigente(ahora)
                && c.sesion == o.sesion
                && c.documento == o.documento
                && c.origen.as_ref() == origen
        }) {
            if c.nombre != nombre {
                return Err(conflicto());
            }
            if c.permiso.is_some() {
                return Ok((o.t.clone(), o.ventana.clone()));
            }
            pendiente = Some(c.clone());
        }
    }
    if let Some(token) = consulta.and_then(|q| q.strip_prefix("vinculo=")) {
        for o in &v {
            if o.t
                .estado()?
                .as_ref()
                .and_then(|a| a.invitacion.as_ref())
                .is_some_and(|i| i.coincide(token, ahora))
            {
                quitar_otras(grupo, &o.t, clave)?;
                return Ok((o.t.clone(), o.ventana.clone()));
            }
        }
    }
    let nuevo = pendiente.is_none();
    let mut c = pendiente
        .unwrap_or_else(|| Cliente::nuevo(nombre, &principal.sesion, &principal.documento, true));
    if let Some(o) = origen {
        c.origen = Some(o.clone());
        if nuevo && v.len() == 1 {
            c.permiso = o.permiso();
        }
    }
    c.canal.escritorio |= consulta == Some("canal=codex");
    ofrecer(&v, clave, &c)?;
    Ok((principal.t.clone(), principal.ventana.clone()))
}
