use crate::registro::{self, Error};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;
use std::process::{Output, Stdio};

const ADAPTADOR: &[(&str, &[u8])] = &[
    (
        "reconocer.mjs",
        include_bytes!("inventario/node/reconocer.mjs"),
    ),
    (
        "filum.mjs",
        include_bytes!("inventario/node/filum.mjs"),
    ),
    (
        "vendor/LICENSE",
        include_bytes!("inventario/node/vendor/LICENSE"),
    ),
    (
        "vendor/common.mjs",
        include_bytes!("inventario/node/vendor/common.mjs"),
    ),
    (
        "vendor/extract.mjs",
        include_bytes!("inventario/node/vendor/extract.mjs"),
    ),
    (
        "vendor/resolve.mjs",
        include_bytes!("inventario/node/vendor/resolve.mjs"),
    ),
    (
        "vendor/route-tables.mjs",
        include_bytes!("inventario/node/vendor/route-tables.mjs"),
    ),
    (
        "vendor/routes.mjs",
        include_bytes!("inventario/node/vendor/routes.mjs"),
    ),
];

fn git(repo: &Path, args: &[&str]) -> Result<Output, Error> {
    Ok(crate::plataforma::programa("git")
        .args(["--no-optional-locks", "-C"])
        .arg(repo)
        .args(args)
        .output()?)
}

fn git_ok(repo: &Path, args: &[&str]) -> Result<Vec<u8>, Error> {
    let salida = git(repo, args)?;
    if !salida.status.success() {
        return Err(Error::Entrada(format!("Git no pudo ejecutar {}.", args[0])));
    }
    Ok(salida.stdout)
}

fn commit(repo: &Path) -> Result<Option<String>, Error> {
    let salida = git(repo, &["rev-parse", "--verify", "--quiet", "HEAD"])?;
    if salida.status.code() == Some(1) {
        return Ok(None);
    }
    if !salida.status.success() {
        return Err(Error::Entrada(
            "Git no pudo identificar el commit actual.".into(),
        ));
    }
    Ok(Some(String::from_utf8_lossy(&salida.stdout).trim().into()))
}

fn base_git(datos: &[u8]) -> BTreeMap<&str, (&str, &str)> {
    datos
        .split(|b| *b == 0)
        .filter_map(|fila| {
            let (encabezado, ruta) = std::str::from_utf8(fila).ok()?.split_once('\t')?;
            let mut campos = encabezado.split_whitespace();
            let modo = campos.next()?;
            let tipo = campos.next()?;
            let huella = campos.next()?;
            (tipo == "blob").then_some((ruta, (modo, huella)))
        })
        .collect()
}

fn ejecutar_adaptador(entrada: &Value) -> Result<Value, Error> {
    let temporal = tempfile::tempdir()?;
    fs::create_dir(temporal.path().join("vendor"))?;
    for (ruta, bytes) in ADAPTADOR {
        fs::write(temporal.path().join(ruta), bytes)?;
    }
    let mut proceso = crate::agentes::sin_claves(&mut crate::plataforma::programa("node"))
        .arg(temporal.path().join("reconocer.mjs"))
        .current_dir(temporal.path())
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| match error.kind() {
            ErrorKind::NotFound => {
                Error::Entrada("Node es necesario para reconocer el proyecto.".into())
            }
            _ => error.into(),
        })?;
    let escritura = match proceso.stdin.take() {
        Some(mut canal) => serde_json::to_writer(&mut canal, entrada)
            .and_then(|()| canal.flush().map_err(serde_json::Error::io)),
        None => {
            return Err(Error::Archivo(
                "No se pudo iniciar la entrada del reconocedor.".into(),
            ));
        }
    };
    let salida = proceso.wait_with_output()?;
    if !salida.status.success() {
        return Err(Error::Archivo(
            "El reconocedor Floorplan no terminó el inventario.".into(),
        ));
    }
    escritura.map_err(|_| Error::Archivo("No se pudo enviar el inventario a Floorplan.".into()))?;
    serde_json::from_slice(&salida.stdout)
        .map_err(|_| Error::Archivo("El reconocedor devolvió un inventario ilegible.".into()))
}

pub fn rutas_permitidas(rutas: &[String]) -> Result<Vec<String>, Error> {
    serde_json::from_value(ejecutar_adaptador(&json!({"filtrar":rutas}))?)
        .map_err(|e| Error::Archivo(e.to_string()))
}

#[derive(Clone, serde::Deserialize, serde::Serialize)]
pub(crate) struct Dependencias {
    pub pistas: Vec<Importacion>,
    pub parcial: bool,
    #[serde(default)]
    pub aviso: String,
}

#[derive(Clone, serde::Deserialize, serde::Serialize)]
pub(crate) struct Importacion {
    desde: String,
    linea: Option<usize>,
    ruta: String,
}

/// Pistas de lectura de la copia actual. No forman parte del acuerdo ni del sello.
pub(crate) fn sugerir(
    repo: &Path,
    r: &crate::contratos::Revision,
    idioma: crate::idioma::Idioma,
) -> Option<Dependencias> {
    use crate::experiencia::Uso;
    let impacto = &r.contenido.impacto;
    let revisar = [Uso::Modificar, Uso::Revisar, Uso::Consultar]
        .iter()
        .flat_map(|uso| impacto.iter().filter(move |i| &i.uso == uso))
        .map(|i| &i.ruta)
        .collect::<Vec<_>>();
    if revisar.is_empty() {
        return None;
    }
    let conocidas = impacto.iter().map(|i| &i.ruta).collect::<Vec<_>>();
    let mut salida = git_ok(
        repo,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )
    .ok()
    .and_then(|lista| {
        let nombres = lista
            .split(|c| *c == 0)
            .filter_map(|b| std::str::from_utf8(b).ok())
            .filter(|s| !s.is_empty())
            .collect::<BTreeSet<_>>();
        let resultado = ejecutar_adaptador(
            &json!({"repo":repo,"revisar":revisar,"conocidas":conocidas,"nombres":nombres}),
        )
        .ok()?;
        serde_json::from_value::<Dependencias>(resultado).ok()
    })
    .unwrap_or(Dependencias {
        pistas: vec![],
        parcial: true,
        aviso: String::new(),
    });
    if salida.pistas.is_empty() && !salida.parcial {
        return None;
    }
    salida.aviso = idioma.texto(
        "Son pistas de importaciones directas. Comprueba si intervienen en el resultado. No se añaden sin revisar el borrador.",
        "These are direct import hints. Check whether they affect the outcome. They are not added without reviewing the draft."
    ).into();
    if salida.parcial {
        salida.aviso.push_str(idioma.texto(
            " Parte del análisis quedó pendiente.",
            " Part of the analysis is incomplete.",
        ));
    }
    Some(salida)
}

/// Inventario puntual para una referencia escrita a mano. Respeta los mismos
/// filtros que el mapa y no analiza el resto del proyecto al preparar un cambio.
pub(crate) fn huella_puntual(repo: &Path, ruta: &str) -> Result<Option<String>, Error> {
    if ruta.is_empty()
        || ruta.contains(['\0', '\\'])
        || ruta.len() > 4096
        || !Path::new(ruta)
            .components()
            .all(|p| matches!(p, std::path::Component::Normal(_)))
    {
        return Ok(None);
    }
    let nombres = git_ok(
        repo,
        &[
            "--literal-pathspecs",
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
            ruta,
        ],
    )?;
    if !nombres.split(|b| *b == 0).any(|r| r == ruta.as_bytes()) {
        return Ok(None);
    }
    let respuesta = ejecutar_adaptador(&json!({
        "repo":repo, "archivos":[[ruta,null]], "ilegibles":0
    }))?;
    Ok(respuesta["archivos"]
        .as_array()
        .and_then(|a| a.iter().find(|f| f["ruta"] == ruta))
        .and_then(|f| f["huella"].as_str())
        .map(String::from))
}

/// Reconoce los archivos visibles en Git y sus fuentes locales sin ejecutar el proyecto.
///
/// Devuelve un error si Git o el reconocedor no pueden terminar o si cambia la base durante la lectura.
/// Las limitaciones de archivos individuales se incluyen en el inventario.
pub fn reconocer(repo: &Path) -> Result<Value, Error> {
    let repo = registro::raiz(repo)?;
    let rama = registro::rama(&repo)?;
    let cabeza = commit(&repo)?;
    let base = match &cabeza {
        Some(oid) => git_ok(&repo, &["ls-tree", "-rz", "--full-tree", oid])?,
        None => Vec::new(),
    };
    let rutas = git_ok(
        &repo,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )?;
    let formato = git_ok(&repo, &["rev-parse", "--show-object-format"])?;
    let base = base_git(&base);
    let mut nombres = BTreeSet::new();
    let mut ilegibles = 0;
    for datos in rutas.split(|b| *b == 0).filter(|fila| !fila.is_empty()) {
        match std::str::from_utf8(datos) {
            Ok(ruta) => {
                nombres.insert(ruta);
            }
            Err(_) => ilegibles += 1,
        }
    }
    let archivos: Vec<_> = nombres
        .into_iter()
        .map(|ruta| (ruta, base.get(ruta)))
        .collect();
    let salida = ejecutar_adaptador(&json!({
        "repo": repo,
        "rama": rama,
        "commit": cabeza,
        "archivos": archivos,
        "formatoGit": String::from_utf8_lossy(&formato).trim(),
        "ilegibles": ilegibles,
    }))?;
    if rama != registro::rama(&repo)? || cabeza != commit(&repo)? {
        return Err(Error::Conflicto(
            "La rama o el commit cambió durante el reconocimiento. Vuelve a reconocer.".into(),
        ));
    }
    Ok(salida)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comando(repo: &Path, args: &[&str]) {
        assert!(git(repo, args).expect("Git disponible").status.success());
    }

    fn escribir(repo: &Path, ruta: &str, contenido: &str) {
        let archivo = repo.join(ruta);
        fs::create_dir_all(archivo.parent().expect("carpeta del archivo")).unwrap();
        fs::write(archivo, contenido).unwrap();
    }

    fn repo_temporal() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        comando(dir.path(), &["init", "-b", "prueba-inventario"]);
        dir
    }

    fn registrar_base(repo: &Path) {
        comando(repo, &["add", "."]);
        comando(
            repo,
            &[
                "-c",
                "user.name=Filum",
                "-c",
                "user.email=filum@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-qm",
                "Árbol de prueba",
            ],
        );
    }

    fn lista(valor: &Value) -> &[Value] {
        valor.as_array().expect("lista de inventario")
    }

    #[test]
    fn la_huella_puntual_respeta_los_limites_del_mapa() {
        let t = repo_temporal();
        let repo = t.path();
        escribir(repo, "mi archivo.js", "antes");
        escribir(repo, ".gitignore", "secreto.js\n");
        escribir(repo, "secreto.js", "privado");
        escribir(repo, ".env", "reserva");
        let inv = reconocer(repo).unwrap();
        let file = lista(&inv["archivos"])
            .iter()
            .find(|a| a["ruta"] == "mi archivo.js")
            .unwrap();
        let inicial = huella_puntual(repo, "mi archivo.js").unwrap().unwrap();
        assert_eq!(inicial, file["huella"]);
        escribir(repo, "mi archivo.js", "después");
        assert_ne!(
            huella_puntual(repo, "mi archivo.js").unwrap().unwrap(),
            inicial
        );
        for excluido in [
            "secreto.js",
            ".env",
            "../otro.js",
            "ausente",
            "*.js",
            "/tmp/afuera.js",
        ] {
            assert_eq!(huella_puntual(repo, excluido).unwrap(), None);
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(repo.join("mi archivo.js"), repo.join("enlace.js")).unwrap();
            assert_eq!(huella_puntual(repo, "enlace.js").unwrap(), None);
        }
    }

    #[test]
    fn reconoce_ambos_guardados_de_filum_y_la_fuente_nueva() {
        let dir = repo_temporal();
        let repo = dir.path();
        escribir(repo, "Cargo.toml", include_str!("../Cargo.toml"));
        escribir(repo, "src/lib.rs", include_str!("lib.rs"));
        escribir(repo, "src/documentos.rs", include_str!("documentos.rs"));
        escribir(repo, "web/app.ts", include_str!("../web/app.ts"));
        escribir(repo, "web/beta.ts", include_str!("../web/beta.ts"));
        registrar_base(repo);
        escribir(
            repo,
            "web/nuevo.ts",
            "import { api } from './beta';\nexport const nuevo = () => api('/api/documentos', undefined, 'sesion');\n",
        );

        let resultado = reconocer(&repo.join("web")).unwrap();
        assert_eq!(resultado["rama"], "prueba-inventario");
        assert_eq!(resultado["commit"], json!(commit(repo).unwrap()));
        assert_eq!(resultado["floorplan_version"], "0.11.0");
        let archivos = lista(&resultado["archivos"]);
        for (ruta, lenguaje, local) in [
            ("src/lib.rs", "rust", false),
            ("web/beta.ts", "typescript", false),
            ("web/nuevo.ts", "typescript", true),
        ] {
            let archivo = archivos.iter().find(|f| f["ruta"] == ruta).unwrap();
            assert_eq!(archivo["lenguaje"], lenguaje);
            assert_eq!(archivo["local"], local);
            assert_eq!(archivo["huella"].as_str().unwrap().len(), 64);
            assert!(!lista(&archivo["simbolos"]).is_empty());
        }
        for (desde, ruta, manejador, fuente) in [
            ("web/app.ts", "/api/guardar", "guardar", "src/lib.rs"),
            (
                "web/beta.ts",
                "/api/documentos/guardar",
                "documentos::guardar",
                "src/documentos.rs",
            ),
        ] {
            let registro = lista(&resultado["rutas"])
                .iter()
                .find(|r| r["ruta"] == ruta)
                .unwrap();
            assert_eq!(registro["metodo"], "POST");
            assert_eq!(registro["archivo"], "src/lib.rs");
            assert_eq!(registro["manejador"], manejador);
            assert_eq!(registro["fuente_manejador"]["ruta"], fuente);
            assert!(
                lista(&resultado["conexiones"])
                    .iter()
                    .any(|c| c["desde"] == desde
                        && c["hasta"] == "src/lib.rs"
                        && c["tipo"] == "http"
                        && c["metodo"] == "POST"
                        && c["ruta"] == ruta)
            );
        }
        assert!(
            lista(&resultado["conexiones"])
                .iter()
                .any(|c| c["desde"] == "web/nuevo.ts"
                    && c["ruta"] == "/api/documentos"
                    && c["metodo"] == "GET")
        );
    }

    #[test]
    fn omite_privados_y_generados_e_identifica_lecturas_incompletas() {
        let dir = repo_temporal();
        let repo = dir.path();
        let privados = [
            ".filum/taller.json",
            ".env",
            ".envrc",
            ".ssh/id_ed25519",
            "apuntes.local.md",
            "notas/privado/fuente.rs",
            "llave.pem",
            "dist/bundle.js",
            "nota.filum",
        ];
        for nombre in privados {
            escribir(repo, nombre, "MARCADOR_PRIVADO");
        }
        escribir(repo, ".gitignore", "ignorado.ts\n");
        escribir(repo, "ignorado.ts", "export const MARCADOR_PRIVADO = 1;");
        escribir(repo, "fuente.ts", "export const visible = 1;");
        escribir(repo, "grande.ts", "export const visible = 2;");
        fs::OpenOptions::new()
            .write(true)
            .open(repo.join("grande.ts"))
            .unwrap()
            .set_len(2 * 1024 * 1024 + 1)
            .unwrap();
        fs::write(repo.join("binario.ts"), b"export const x\0").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(repo.join(".env"), repo.join("enlace.ts")).unwrap();
        registrar_base(repo);

        let primero = reconocer(repo).unwrap();
        let salida = primero.to_string();
        for nombre in privados
            .into_iter()
            .chain(["ignorado.ts", "enlace.ts", "MARCADOR_PRIVADO"])
        {
            assert!(!salida.contains(nombre), "Nombre expuesto {nombre}");
        }
        assert_eq!(primero["omitidos"]["grandes"], 1);
        assert_eq!(primero["omitidos"]["binarios"], 1);
        #[cfg(unix)]
        assert_eq!(primero["omitidos"]["no_regulares"], 1);
        assert!(
            lista(&primero["archivos"])
                .iter()
                .any(|a| a["ruta"] == "grande.ts"
                    && a["analisis"] == "grande"
                    && lista(&a["simbolos"]).is_empty())
        );
        escribir(repo, ".env", "OTRO_SECRETO");
        assert_eq!(primero["version"], reconocer(repo).unwrap()["version"]);
        escribir(repo, "fuente.ts", "export const visible = 2;");
        let actual = reconocer(repo).unwrap();
        assert_ne!(primero["version"], actual["version"]);
        assert!(
            lista(&actual["archivos"])
                .iter()
                .any(|a| a["ruta"] == "fuente.ts" && a["local"] == true)
        );
    }

    #[test]
    fn contrasta_grafo_sin_incorporar_fuentes_ausentes_ni_metadatos_privados() {
        let dir = repo_temporal();
        let repo = dir.path();
        escribir(repo, "api.ts", "export const resultado = 200;\n");
        registrar_base(repo);
        escribir(
            repo,
            "floorplan/graph.json",
            r#"{
          "schema":"floorplan/graph@1",
          "meta":{"root":"/ruta/privada"},
          "files":[{"p":"api.ts"},{"p":"borrada.ts"},{"p":"/ruta/privada"}],
          "routes":[{"f":"api.ts","m":"POST","p":"/inventada"}],
          "links":[{"a":"f:api.ts","b":"f:borrada.ts","k":"import"}],
          "flows":[{"title":"Abrir archivo","steps":[{"ref":"f:api.ts"},{"ref":"f:borrada.ts"}]}]
        }"#,
        );
        let visto = reconocer(repo).unwrap();
        assert_eq!(visto["pistas"]["estado"], "contrastado");
        assert_eq!(visto["pistas"]["archivos"], json!(["api.ts"]));
        assert!(lista(&visto["pistas"]["rutas"]).is_empty());
        assert!(lista(&visto["pistas"]["conexiones"]).is_empty());
        assert_eq!(
            visto["pistas"]["recorridos"][0]["pasos"],
            json!([{"archivo":"api.ts"},{"pendiente":true}])
        );
        assert!(!visto.to_string().contains("/ruta/privada"));
    }
}
