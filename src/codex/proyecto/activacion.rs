// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! La elección de archivo puede sobrevivir a la conexión. El permiso tiene
//! su propio vencimiento y nunca se deduce de la identidad del dibujo.
use super::*;
use accesos::Permiso;

#[derive(Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(in crate::codex) enum Modo {
    #[default]
    Automatica,
    Individual,
    Permanente,
}

#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub(in crate::codex) struct Eleccion {
    destino: Option<String>,
    excluida: bool,
    retirada: bool,
    permiso: Option<Permiso>,
    hasta: u64,
    revision: String,
}
pub(in crate::codex) fn huella(t: &Taller, v: &Vista) -> String {
    let ruta = t.repo.join(&v.nombre);
    let mut bytes = ruta.as_os_str().as_encoded_bytes().to_vec();
    bytes.push(0);
    bytes.extend(v.documento.id.as_bytes());
    sha(&bytes)
}

impl Origen {
    fn llave(&self) -> String {
        format!("{}:{}", self.cliente, self.hilo)
    }
    pub fn excluida(&self) -> bool {
        self.eleccion.excluida
    }
    pub fn individual(&self) -> bool {
        self.alta.modo == Modo::Individual
    }
    pub fn destino(&self) -> Option<&str> {
        self.eleccion.destino.as_deref()
    }
    pub fn vigente(&self, t: &Taller) -> bool {
        self.validar(t).is_ok()
    }
    pub fn vigencia_segundos(&self) -> u64 {
        let e = &self.eleccion;
        let hasta = if e.revision == self.alta.revision && e.permiso.is_some() {
            self.alta.hasta.min(e.hasta)
        } else {
            self.alta.hasta
        };
        hasta.saturating_sub(ahora())
    }
    pub fn permiso(&self) -> Option<Permiso> {
        let e = &self.eleccion;
        if e.retirada || e.excluida || !self.alta.vigente(&self.id, ahora()) {
            return None;
        }
        if e.revision == self.alta.revision
            && let Some(permiso) = e.permiso
        {
            return (self.alta.duracion != Duracion::Minutos || e.hasta > ahora())
                .then_some(permiso.min(self.alta.permiso));
        }
        (!self.individual()).then_some(self.alta.permiso)
    }
    pub fn validar(&self, t: &Taller) -> Result<(), Error> {
        let c = t
            .puerta
            .copia
            .as_ref()
            .filter(|p| p.id == self.id)
            .ok_or_else(conflicto)?;
        let p = c.leer()?.ok_or_else(conflicto)?;
        if p.clientes.get(&self.cliente) != Some(&self.alta)
            || p.vinculos.get(&self.llave()).cloned().unwrap_or_default() != self.eleccion
        {
            return Err(entrada(
                "El acceso de este chat cambió. Consulta la conexión del proyecto.",
            ));
        }
        Ok(())
    }
    fn actualizar(&mut self, t: &Taller, e: Eleccion) -> Result<(), Error> {
        let c = t.puerta.copia.as_ref().ok_or_else(conflicto)?;
        let _turno = c.bloquear()?;
        self.validar(t)?;
        let mut p = c.leer()?.ok_or_else(conflicto)?;
        p.vinculos.insert(self.llave(), e.clone());
        c.guardar(&p)?;
        self.eleccion = e;
        Ok(())
    }
    pub fn recordar(&mut self, t: &Taller, v: &Vista) -> Result<(), Error> {
        let destino = huella(t, v);
        match self.destino() {
            Some(actual) if actual != destino => Err(entrada(
                "Vuelve a abrir la pizarra elegida o cambia el vínculo del chat.",
            )),
            Some(_) => Ok(()),
            None => self.actualizar(
                t,
                Eleccion {
                    destino: Some(destino),
                    ..self.eleccion.clone()
                },
            ),
        }
    }
    pub fn decidir(
        &mut self,
        t: &Taller,
        v: &Vista,
        permiso: Option<Permiso>,
        excluir: bool,
    ) -> Result<(), Error> {
        if let Some(p) = permiso {
            if !self.alta.vigente(&self.id, ahora()) {
                return Err(entrada("Renueva el acceso del proyecto antes de conectar."));
            }
            if p > self.alta.permiso {
                return Err(entrada("Amplía primero el acceso del proyecto."));
            }
        }
        self.actualizar(
            t,
            Eleccion {
                destino: Some(huella(t, v)),
                excluida: excluir,
                retirada: permiso.is_none(),
                permiso,
                hasta: self.alta.hasta,
                revision: self.alta.revision.clone(),
            },
        )
    }
    pub fn soltar(&mut self, t: &Taller) -> Result<(), Error> {
        self.actualizar(
            t,
            Eleccion {
                retirada: true,
                ..Default::default()
            },
        )
    }
}
