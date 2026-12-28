//! Detalle efímero de una ruta aplicada. Las huellas identifican contenido, no dan acceso.
use super::{
    Error, entrada, inventario,
    manifiesto::{self, Archivos},
};
use crate::documentos::Recibo;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Component, Path},
};

#[derive(Deserialize, schemars::JsonSchema, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum Destino {
    Carpeta,
    Indice,
    Commit,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Solicitud {
    destino: Destino,
    ruta: String,
    /// Huella del destino completo, no del archivo individual.
    huella: String,
    /// Rama de la carpeta o SHA del commit. Para el índice se omite.
    referencia: Option<String>,
}

pub(super) struct Copias<'a> {
    pub repo: &'a Path,
    pub carpeta: Option<&'a Archivos>,
    pub indice: Option<&'a Archivos>,
    pub commit: Option<&'a Archivos>,
    pub objetos: &'a HashMap<String, String>,
}

impl Solicitud {
    pub(super) fn comprobar(&self, destinos: &Value) -> Result<(), Error> {
        let d = &destinos[self.nombre()];
        if d["huella"].as_str() != Some(&self.huella)
            || d["referencia"].as_str() != self.referencia.as_deref()
        {
            return Err(Error::Conflicto(
                "El destino cambió o ya no está disponible. Actualiza la revisión.".into(),
            ));
        }
        Ok(())
    }
    fn nombre(&self) -> &'static str {
        match self.destino {
            Destino::Carpeta => "carpeta",
            Destino::Indice => "indice",
            Destino::Commit => "commit",
        }
    }
    pub(super) fn comparar(&self, r: &Recibo, copias: Copias<'_>) -> Result<Value, Error> {
        let ruta = &self.ruta;
        let error = || entrada("Elige una fuente del cambio que esté permitida en este proyecto.");
        let esperada = r.fuentes_aplicadas.get(ruta).ok_or_else(error)?.as_deref();
        if ruta.is_empty()
            || ruta.len() > 4096
            || ruta.contains(['\\', ':'])
            || ruta.chars().any(char::is_control)
            || !Path::new(ruta)
                .components()
                .all(|p| matches!(p,Component::Normal(c) if !c.eq_ignore_ascii_case(".git")))
            || !inventario::rutas_permitidas(std::slice::from_ref(ruta))?.contains(ruta)
        {
            return Err(error());
        }
        let destino = match self.destino {
            Destino::Carpeta => copias.carpeta,
            Destino::Indice => copias.indice,
            Destino::Commit => copias.commit,
        }
        .ok_or_else(|| entrada("El destino no está disponible. Actualiza la revisión."))?;
        let leer = |carpeta: bool, h: &str| {
            if !carpeta {
                return manifiesto::texto_git(copias.repo, copias.objetos, h);
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if copias.repo.join(ruta).symlink_metadata().ok()?.nlink() != 1 {
                    return None;
                }
            }
            crate::fuente::texto_acreditado(copias.repo, ruta, h).ok()
        };
        let elegido = destino.get(ruta);
        let actual = elegido
            .filter(|a| a.modo != "120000")
            .and_then(|a| leer(matches!(self.destino, Destino::Carpeta), &a.sha256));
        let original = esperada.and_then(|sha| {
            [
                (true, copias.carpeta),
                (false, copias.indice),
                (false, copias.commit),
            ]
            .into_iter()
            .find_map(|(carpeta, m)| {
                m?.get(ruta)
                    .filter(|a| a.modo != "120000" && a.sha256 == sha)?;
                leer(carpeta, sha)
            })
        });
        let mut v = contraste(
            original.as_deref(),
            actual.as_deref(),
            esperada.is_none(),
            elegido.is_none(),
        );
        v["ruta"] = json!(ruta);
        v["destino"] = json!(self.nombre());
        Ok(v)
    }
}

fn contraste(a: Option<&str>, b: Option<&str>, sin_a: bool, sin_b: bool) -> Value {
    if (a.is_none() && !sin_a) || (b.is_none() && !sin_b) {
        let estado = |texto: Option<&str>, ausente| {
            if ausente {
                "ausente"
            } else if texto.is_none() {
                "no_disponible"
            } else {
                "sin_comparacion"
            }
        };
        return json!({"distinto":null,"probado":{"estado":estado(a,sin_a)},"elegido":{"estado":estado(b,sin_b)}});
    }
    if a == b {
        let estado = if sin_a { "ausente" } else { "igual" };
        return json!({"distinto":false,"probado":{"estado":estado},"elegido":{"estado":estado}});
    }
    let mut antes = a.unwrap_or_default().split_inclusive('\n');
    let mut despues = b.unwrap_or_default().split_inclusive('\n');
    let mut linea = 1;
    let (izq, der) = loop {
        let par = (antes.next(), despues.next());
        if par.0 != par.1 || par.0.is_none() {
            break par;
        }
        linea += 1;
    };
    let comun = izq
        .unwrap_or_default()
        .chars()
        .zip(der.unwrap_or_default().chars())
        .take_while(|(a, b)| a == b)
        .count();
    json!({"distinto":true,"probado":muestra(izq,sin_a,linea,comun),"elegido":muestra(der,sin_b,linea,comun)})
}

fn muestra(raw: Option<&str>, ausente: bool, linea: usize, comun: usize) -> Value {
    if ausente {
        return json!({"estado":"ausente"});
    }
    let Some(raw) = raw else {
        return json!({"estado":"fin"});
    };
    let (texto, fin) = if let Some(t) = raw.strip_suffix("\r\n") {
        (t, "CRLF")
    } else if let Some(t) = raw.strip_suffix('\n') {
        (t, "LF")
    } else {
        (raw, "sin salto")
    };
    let inicio = comun.saturating_sub(90);
    let mut chars = texto.chars().skip(inicio);
    let recorte = chars.by_ref().take(240).collect::<String>();
    json!({"estado":"disponible","linea":linea,"texto":recorte,"fin":fin,"omitido_antes":inicio,"continua":chars.next().is_some()})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn localiza_el_primer_cambio_incluso_al_final_de_una_linea_larga() {
        let prefijo = format!("Primero\n{}", "á".repeat(2000));
        let a = prefijo.clone() + "🟢\n";
        let b = prefijo + "🟠\n";
        let f = contraste(Some(&a), Some(&b), false, false);
        assert_eq!(f["probado"]["linea"], 2);
        assert_eq!(f["elegido"]["omitido_antes"], 1910);
        assert!(f["probado"]["texto"].as_str().unwrap().ends_with('🟢'));
        assert!(f["elegido"]["texto"].as_str().unwrap().ends_with('🟠'));
    }
    #[test]
    fn distingue_salto_de_linea_fin_del_texto_y_archivo_ausente() {
        let v = contraste(Some("Hola\r\n"), Some("Hola\n"), false, false);
        assert_eq!(v["probado"]["fin"], "CRLF");
        assert_eq!(v["elegido"]["fin"], "LF");
        let v = contraste(Some("abc\n"), Some("abc\nd"), false, false);
        assert_eq!(v["probado"]["estado"], "fin");
        assert_eq!(v["elegido"]["linea"], 2);
        let v = contraste(None, Some(""), true, false);
        assert_eq!(v["probado"]["estado"], "ausente");
        assert_eq!(v["distinto"], true);
    }
}
