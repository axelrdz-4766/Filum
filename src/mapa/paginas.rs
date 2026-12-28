// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Codex puede recortar el centro de una única cadena JSON grande. Reservamos
//! el primer mensaje a los identificadores y al trabajo que toca ahora.
use super::*;
use crate::procedencia::sha;

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Pagina {
    pub lectura_id: String,
    pub seccion: String,
    pub numero: usize,
}

#[derive(Default)]
pub(super) struct Paginas(BTreeMap<String, Vec<String>>);

const BLOQUE: usize = 4600;
fn dividir(mut s: &str) -> Vec<String> {
    let mut partes = Vec::new();
    while !s.is_empty() {
        let mut fin = s.len().min(BLOQUE);
        while !s.is_char_boundary(fin) {
            fin -= 1
        }
        if fin < s.len()
            && let Some(pos) = s[..fin].rfind('\n')
            && pos > fin / 2
        {
            fin = pos + 1;
        }
        partes.push(s[..fin].to_owned());
        s = &s[fin..];
    }
    partes
}
fn trozo(lista: &[String], n: usize) -> Result<Value, Error> {
    let texto = n
        .checked_sub(1)
        .and_then(|i| lista.get(i))
        .ok_or_else(|| entrada("Página fuera de rango. Cuenta desde 1."))?;
    Ok(
        json!({"texto":texto,"numero":n,"total":lista.len(),"siguiente":(n<lista.len()).then(||n+1)}),
    )
}

impl Paginas {
    fn apartar(&mut self, k: &str, texto: &str) -> Value {
        let partes = dividir(texto);
        let indice = json!({"paginas":partes.len(),"sha256":sha(texto.as_bytes())});
        self.0.insert(k.to_owned(), partes);
        indice
    }

    pub fn separar(&mut self, lote: &mut Value) {
        let mut indice = json!({});
        let guia = Guia::del_lote(lote);
        indice["guia"] = self.apartar("guia", guia.instrucciones);
        indice["formato"] = self.apartar("formato", guia.formato);
        lote["consulta"] = guia.idioma.mensaje("Si no conservas sus SHA-256, lee guia y formato con mapear_repo({pagina:{lectura_id:lectura.id,seccion,numero:1}}) y sigue siguiente hasta null. Une texto en orden. Las demás secciones guardan datos JSON. Conserva los identificadores del lote. Para citar código usa leer_fuente_mapa.").into();
        if lote.to_string().len() > 6500 {
            // Estos datos son del mismo lote y deben poder recuperarse intactos.
            let mut detalles = objeto();
            for k in [
                "conexiones",
                "rutas",
                "recorridos_floorplan",
                "acciones",
                "responsabilidades",
                "fichas_previas",
                "fichas_sintesis",
                "relaciones_sintesis",
                "actualizacion",
                "entradas_pendientes",
                "agrupaciones_pendientes",
                "pendientes",
                "sintesis_pendiente",
                "ficha_pendiente",
                "archivos",
            ] {
                if let Some(v) = lote.get_mut(k)
                    && !v.is_null()
                {
                    detalles[k] = v.take();
                }
            }
            indice["detalles"] = self.apartar("detalles", &detalles.to_string());
        }
        if lote.to_string().len() > 6500 {
            let fuentes = lote["lectura"]["fuentes"].take();
            indice["fuentes"] = self.apartar("fuentes", &fuentes.to_string());
        }
        lote["secciones"] = indice;
    }
    pub fn obtener(&self, q: &Pagina) -> Result<Value, Error> {
        let partes = self
            .0
            .get(&q.seccion)
            .ok_or_else(|| entrada("Pide una sección del índice de este lote."))?;
        let mut r = trozo(partes, q.numero)?;
        r["seccion"] = json!(q.seccion);
        Ok(r)
    }
}

pub(super) fn acotar(mut r: Value, pagina: Option<usize>) -> Result<Value, Error> {
    if pagina.is_some() || r.to_string().len() > 6500 {
        let partes = dividir(r["texto"].as_str().unwrap_or_default());
        let mut parte = trozo(&partes, pagina.unwrap_or(1))?;
        r["texto"] = parte["texto"].take();
        r["pagina"] = parte;
        if let Some(m) = r["pagina"].as_object_mut() {
            m.remove("texto");
        }
        r["nota"]="Para completar estas líneas repite leer_fuente_mapa con los mismos argumentos y pagina igual a pagina.siguiente hasta null. Une texto en orden.".into();
    }
    Ok(r)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn reconstruye_datos_y_fuentes_grandes_sin_romper_unicode() {
        let fuentes = json!({"ruta":"🧪 漢字".repeat(5000)});
        let ficha = json!({"salidas":"áéíóú\n".repeat(5000)});
        let mut l = json!({"lote_id":"conservar","lectura":{"id":"prueba","fuentes":fuentes},"ficha_pendiente":ficha});
        let mut p = Paginas::default();
        p.separar(&mut l);
        assert_eq!(l["lote_id"], "conservar");
        assert!(l.to_string().len() < 7000);
        for (k, original) in [
            ("detalles", json!({"ficha_pendiente":ficha})),
            ("fuentes", fuentes),
        ] {
            let texto = p.0[k].concat();
            assert_eq!(serde_json::from_str::<Value>(&texto).unwrap(), original);
            assert_eq!(l["secciones"][k]["sha256"], sha(texto.as_bytes()));
        }
    }
}
