use super::*;
use crate::procedencia::{self, Comparacion, Consulta};
use std::collections::HashMap;
type Clave = (String, String, String);
fn clave(v: &Vista) -> Clave {
    (v.sesion.clone(), v.documento.id.clone(), v.nombre.clone())
}
#[derive(Clone)]
pub(super) struct Vinculo {
    repo: PathBuf,
    rama: String,
}
pub(super) type Vinculos = Arc<Mutex<HashMap<Clave, Vinculo>>>;
impl Taller {
    fn vinculo(&self, v: &Vista) -> Result<Option<Vinculo>, Error> {
        Ok(self
            .vinculos
            .lock()
            .map_err(|_| Error::Archivo("Vínculo interrumpido.".into()))?
            .get(&clave(v))
            .cloned())
    }
    pub(super) fn rama_destino(&self, v: &Vista) -> Option<String> {
        self.vinculo(v)
            .ok()
            .flatten()
            .map(|l| l.rama)
            .or_else(|| (v.rama != registro::ARCHIVO_LOCAL).then(|| v.rama.clone()))
    }
    pub(super) fn destino(&self, v: &Vista) -> Result<PathBuf, Error> {
        if let Some(vinculo) = self.vinculo(v)? {
            let repo = registro::raiz(&vinculo.repo)?;
            if repo != vinculo.repo {
                return Err(conflicto());
            }
            if registro::rama(&repo)? != vinculo.rama {
                return Err(Error::Conflicto(format!(
                    "Cambió la rama del proyecto vinculado. Vuelve a {} para continuar.",
                    vinculo.rama
                )));
            }
            return Ok(repo);
        }
        if v.rama == registro::ARCHIVO_LOCAL {
            return Err(Error::Entrada(
                "Vincula el repositorio en MCP local dentro de esta pizarra.".into(),
            ));
        }
        registro::raiz(&self.repo)
    }
}
#[derive(Deserialize)]
pub(super) struct Vincular {
    sesion: String,
    carpeta: PathBuf,
    #[serde(default)]
    crear: bool,
}

pub(super) fn tipo_proyecto(repo: &std::path::Path) -> &'static str {
    let Ok(archivos) = repo.read_dir() else {
        return "desconocido";
    };
    for entrada in archivos {
        let Ok(entrada) = entrada else {
            return "desconocido";
        };
        let nombre = entrada.file_name();
        if nombre != ".git"
            && nombre != ".filum"
            && !(entrada.path().extension().is_some_and(|s| s == "filum")
                && entrada.file_type().is_ok_and(|tipo| tipo.is_file()))
        {
            return "existente";
        }
    }
    "vacio"
}

pub(super) async fn destino(
    State(t): State<Taller>,
    Json(q): Json<Sesion>,
) -> Result<Json<Value>, Error> {
    let estado = t.estado()?;
    let v = &estado
        .as_ref()
        .filter(|a| a.vista.sesion == q.sesion)
        .ok_or_else(conflicto)?
        .vista;
    if t.rama_destino(v).is_none() {
        return Ok(Json(json!({"tipo":"diseno"})));
    }
    let repo = t.destino(v)?;
    Ok(Json(
        json!({"tipo":tipo_proyecto(&repo),"carpeta":repo,"rama":registro::rama(&repo)?}),
    ))
}

pub(super) async fn vincular(
    State(t): State<Taller>,
    Json(q): Json<Vincular>,
) -> Result<Json<procedencia::Base>, Error> {
    let estado = t.estado()?;
    let v = &estado
        .as_ref()
        .filter(|a| a.vista.sesion == q.sesion)
        .ok_or_else(conflicto)?
        .vista;
    if v.rama != registro::ARCHIVO_LOCAL {
        return Err(Error::Entrada(
            "La pizarra ya pertenece a un proyecto.".into(),
        ));
    }
    let nueva = if q.crear {
        if t.vinculo(v)?.is_some() || !q.carpeta.is_absolute() {
            return Err(conflicto());
        }
        Some(crate::practica::crear_base(&q.carpeta).map_err(Error::Entrada)?)
    } else {
        None
    };
    let repo = registro::raiz(nueva.as_ref().map_or(q.carpeta.as_path(), |dir| dir.path()))?;
    let base = procedencia::base(&repo)?;
    if t.vinculo(v)?
        .is_some_and(|prev| prev.repo != repo || prev.rama != base.rama)
    {
        return Err(Error::Conflicto(
            "Vuelve a abrir la pizarra antes de elegir otro proyecto.".into(),
        ));
    }
    t.revocar_modo()?;
    let mut vinculos = t.vinculos.lock().map_err(|_| conflicto())?;
    vinculos.retain(|(_, id, archivo), _| id != &v.documento.id || archivo != &v.nombre);
    vinculos.insert(
        clave(v),
        Vinculo {
            repo,
            rama: base.rama.clone(),
        },
    );
    if let Some(nueva) = nueva {
        let _ = nueva.keep();
    }
    Ok(Json(base))
}
#[derive(Deserialize, schemars::JsonSchema)]
pub(super) struct CitaVista {
    pub sesion: String,
    #[serde(flatten)]
    pub cita: Consulta,
}
pub(super) fn ver(t: &Taller, q: CitaVista) -> Result<Comparacion, Error> {
    let repo = {
        let estado = t.estado()?;
        let v = &estado
            .as_ref()
            .filter(|a| a.vista.sesion == q.sesion)
            .ok_or_else(conflicto)?
            .vista;
        t.destino(v)?
    };
    procedencia::comparar(&repo, &q.cita)
}
pub(super) async fn consultar(
    State(t): State<Taller>,
    Json(q): Json<CitaVista>,
) -> Result<Json<Comparacion>, Error> {
    tokio::task::spawn_blocking(move || ver(&t, q))
        .await
        .map_err(|e| Error::Archivo(e.to_string()))?
        .map(Json)
}
