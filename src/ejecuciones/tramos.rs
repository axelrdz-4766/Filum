//! Convierte referencias a líneas de una captura en sustituciones contra sus bytes originales.
use super::*;
use std::collections::BTreeMap;

pub(super) fn resolver(
    dir: &Path,
    intento: &str,
    cambios: &[Cambio],
) -> Result<Vec<Cambio>, Error> {
    let mut por_ruta: BTreeMap<&str, Vec<&Cambio>> = BTreeMap::new();
    for cambio in cambios {
        por_ruta.entry(&cambio.ruta).or_default().push(cambio);
    }
    let mut resultado = Vec::new();
    for (ruta, grupo) in por_ruta {
        if grupo.iter().all(|c| c.tramo.is_none()) {
            resultado.extend(grupo.into_iter().cloned());
            continue;
        }
        let base = fs::read_to_string(parches::camino(&dir.join("base"), ruta)?)?;
        let huella = sha(base.as_bytes());
        let mut limites: Vec<usize> = base
            .split_inclusive('\n')
            .scan(0, |pos, linea| {
                let inicio = *pos;
                *pos += linea.len();
                Some(inicio)
            })
            .collect();
        limites.push(base.len());
        let mut ediciones = Vec::new();
        for c in grupo {
            let t = c
                .tramo
                .as_ref()
                .ok_or_else(|| entrada("Usa un solo formato por archivo."))?;
            if t.intento != intento
                || t.sha256 != huella
                || t.desde == 0
                || t.desde > t.hasta
                || t.hasta >= limites.len()
            {
                return Err(entrada(&format!(
                    "Tramo inválido para la captura de {ruta}."
                )));
            }
            let (a, b) = (limites[t.desde - 1], limites[t.hasta]);
            if c.antes.as_deref().is_some_and(|s| s != &base[a..b]) {
                return Err(entrada("El texto anterior difiere del tramo."));
            }
            let reemplazo = c
                .despues
                .as_ref()
                .ok_or_else(|| entrada("Para retirar líneas usa un reemplazo vacío."))?;
            ediciones.push((a, b, reemplazo));
        }
        ediciones.sort_by_key(|e| e.0);
        let mut fin = 0;
        let mut nuevo = String::new();
        for (a, b, reemplazo) in ediciones {
            if a < fin {
                return Err(entrada(&format!("Hay tramos superpuestos en {ruta}.")));
            }
            nuevo.push_str(&base[fin..a]);
            nuevo.push_str(reemplazo);
            fin = b;
        }
        nuevo.push_str(&base[fin..]);
        resultado.push(Cambio {
            ruta: ruta.into(),
            antes: Some(base),
            despues: Some(nuevo),
            tramo: None,
        });
    }
    Ok(resultado)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valida_identidad_solapamiento_y_mezcla_antes_de_aplicar() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("base")).unwrap();
        let texto = "uno\ndos\ntres\n";
        fs::write(dir.path().join("base/a.txt"), texto).unwrap();
        let rango = |desde, hasta| Cambio {
            ruta: "a.txt".into(),
            antes: None,
            despues: Some("X\n".into()),
            tramo: Some(Tramo {
                intento: "i".into(),
                sha256: sha(texto.as_bytes()),
                desde,
                hasta,
            }),
        };
        assert!(resolver(dir.path(), "otro", &[rango(1, 1)]).is_err());
        assert!(resolver(dir.path(), "i", &[rango(1, 2), rango(2, 3)]).is_err());
        let mut antiguo = rango(1, 1);
        antiguo.tramo = None;
        assert!(resolver(dir.path(), "i", &[antiguo, rango(2, 2)]).is_err());
        let v = resolver(dir.path(), "i", &[rango(3, 3), rango(1, 1)]).unwrap();
        assert_eq!(v[0].despues.as_deref(), Some("X\ndos\nX\n"));
        assert_eq!(
            fs::read_to_string(dir.path().join("base/a.txt")).unwrap(),
            texto
        );
    }
}
