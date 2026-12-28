//! Una sugerencia de criterio lleva su propia comprobación. Los IDs sólo se
//! asignan después de decidir cuáles son los criterios del acuerdo.
use super::Value;
use crate::{
    contratos::{Contenido, Origen},
    experiencia::Impacto,
    inventario::huella_puntual,
    procedencia::{self, Base},
    registro::Error,
};
use schemars::{JsonSchema, schema_for};
use serde::Deserialize;
use std::path::{Path, PathBuf};

/// Una ruta escrita en el pizarrón todavía no identifica la versión que lee
/// Codex. Solo se incorpora al primer borrador, conservando las citas previas.
pub(super) struct Lectura {
    pub original: Origen,
    pub observada: Origen,
    pub base: Base,
    pub repo: PathBuf,
}

impl Lectura {
    pub fn capturar(repo: &Path, origen: &Origen) -> Result<Option<Self>, Error> {
        let [cita] = origen.fuentes.as_slice() else {
            return Ok(None);
        };
        if (origen.nivel != "pizarra" && !origen.nivel.starts_with("manual:"))
            || cita.huella.is_some()
            || cita.simbolo.is_some()
            || cita.linea.is_some()
        {
            return Ok(None);
        }
        let base = procedencia::base(repo)?;
        let mut observada = origen.clone();
        let fuente = &mut observada.fuentes[0];
        fuente.ruta = fuente.ruta.trim_start_matches("./").into();
        fuente.huella = huella_puntual(repo, &fuente.ruta)?;
        if fuente.huella.is_none() {
            return Err(Error::Entrada("No encuentro la referencia del paso entre los archivos del proyecto. Revisa la ruta o quítala antes de preparar el cambio.".into()));
        }
        Ok(Some(Self {
            original: origen.clone(),
            observada,
            base,
            repo: repo.to_path_buf(),
        }))
    }
    pub fn comprobar(&self) -> Result<(), Error> {
        let cita = &self.observada.fuentes[0];
        if self.base != procedencia::base(&self.repo)?
            || cita.huella != huella_puntual(&self.repo, &cita.ruta)?
        {
            return Err(Error::Conflicto("La fuente o la rama cambió mientras se preparaba el cambio. Tu petición sigue aquí. Vuelve a prepararla.".into()));
        }
        Ok(())
    }
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Criterio {
    #[serde(default)]
    escenario: Option<crate::escenarios::Escenario>,
    #[serde(default)]
    #[schemars(!default)]
    salida_id: String,
    texto: String,
    procedimiento: Vec<String>,
    #[serde(default)]
    #[schemars(!default)]
    entradas: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Preparacion {
    fase: String,
    etapa: String,
    conservar: String,
    criterios: Vec<Criterio>,
    preguntas: Vec<String>,
    impacto: Vec<Impacto>,
}

// Un agente puede justificar un mismo archivo desde varios criterios. Sólo
// reunir filas de la misma ruta y uso antes de presentar el borrador.
fn reunir_razones(filas: Vec<Impacto>) -> Result<Vec<Impacto>, Error> {
    let mut unicas = Vec::<Impacto>::new();
    let mut indices = std::collections::HashMap::<String, usize>::new();
    for fila in filas {
        if let Some(&n) = indices.get(&fila.ruta) {
            let anterior = &mut unicas[n];
            if anterior.uso != fila.uso || fila.razon.trim().is_empty() {
                return Err(Error::Entrada(
                    "El agente propone usos incompatibles o sin justificar para un mismo archivo. Revisa el alcance antes de continuar.".into(),
                ));
            }
            if anterior.razon != fila.razon {
                anterior.razon.push('\n');
                anterior.razon.push_str(&fila.razon);
            }
        } else {
            indices.insert(fila.ruta.clone(), unicas.len());
            unicas.push(fila);
        }
    }
    crate::experiencia::impacto(&unicas)?;
    Ok(unicas)
}

impl Preparacion {
    fn incorporar(self, c: &mut Contenido) -> Result<(), Error> {
        // Un programa con espacios debe identificarse por su ruta. Nunca
        // convertir una orden pegada en texto en una invocación de shell.
        if let Some(n) = self.criterios.iter().position(|k| {
            k.procedimiento.first().is_some_and(|programa| {
                programa.contains(char::is_whitespace)
                    && (!programa.contains(['/', '\\'])
                        || programa
                            .split_whitespace()
                            .skip(1)
                            .any(|p| p.starts_with('-')))
            })
        }) {
            return Err(Error::Entrada(format!(
                "La comprobación {} mezcla el programa y sus argumentos. Pide una prueba por criterio y separa cada argumento. Se conserva tu petición.",
                n + 1
            )));
        }
        if self.criterios.iter().any(|k| {
            k.texto.trim().is_empty()
                || k.procedimiento.first().is_some_and(|s| s.trim().is_empty())
                || k.procedimiento.iter().any(|s| s.contains('\0'))
        }) {
            return Err(Error::Entrada("Hay una condición o un comando vacío. Tu petición sigue aquí. Puedes editarla o volver a prepararla.".into()));
        }
        if !c.acotado {
            c.impacto = reunir_razones(self.impacto)?;
        }
        if c.fase.trim().is_empty() {
            c.fase = self.fase;
        }
        if c.etapa.trim().is_empty() {
            c.etapa = self.etapa;
        }
        if c.conservar.trim().is_empty() {
            c.conservar = self.conservar;
        }
        if c.criterios.iter().all(|s| s.trim().is_empty()) {
            c.criterios = self.criterios.iter().map(|k| k.texto.clone()).collect();
            c.procedimientos.clear();
            c.escenarios.clear();
            c.entradas.clear();
        }
        // Conservar el vínculo de cada prueba y sus insumos aunque otra fila quede vacía.
        if c.criterios
            .iter()
            .eq(self.criterios.iter().map(|k| &k.texto))
        {
            for (n, k) in self.criterios.into_iter().enumerate() {
                let id = format!("K{}", n + 1);
                if c.procedimientos
                    .get(&id)
                    .is_some_and(|valor| valor != &k.procedimiento)
                {
                    continue;
                }
                if let Some(e) = k.escenario {
                    c.escenarios.entry(id.clone()).or_insert(e);
                }
                if k.procedimiento.is_empty() {
                    continue;
                }
                c.procedimientos
                    .entry(id.clone())
                    .or_insert(k.procedimiento);
                if !k.entradas.is_empty() {
                    c.entradas.entry(id).or_insert(k.entradas);
                }
            }
        }
        crate::ejecuciones::entradas::validar(&c.entradas, &c.criterios)?;
        for pregunta in self.preguntas {
            if !pregunta.trim().is_empty() && !c.preguntas.contains(&pregunta) {
                c.preguntas.push(pregunta);
            }
        }
        if c.fase.trim().is_empty()
            || c.etapa.trim().is_empty()
            || c.criterios.iter().all(|s| s.trim().is_empty())
        {
            return Err(Error::Entrada(
                "El agente dejó incompleto el acuerdo. Vuelve a prepararlo.".into(),
            ));
        }
        Ok(())
    }
}

pub(super) fn completar(
    repo: &std::path::Path,
    contexto: &Value,
    contenido: &mut Contenido,
    conexiones: &crate::agentes::Conexiones,
) -> Result<(), Error> {
    let idioma = conexiones.idioma;
    let guia = idioma.texto(
        include_str!("../../.agents/skills/filum-especificar/SKILL.md"),
        include_str!("../../.agents/skills/filum-especificar/en.md"),
    );
    let instrucciones = idioma.texto(
        r#"Prepara un borrador en solo lectura. La persona revisará el acuerdo antes de ejecutar.
El recorrido es una simulación. Sus visitas son el camino actual. La referencia opcional es la alternativa anterior y solo aporta contraste.
En un ciclo distingue la salida elegida de las opciones posibles. Una vuelta sin salida dibujada no prueba un fallo en el programa. Si el cambio afecta al ciclo, comprueba qué altera cada vuelta y cómo se sale.
La selección ubica el origen. Sigue el efecto en las fuentes y los consumidores. Una propuesta visual describe intención futura.
Respeta lo que escribió la persona. Para un cambio amplio acota la primera entrega y explica qué quedará pendiente. Pregunta solo por decisiones de comportamiento imprescindibles.

Usa el esquema de respuesta de la pizarra.
- Escribe fase y etapa como nombres de trabajo. Separa lo que cambia de lo que se conserva.
- En escenario.solicitado conserva la entrada, unidad y resultado que pidió la persona. En probado registra solamente lo que verifica la prueba existente o null. Copia el nombre exacto del test en caso e indica qué observas en evidencia. Si no hay prueba deja ambos textos vacíos. Si no hay ejemplo usa escenario null.
- En criterios devuelve una fila por comportamiento. Si hay un cambio y un comportamiento que conservar con pruebas independientes, crea dos filas en ese orden. Cada fila contiene un solo resultado observable y su propia prueba. En texto usa el lenguaje del dibujo y deja fuera comandos y nombres de archivos. Filum asignará los números. Evita anunciar que una prueba ha pasado.
- En preguntas usa [] si la petición ya resuelve las decisiones de producto. Una condición del programa y un comportamiento que la persona ya pidió conservar son criterios.
- En salida_id copia el ID de conexión de origen.salidas solo si el criterio comprueba ese desenlace. En otro caso usa una cadena vacía.
- Si la petición incluye un ejemplo preciso y el programa ya recibe JSON por la entrada estándar y devuelve JSON, puedes proponer ["filum:ejemplo","ruta.py"] o una ruta JS en el alcance. Usa el mismo ejemplo en solicitado y probado, con entrada y resultado como cadenas JSON. Describe el caso y qué se compara. Filum lo revisará con la persona y comparará la salida fuera del programa. No inventes una interfaz ni deduzcas datos ausentes.
- En procedimiento pon únicamente el ejecutable como primer elemento y cada argumento por separado. Por ejemplo, para «programa comprobar archivo» devuelve ["programa","comprobar","archivo"]. Nunca juntes varias órdenes. Usa sólo la prueba real de ese criterio. Si no hay una comprobación fiable usa una lista vacía. No modifiques la prueba.
- En entradas incluye únicamente rutas relativas de archivos generados que la prueba lea de forma directa, hasta ocho por criterio en dist/, out/, build/, target/, generated/ o generados/. Sin secretos. Si no encontraste una dependencia así, devuelve [].
- En impacto incluye una sola fila por ruta relativa con uso crear (nuevo), modificar (existente), consultar (dependencia) o comprobar (prueba) y una razon concreta. Para solo_comprobar usa únicamente lectura. En un proyecto vacío propone rutas nuevas, nunca el archivo .filum. Reserva nombres técnicos para el impacto y las comprobaciones."#,
        r#"Prepare a read-only draft for human review before execution.
The walkthrough is a simulation. Its visits are the current path. The optional reference is an earlier alternative for comparison.
In a loop, distinguish the chosen exit from other options. A missing exit in a diagram is insufficient evidence of a program defect. For a loop change, check what changes on each pass and how it ends.
The selection identifies the origin. Follow the effect to the sources and consumers. A visual proposal describes future intent.
Respect the person's wording. For a broad change scope the first delivery and explain what remains. Ask only essential questions about behavior.

Use the board's response schema.
- For each criterion, escenario records exactly the requested input (entrada), unit (unidad) and expected result (resultado) in solicitado. In probado describe only the example a real test checks, or null. Copy its exact test name into caso and state what is observed in evidencia, or leave both empty. Never substitute a different unit. If there is no example use escenario null.
- Give fase and etapa short names describing the work. Separate what changes from what stays the same.
- In criterios return one row per behavior. For an independently testable change and behavior to preserve, make two rows in that order. Each row contains one observable result and a check of its own. Write texto in the language of the board and keep commands and file names out. Filum assigns numbers. Do not claim tests passed.
- In preguntas return [] if the request settles the product decisions. Turn program conditions and explicitly requested preservation into criteria.
- In salida_id copy the connection ID from origen.salidas only when this criterion checks that outcome. Otherwise return an empty string.
- If the user gave an exact example and an in-scope program already takes JSON on stdin and returns JSON, you can propose ["filum:ejemplo","path.py"] or a JS path. Use identical solicitado and probado with JSON strings in entrada and resultado. Name the case and the observed effect. Filum will ask the person to review and will compare outside the program. Do not assume missing inputs or invent an interface.
- In procedimiento start with the executable, then add each argument separately, for example ["program","check","file"]. Never chain commands. Use only the real check for that criterion. If a reliable check is unavailable, return an empty list. Leave the check untouched.
- In entradas include only relative paths of generated files read directly by the test, up to eight per criterion under dist/, out/, build/, target/, generated/ or generados/. Exclude secrets. If none are needed, return [].
- In impacto include one row per relative path with uso crear (new), modificar (existing), consultar (dependency) or comprobar (test) and a specific razon. For solo_comprobar use read access only. In an empty project propose new files, never the .filum file. Keep technical names in impacto and the checks."#,
    );
    let prompt = format!(
        "{guia}\n\n{instrucciones}\n{}\n{contexto}",
        idioma.instruccion()
    );
    let archivo = tempfile::NamedTempFile::new()?;
    // En el canal estructurado las claves se envían siempre. Las opciones
    // pueden recibir null. El lector también acepta adaptadores anteriores.
    let mut esquema = serde_json::json!(schema_for!(Preparacion));
    for nombre in ["Criterio", "Escenario"] {
        let fila = &mut esquema["$defs"][nombre];
        if let Some(props) = fila["properties"].as_object() {
            fila["required"] = serde_json::json!(props.keys().collect::<Vec<_>>());
        }
    }
    serde_json::to_writer(archivo.as_file(), &esquema)
        .map_err(|_| Error::Archivo("No se pudo preparar el formato del acuerdo.".into()))?;
    let respuesta = conexiones
        .iniciar(crate::agentes::Operacion::Preparar, repo)?
        .invocar(crate::agentes::Peticion {
            lote: None,
            operacion: crate::agentes::Operacion::Preparar,
            carpeta: repo,
            texto: &prompt,
            esquema: Some(archivo.path()),
        })?;
    let preparacion=serde_json::from_str::<Preparacion>(&respuesta)
        .map_err(|_| {
            Error::Entrada(
                "La respuesta del agente no se pudo leer. Tu petición sigue aquí. Puedes volver a prepararla o crear un borrador manual.".into()
            )
        })?;
    if let Ok(o) = serde_json::from_value::<crate::contratos::Origen>(contexto["origen"].clone())
        && (contenido.criterios.iter().all(|s| s.trim().is_empty())
            || contenido
                .criterios
                .iter()
                .eq(preparacion.criterios.iter().map(|v| &v.texto)))
    {
        for (n, c) in preparacion.criterios.iter().enumerate() {
            if !c.salida_id.is_empty() && o.salidas.iter().any(|s| s.conexion == c.salida_id) {
                contenido
                    .ubicaciones
                    .entry(format!("K{}", n + 1))
                    .or_insert_with(|| crate::contratos::Ubicacion {
                        nivel: o.nivel.clone(),
                        elemento: o.elemento.clone(),
                        salida: Some(c.salida_id.clone()),
                    });
            }
        }
    }
    preparacion.incorporar(contenido)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::json;
    fn contenido() -> Contenido {
        serde_json::from_value(json!({"cambio":"Corregir la dirección","conservar":"La salida con datos","criterios":["A","B"],"procedimientos":{"K1":["original"]}})).unwrap()
    }
    fn preparacion() -> Value {
        json!({"fase":"Pedidos","etapa":"Envío","conservar":"Sobrescritura","criterios":[
        {"texto":"A","procedimiento":["ignorar"]},{"texto":"B","procedimiento":["segunda"]}],"impacto":[],"preguntas":[]})
    }
    #[test]
    fn la_segunda_comprobacion_no_ocupa_el_lugar_de_la_primera() {
        let mut c = contenido();
        c.criterios.clear();
        let mut p = preparacion();
        p["criterios"][0]["procedimiento"] = json!([]);
        serde_json::from_value::<Preparacion>(p)
            .unwrap()
            .incorporar(&mut c)
            .unwrap();
        assert!(!c.procedimientos.contains_key("K1"));
        assert_eq!(c.procedimientos["K2"], ["segunda"]);
        assert_eq!(c.conservar, "La salida con datos");
    }
    #[test]
    fn completar_solo_criterios_identicos_y_respetar_el_metodo_que_la_persona_eligio() {
        for invertir in [true, false] {
            let mut c = contenido();
            if invertir {
                c.criterios.reverse();
            }
            serde_json::from_value::<Preparacion>(preparacion())
                .unwrap()
                .incorporar(&mut c)
                .unwrap();
            assert_eq!(c.procedimientos["K1"], ["original"]);
            assert_eq!(c.procedimientos.contains_key("K2"), !invertir);
        }
    }
    #[test]
    fn las_entradas_no_se_traspasan_a_otro_procedimiento_o_a_otra_fila() {
        for invertir in [true, false] {
            let mut c = contenido();
            if invertir {
                c.criterios.reverse();
            }
            let mut p = preparacion();
            for k in p["criterios"].as_array_mut().unwrap() {
                k["entradas"] = json!(["dist/objetivo.txt"]);
            }
            serde_json::from_value::<Preparacion>(p)
                .unwrap()
                .incorporar(&mut c)
                .unwrap();
            assert!(!c.entradas.contains_key("K1"));
            assert_eq!(c.entradas.contains_key("K2"), !invertir);
        }
    }
    #[test]
    fn varias_razones_para_un_archivo_no_amplian_su_permiso() {
        let mut p = preparacion();
        p["impacto"] = json!([
            {"ruta":"caja.js","uso":"modificar","razon":"Texto de salida."},
            {"ruta":"control.js","uso":"comprobar","razon":"Lee la salida."},
            {"ruta":"caja.js","uso":"modificar","razon":"Conservar el cálculo."}
        ]);
        p["preguntas"] = json!(["¿Quién aprueba?"]);
        let aplicar = |p: Value| {
            let mut c = contenido();
            serde_json::from_value::<Preparacion>(p)
                .unwrap()
                .incorporar(&mut c)?;
            Ok::<_, Error>(c)
        };
        let c = aplicar(p.clone()).unwrap();
        assert_eq!(c.impacto.len(), 2);
        assert_eq!(
            c.impacto[0].razon,
            "Texto de salida.\nConservar el cálculo."
        );
        assert_eq!(c.impacto[1].ruta, "control.js");
        assert_eq!(c.preguntas, ["¿Quién aprueba?"]);
        p["impacto"][2]["uso"] = json!("revisar");
        assert!(aplicar(p.clone()).is_err());
        p["impacto"][2]["uso"] = json!("modificar");
        p["impacto"][2]["razon"] = json!(" ");
        assert!(aplicar(p).is_err());
    }
    #[test]
    fn una_orden_por_criterio_y_un_argumento_por_posicion() {
        let probar = |orden: Value| {
            let mut respuesta = preparacion();
            respuesta["criterios"][0]["procedimiento"] = orden;
            let mut propuesta = contenido();
            propuesta.criterios.clear();
            serde_json::from_value::<Preparacion>(respuesta)
                .unwrap()
                .incorporar(&mut propuesta)
        };
        assert!(probar(json!(["node --test caso.cjs", "node --test testigo.cjs"])).is_err());
        assert!(probar(json!(["node --test casos/uno.cjs"])).is_err());
        assert!(probar(json!(["/usr/bin/node --test archivo"])).is_err());
        assert!(probar(json!(["node", "--test", "pruebas/mi caso.cjs"])).is_ok());
        assert!(probar(json!(["./mis pruebas/comprobar", "mi caso"])).is_ok());
        assert!(probar(json!(["mis pruebas/comprobar"])).is_ok());
        assert!(probar(json!([])).is_ok());
    }
    #[test]
    fn sin_comandos_sueltos_ni_criterios_vacios() {
        let mut p = preparacion();
        p["procedimientos"] = json!({"K1":["otra"]});
        assert!(serde_json::from_value::<Preparacion>(p).is_err());
        let mut p = preparacion();
        p["criterios"][1]["texto"] = json!("  ");
        assert!(
            serde_json::from_value::<Preparacion>(p)
                .unwrap()
                .incorporar(&mut contenido())
                .is_err()
        );
    }
}
