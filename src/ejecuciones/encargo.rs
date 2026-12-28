use super::*;

const GUIA: &str = include_str!("../../.agents/skills/filum-ejecutar/references/intento.md");
const CONSUMIDORES: &str =
    include_str!("../../.agents/skills/filum-ejecutar/references/consumidores.md");
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Canal {
    Mcp,
    Captura,
    Fragmentos,
}

impl Canal {
    fn instrucciones(
        self,
        idioma: crate::idioma::Idioma,
    ) -> (&'static str, &'static str, &'static [&'static str]) {
        match self {
            Self::Mcp => (
                idioma.texto("Lee hasta 200 líneas con leer_fuente_intento, la solicitud original, intento, ruta y sha256.", "Use leer_fuente_intento with the original request, attempt, path and sha256 for up to 200 lines."),
                idioma.texto("Usa entregar_parche una vez con la solicitud y el intento. Recupera el recibo con consultar_ejecucion.", "Use entregar_parche once with the request and attempt. Retrieve the receipt with consultar_ejecucion."),
                &["leer_fuente_intento","entregar_parche","consultar_ejecucion"],
            ),
            Self::Captura => (
                idioma.texto("Lee archivos de la captura en la carpeta actual. No escribas archivos ni salgas de esa carpeta.", "Read the snapshot in the current directory. Never write files or leave that directory."),
                idioma.texto("Devuelve únicamente el objeto JSON del esquema de salida.", "Return only the JSON object required by the output schema."),
                &[],
            ),
            Self::Fragmentos => (
                idioma.texto("Si falta texto, solicita con leer hasta 200 líneas por ruta y sha256 del índice.", "If text is missing, request up to 200 lines with leer, the indexed path and sha256."),
                idioma.texto("Devuelve sólo el objeto JSON del esquema al terminar.", "Return only the JSON object required by the schema when finished."),
                &["leer"],
            ),
        }
    }
}

pub(super) fn fijar(
    dir: &Path,
    intento: &Intento,
    revision: &Revision,
    permisos: &crate::agentes::contexto::Permisos,
    archivos: &[serde_json::Value],
    idioma: crate::idioma::Idioma,
) -> Result<(), Error> {
    let guia = idioma.texto(
        GUIA,
        include_str!("../../.agents/skills/filum-ejecutar/references/attempt.en.md"),
    );
    let consumidores = idioma.texto(
        CONSUMIDORES,
        include_str!("../../.agents/skills/filum-ejecutar/references/consumers.en.md"),
    );
    let canal = intento
        .perfil
        .as_ref()
        .ok_or_else(|| entrada("Falta el canal de ejecución."))?
        .canal();
    let (lecturas, entrega, herramientas) = canal.instrucciones(idioma);
    let reglas = idioma.texto(
        "Filum verificó la aprobación y el sello. En cambios usa ruta relativa, antes literal único y despues. Para crear usa antes null. Para borrar usa antes completo y despues null. Para líneas repetidas usa tramo con intento, sha256, desde y hasta inclusivos desde 1, antes null y líneas completas con su final. No mezcles formatos por ruta. Usa tramo null en los demás casos. Devuelve pregunta con cambios vacíos o cambios con pregunta null.",
        "Filum verified approval and seal. In cambios use a relative ruta, unique literal antes and replacement despues. To create use antes null. To delete include the entire original in antes and set despues null. For repeated lines use tramo with intento, sha256, inclusive 1-based desde and hasta, antes null and full lines including line endings. Use one format per path. Otherwise use tramo null. Return pregunta with empty cambios or cambios with pregunta null."
    );
    let formato = format!("{reglas} {entrega}");
    let huella = sha(&serde_json::to_vec(&(guia, consumidores, &formato)).unwrap());
    let limites = match canal {
        Canal::Captura => serde_json::json!({"entregas":1}),
        _ => serde_json::json!({"lineas":200,"bytes":32768,"entregas":1}),
    };
    escribir(&dir.join("consumidores.md"), consumidores.as_bytes())?;
    let fuentes = crate::agentes::contexto::indice(archivos, permisos);
    let mut encargo = serde_json::json!({
        "idioma": idioma, "instruccion_idioma": idioma.instruccion(),
        "intento": intento.id, "documento": intento.documento, "contrato": intento.contrato,
        "aprobacion": {"estado":"aprobada", "revision": revision.numero, "sello_verificado": intento.sello},
        "revision": revision, "destino": intento.destino, "guia": guia,
        "permisos":permisos, "operacion":"ejecutar",
        "fuentes":fuentes.iter().take(256).collect::<std::collections::BTreeMap<_,_>>(),
        "total_fuentes": fuentes.len(),
        "canal": canal, "herramientas": herramientas, "limites": limites, "lecturas": lecturas,
        "guia_sha256": huella, "formato": formato, "consumidores": consumidores,
        "procedimientos": leer::<verificacion::Pruebas>(&dir.join("procedimientos.json"))?,
    });
    encargo["modo"] = serde_json::json!(intento.modo);
    if intento.modo == Modo::Directo {
        encargo["diagnosticos"] = serde_json::json!(
            idioma.texto("Filum realizará el cambio en la carpeta real y ejecutará las pruebas acordadas. Puedes pedir hasta seis comprobaciones adicionales sobre fuentes que modifiques. Devuelve comandos como una lista de objetos con accion (sintaxis_js, sintaxis_python o revisar_diff) y ruta. Para omitirlas usa una lista vacía.", "Filum will apply changes to the working directory and run the agreed checks. You can request up to six more checks on files you change. Return comandos as a list of objects with accion (sintaxis_js, sintaxis_python or revisar_diff) and ruta. Use an empty list to skip them.")
        );
    }
    json(&dir.join("encargo.json"), &encargo)
}

pub(crate) fn recuperar(dir: &Path) -> Result<Option<serde_json::Value>, Error> {
    if !dir.join("encargo.json").exists() {
        return Ok(None);
    }
    leer(&dir.join("encargo.json")).map(Some)
}
