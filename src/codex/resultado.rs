// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Las pruebas, los bytes actuales y la última comparación del mapa son
//! observaciones diferentes. El texto visible no otorga ningún permiso.
use super::*;
use crate::documentos::Recibo;
use std::path::Path;

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Comparacion {
    antes: String,
    despues: String,
    estado: Estado,
    resumen: String,
    rutas: Vec<String>,
    acciones: Vec<String>,
    parcial: bool,
}
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Estado {
    Pendiente,
    Recorrido,
    Codigo,
    SinDiferencias,
}

pub(super) fn comparar(v: &Vista) -> Option<&Comparacion> {
    v.comparacion_mapa.as_ref().filter(|m| {
        m.despues == v.version_fuentes
            && !m.antes.is_empty()
            && m.acciones.len() <= 24
            && m.rutas.len() <= 64
            && m.resumen.len() < 256
    })
}
fn recorrido(v: &Vista, r: &Recibo, dir: Option<&Path>, coincide: bool) -> Value {
    let pendiente = json!({"estado":"pendiente","resumen":v.idioma.mensaje("Sin comparación del recorrido para esta entrega.")});
    let Some(m) = comparar(v) else {
        return pendiente;
    };
    let Some(dir) = dir.filter(|_| coincide && !m.parcial && m.estado != Estado::Pendiente) else {
        return pendiente;
    };
    let Ok(base) = crate::ejecuciones::leer::<crate::mapa::Actualizacion>(&dir.join("mapa.json"))
    else {
        return pendiente;
    };
    if base.version != m.antes
        || base.documento != v.documento.id
        || base.rama != r.probado.rama
        || base.rama != v.rama
        || m.antes == m.despues
        || r.fuentes_aplicadas.is_empty()
        || !r
            .fuentes_aplicadas
            .keys()
            .all(|ruta| m.rutas.contains(ruta))
    {
        return pendiente;
    }
    json!({"estado":m.estado,"resumen":m.resumen,"acciones":m.acciones,"alcance":v.idioma.mensaje("Comparación del mapa completo. No prueba por sí sola qué causó el cambio.")})
}

pub(super) fn para_persona(v: &Vista, r: &Recibo, dir: Option<&Path>, informe: &Value) -> Value {
    let copia = &informe["destinos"]["carpeta"]["estado"];
    let verificacion = if r.criterios.iter().any(|k| k.estado == "falló") {
        "falló"
    } else if r.estado == "comprobado"
        && !r.criterios.is_empty()
        && r.criterios.iter().all(|k| k.estado == "pasó")
    {
        "pasó"
    } else {
        "pendiente"
    };
    let vigencia = v
        .documento
        .contratos
        .iter()
        .find(|c| c.id == r.contrato)
        .and_then(|c| c.vigente())
        == Some(r.revision);
    let texto = match verificacion {
        "falló" => "Falló al menos una comprobación del intento.",
        "pasó" => "Pasaron las comprobaciones del intento.",
        _ => "Quedan comprobaciones pendientes.",
    };
    let actual = if !vigencia {
        "La revisión ya no está vigente."
    } else if copia == "coincide" {
        "Tu carpeta coincide con la copia probada."
    } else if copia == "difiere" {
        "Tu carpeta cambió después. El resultado es histórico."
    } else {
        "Falta contrastar la copia actual."
    };
    json!({"verificacion":verificacion,"copia":copia,"vigente":vigencia,
       "archivos":r.fuentes_aplicadas.keys().take(24).collect::<Vec<_>>(),"total_archivos":r.fuentes_aplicadas.len(),
       "resumen":format!("{} {}",v.idioma.mensaje(texto),v.idioma.mensaje(actual)),
       "recorrido":recorrido(v,r,dir,copia=="coincide")})
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn el_recorrido_corresponde_a_esa_base_esas_rutas_y_ese_dibujo() {
        let mut v: Vista = serde_json::from_value(json!({
            "sesion":"s","version":"v","nombre":"p.filum","rama":"main",
            "documento":{"formato":4,"id":"d","pasos":[],"conexiones":[]},
            "version_fuentes":"h2","comparacion_mapa":{
                "antes":"h1","despues":"h2","estado":"codigo","resumen":"Sólo código",
                "acciones":[],"rutas":["uno","dos"],"parcial":false
            }
        }))
        .unwrap();
        let mut r: Recibo = serde_json::from_value(json!({
            "intento":"i","contrato":"a","revision":1,"sello":"x",
            "partida":{"rama":"main"},"probado":{"rama":"main"},
            "estado":"comprobado","criterios":[],"artefactos":{},
            "fuentes_aplicadas":{"uno":"h","dos":null}
        }))
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let verificar =
            |v: &Vista, r: &Recibo| recorrido(v, r, Some(dir.path()), true)["estado"].clone();
        assert_eq!(verificar(&v, &r), "pendiente");
        std::fs::write(
            dir.path().join("mapa.json"),
            json!({
                "archivo":"p.filum","documento":"d","trabajo":"m","version":"h1","rama":"main"
            })
            .to_string(),
        )
        .unwrap();
        assert_eq!(verificar(&v, &r), "codigo");
        assert_eq!(
            recorrido(&v, &r, Some(dir.path()), false)["estado"],
            "pendiente"
        );
        let m = v.comparacion_mapa.as_mut().unwrap();
        m.estado = Estado::Recorrido;
        m.acciones.push("id".into());
        assert_eq!(verificar(&v, &r), "recorrido");
        for (k, x) in [
            ("antes", json!("otra")),
            ("despues", json!("otra")),
            ("parcial", json!(true)),
            ("rutas", json!(["uno"])),
        ] {
            let mut v = v.clone();
            let mut obj = serde_json::to_value(&v.comparacion_mapa).unwrap();
            obj[k] = x;
            v.comparacion_mapa = Some(serde_json::from_value(obj).unwrap());
            assert_eq!(verificar(&v, &r), "pendiente", "{k}");
        }
        r.probado.rama = "otra".into();
        assert_eq!(verificar(&v, &r), "pendiente");
        r.probado.rama = "main".into();
        v.documento.id = "otro".into();
        assert_eq!(verificar(&v, &r), "pendiente");
    }
}
