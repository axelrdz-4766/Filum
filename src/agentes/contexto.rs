// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Un límite de lectura por archivo. Las rutas se cotejan contra el inventario
//! del intento, sin resolver rutas suministradas por el modelo fuera de él.
use crate::{
    contratos::Revision,
    ejecuciones::{Cambio, entrada},
    experiencia::Uso,
    fuente, inventario,
    registro::Error,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Permisos {
    pub lectura: BTreeSet<String>,
    pub escritura: BTreeSet<String>,
    pub delimitado: bool,
}

impl Permisos {
    pub fn desde(r: &Revision, extra: &Self) -> Result<Self, Error> {
        let mut p = extra.clone();
        if r.contenido.solo_comprobar
            && (!extra.escritura.is_empty()
                || r.contenido
                    .impacto
                    .iter()
                    .any(|i| matches!(i.uso, Uso::Crear | Uso::Modificar)))
        {
            return Err(entrada(
                "Solo comprobar no permite crear ni modificar archivos.",
            ));
        }
        if r.contenido.acotado && r.contenido.impacto.is_empty() && !r.contenido.solo_comprobar {
            return Err(entrada(
                "Se retiró el alcance anterior. Elige archivos para este cambio.",
            ));
        }
        p.lectura.extend(p.escritura.clone());
        for i in &r.contenido.impacto {
            p.lectura.insert(i.ruta.clone());
            if matches!(i.uso, Uso::Crear | Uso::Modificar) {
                p.escritura.insert(i.ruta.clone());
            }
        }
        for c in r.origenes.iter().flat_map(|o| &o.fuentes) {
            p.lectura.insert(c.ruta.trim_start_matches("./").into());
        }
        p.delimitado = r.contenido.solo_comprobar
            || !r.contenido.impacto.is_empty()
            || !extra.lectura.is_empty()
            || !extra.escritura.is_empty();
        if p.delimitado {
            let rutas: Vec<_> = p.lectura.iter().cloned().collect();
            if rutas.len() > 256 {
                return Err(entrada("Revisa el alcance. El límite es de 256 rutas."));
            }
            let permitidas = inventario::rutas_permitidas(&rutas)?;
            if let Some(ruta) = rutas
                .iter()
                .find(|r| !relativa(r) || !permitidas.contains(r))
            {
                return Err(Error::Entrada(format!(
                    "La ruta {ruta} está protegida. Conserva el dibujo como origen y elige archivos del proyecto."
                )));
            }
        }
        Ok(p)
    }
    pub fn puede_leer(&self, ruta: &str) -> bool {
        !self.delimitado || self.lectura.contains(ruta)
    }
    pub fn validar(&self, cambios: &[Cambio]) -> Result<(), Error> {
        if cambios
            .iter()
            .any(|c| !relativa(&c.ruta) || (self.delimitado && !self.escritura.contains(&c.ruta)))
        {
            return Err(entrada(
                "Hay una edición fuera del alcance aprobado. Revisa las rutas y prepara una nueva revisión.",
            ));
        }
        Ok(())
    }
}

pub(crate) fn impedimento(r: &Revision) -> Option<String> {
    Permisos::desde(r, &Permisos::default())
        .err()
        .map(Error::mensaje)
}
pub(crate) fn relativa(r: &str) -> bool {
    !r.is_empty()
        && r.len() <= 4096
        && !r.contains(['\\', ':'])
        && !r.chars().any(char::is_control)
        && r.split('/')
            .all(|s| !matches!(s, "" | "." | ".." | ".git" | ".filum"))
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Lectura {
    pub ruta: String,
    pub sha256: String,
    pub desde: usize,
    pub hasta: usize,
}

pub(crate) type Fuentes = BTreeMap<String, String>;

pub(crate) fn indice(archivos: &[Value], permisos: &Permisos) -> Fuentes {
    archivos
        .iter()
        .filter_map(|a| {
            let ruta = a["ruta"].as_str()?;
            if !relativa(ruta)
                || !permisos.puede_leer(ruta)
                || matches!(a["analisis"].as_str(), Some("grande" | "binario"))
            {
                return None;
            }
            Some((ruta.to_owned(), a["huella"].as_str()?.to_owned()))
        })
        .collect()
}

pub(crate) fn leer(root: &Path, fuentes: &Fuentes, p: &Lectura) -> Result<Value, Error> {
    if p.desde == 0 || p.hasta < p.desde || p.hasta - p.desde >= 200 || !relativa(&p.ruta) {
        return Err(entrada(
            "Indica una ruta relativa y de una a 200 líneas desde 1.",
        ));
    }
    let Some(huella) = fuentes.get(&p.ruta) else {
        return Err(entrada(
            "Fuente fuera del alcance. Solicita acceso a la persona.",
        ));
    };
    if huella != &p.sha256 {
        return Err(Error::Conflicto(
            "La referencia no corresponde a la captura actual.".into(),
        ));
    }
    let texto = fuente::texto_acreditado(root, &p.ruta, huella)?;
    let mut lineas = Vec::new();
    let mut bytes = 0;
    for linea in texto
        .split_inclusive('\n')
        .skip(p.desde - 1)
        .take(p.hasta - p.desde + 1)
    {
        bytes += linea.len();
        if bytes > 32768 {
            break;
        }
        lineas.push(linea);
    }
    if lineas.is_empty() {
        return Err(entrada(
            "No se puede devolver ese tramo. Revisa la línea o el tamaño.",
        ));
    }
    Ok(
        json!({"ruta":p.ruta,"sha256":huella,"desde":p.desde,"hasta":p.desde+lineas.len()-1,"texto":lineas.concat()}),
    )
}

/// Las referencias del formulario sirven para priorizar. Solo se exponen los
/// archivos que el inventario aceptó y cuya huella todavía coincide.
pub(super) fn captura_preparacion(repo: &Path) -> Result<tempfile::TempDir, Error> {
    let temporal = tempfile::tempdir()?;
    let Ok(raiz) = crate::registro::raiz(repo) else {
        return Ok(temporal);
    };
    let inv = inventario::reconocer(&raiz)?;
    let archivos = inv["archivos"]
        .as_array()
        .ok_or_else(|| entrada("Inventario incompleto."))?;
    for (ruta, h) in indice(archivos, &Permisos::default()) {
        let s = fuente::texto_acreditado(&raiz, &ruta, &h)?;
        crate::ejecuciones::escribir(&temporal.path().join(&ruta), s.as_bytes())?;
    }
    Ok(temporal)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::procedencia::sha;
    #[test]
    fn lectura_identifica_version_y_conserva_los_saltos() -> Result<(), Error> {
        let d = tempfile::tempdir()?;
        let src = "uno\r\ndós\r\ntres";
        std::fs::write(d.path().join("voz.ts"), src)?;
        let mut p = Lectura {
            ruta: "voz.ts".into(),
            sha256: sha(src.as_bytes()),
            desde: 2,
            hasta: 2,
        };
        let f = Fuentes::from([(p.ruta.clone(), p.sha256.clone())]);
        assert_eq!(leer(d.path(), &f, &p)?["texto"], "dós\r\n");
        p.hasta = 202;
        assert!(leer(d.path(), &f, &p).is_err());
        p.hasta = 2;
        std::fs::write(d.path().join("voz.ts"), "cambio")?;
        assert!(leer(d.path(), &f, &p).is_err());
        #[cfg(unix)]
        {
            std::fs::write(d.path().join("otro.ts"), src)?;
            std::fs::remove_file(d.path().join("voz.ts"))?;
            std::os::unix::fs::symlink("otro.ts", d.path().join("voz.ts"))?;
            assert!(leer(d.path(), &f, &p).is_err());
        }
        for ruta in [".env", "../voz.ts", "/etc/passwd", "otro.ts", ".git/config"] {
            p.ruta = ruta.into();
            assert!(leer(d.path(), &f, &p).is_err());
        }
        Ok(())
    }
}
