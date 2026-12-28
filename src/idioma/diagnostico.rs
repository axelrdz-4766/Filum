// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Sólo para mensajes del motor. Se conserva el texto que se interpoló en
//! origen, incluidas rutas, valores citados y códigos de vinculación.
use super::{Idioma, MENSAJES};
use std::sync::LazyLock;

tokio::task_local! {
    pub(crate) static SOLICITUD: Idioma;
}

pub(crate) fn actual() -> Idioma {
    SOLICITUD.try_with(|i| *i).unwrap_or_default()
}

struct Plantilla {
    es: Vec<&'static str>,
    en: Vec<&'static str>,
}

fn partes(texto: &str) -> (Vec<&str>, Vec<&str>) {
    let mut letras = Vec::new();
    let mut campos = Vec::new();
    let mut inicio = 0;
    for (pos, _) in texto.match_indices('{') {
        let Some((campo, _)) = texto[pos + 1..].split_once('}') else {
            break;
        };
        let nombre = campo.strip_suffix(":?").unwrap_or(campo);
        if !nombre.bytes().all(|c| c.is_ascii_lowercase() || c == b'_') {
            continue;
        }
        letras.push(&texto[inicio..pos]);
        campos.push(campo);
        inicio = pos + campo.len() + 2;
    }
    letras.push(&texto[inicio..]);
    (letras, campos)
}

static PLANTILLAS: LazyLock<Vec<Plantilla>> = LazyLock::new(|| {
    let mut lista = Vec::new();
    for (clave, valor) in MENSAJES.iter() {
        let (es, claves) = partes(clave);
        if claves.is_empty() {
            continue;
        }
        let (en, traducidas) = partes(valor);
        if claves == traducidas {
            lista.push(Plantilla { es, en });
        }
    }
    // En "Acción {id}: {m}" importa reconocer los dos campos antes de
    // intentar el patrón más corto "Acción {id}".
    lista.sort_by_key(|p| std::cmp::Reverse(p.es.iter().map(|s| s.len()).sum::<usize>()));
    lista
});

impl Plantilla {
    fn aplicar(&self, texto: &str) -> Option<String> {
        let mut resto = texto.strip_prefix(self.es[0])?;
        let ultimo = self.es.len() - 1;
        resto = resto.strip_suffix(self.es[ultimo])?;
        let mut salida = String::from(self.en[0]);
        for i in 1..ultimo {
            let (captura, despues) = resto.split_once(self.es[i])?;
            salida.push_str(captura);
            salida.push_str(self.en[i]);
            resto = despues;
        }
        salida.push_str(resto);
        salida.push_str(self.en[ultimo]);
        Some(salida)
    }
}

impl Idioma {
    /// Sólo para avisos generados por Filum. Conserva rutas y argumentos.
    pub fn diagnostico(self, original: &str) -> String {
        if self == Self::Es {
            return original.to_owned();
        }
        if let Some(texto) = MENSAJES.get(original) {
            return texto.clone();
        }
        PLANTILLAS
            .iter()
            .find_map(|p| p.aplicar(original))
            .unwrap_or_else(|| original.to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn todos_los_mensajes_conservan_los_campos_y_su_orden() {
        for (es, en) in MENSAJES.iter() {
            assert!(!en.trim().is_empty());
            let (origen, a) = partes(es);
            let (destino, b) = partes(en);
            assert_eq!(a, b, "{es}");
            let valor = "acción/💡-{{ruta}}.ts";
            let mensaje = origen.join(valor);
            assert_eq!(
                Idioma::En.diagnostico(&mensaje),
                destino.join(valor),
                "{es}"
            );
            assert_eq!(Idioma::Es.diagnostico(&mensaje), mensaje);
        }
    }
    #[test]
    fn los_datos_del_usuario_y_del_proveedor_no_se_reescriben() {
        for valor in [
            "Mi prueba escribió «Acción desconocida.»",
            "Git no pudo ejecutar",
            "archivo «índice»\n\0",
        ] {
            assert_eq!(Idioma::En.diagnostico(valor), valor);
        }
    }

    #[tokio::test]
    async fn la_recuperacion_no_depende_del_texto() {
        use crate::registro::Error;
        use axum::response::IntoResponse;
        for idioma in [Idioma::En, Idioma::Es] {
            SOLICITUD
                .scope(idioma, async {
                    let aviso = Error::Conflicto("Reenvía el índice.".into()).into_response();
                    assert!(!aviso.headers().contains_key("x-filum-recuperar"));
                    for (error, accion) in [
                        (Error::ReenviarIndice, "indice"),
                        (Error::ReleerContexto("Otra descripción."), "contexto"),
                    ] {
                        let respuesta = error.into_response();
                        assert_eq!(respuesta.status(), 409);
                        assert_eq!(respuesta.headers()["x-filum-recuperar"], accion);
                    }
                    let contraste = "5".repeat(64);
                    let respuesta = Error::RevisarFuentes {
                        rutas: "src/decisión.rs".into(),
                        contraste: contraste.clone(),
                    }
                    .into_response();
                    assert_eq!(respuesta.status(), 409);
                    assert_eq!(respuesta.headers()["x-filum-comparacion"], contraste);
                    let bytes = axum::body::to_bytes(respuesta.into_body(), 1000)
                        .await
                        .unwrap();
                    let texto = std::str::from_utf8(&bytes).unwrap();
                    assert!(texto.contains("src/decisión.rs"));
                    assert!(
                        texto.starts_with(idioma.texto("Revisa las fuentes", "Review the sources"))
                    );
                    assert!(texto.ends_with(&contraste));
                })
                .await;
        }
    }
}
