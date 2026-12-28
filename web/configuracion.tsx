// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { avisoMotor } from "./diagnostico";
import { elegirIdioma, preferencia, t, ramaVisible } from "./idioma";
import React, { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  perfiles,
  type Perfil,
  type Tipo,
  type Modo,
  modos,
  type Estado,
} from "./perfil";
import "./configuracion.css";

const opciones: Record<Tipo, string> = {
  codex: "Codex",
  claude: "Claude Code",
  gemini: "Gemini CLI",
  get api() { return t("API compatible", "Compatible API"); },
  get ollama() { return t("Ollama local", "Local Ollama"); },
};
const plantillas: Record<string, string> = {
  Venice: "https://api.venice.ai/api/v1/chat/completions",
  DeepSeek: "https://api.deepseek.com/chat/completions",
  OpenRouter: "https://openrouter.ai/api/v1/chat/completions",
  Local: "http://127.0.0.1:8080/v1/chat/completions",
};
const tipos = Object.keys(opciones) as Tipo[];
type Accion = (op: object, fin?: (v: Estado) => void) => void;
function Clave() {
  return (
    <label>
      {t("Clave para esta sesión", "Session key")}
      <input
        type="password"
        autoComplete="off"
        name="clave"
        required
        maxLength={4096}
      />
      <small>{t("Se borra al cerrar el servidor o retirar el perfil.", "Cleared when you close the server or remove this profile.")}</small>
    </label>
  );
}
function Crear({ hacer, volver }: { hacer: Accion; volver: () => void }) {
  const [tipo, elegir] = useState<Tipo>("api");
  const [secreto, configurar] = useState("temporal");
  const [url, poner] = useState(plantillas.Venice);
  const servicio = tipo === "api" || tipo === "ollama";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const datos = new FormData(form);
        const campo = (k: string) => String(datos.get(k) ?? "").trim();
        const perfil = {
          nombre: campo("nombre"),
          tipo,
          modelo: campo("modelo"),
          destino: servicio ? url.trim() : "",
          proveedor: campo("proveedor"),
          credencial: tipo === "api" ? secreto : "ninguna",
          referencia: campo("referencia"),
          fragmentos: datos.has("fragmentos"),
          herramientas: datos.has("herramientas"),
          max_llamadas: Number(campo("llamadas") || 8),
          max_salida: Number(campo("salida") || 4096),
          contexto: Number(campo("contexto") || 16384),
        };
        hacer(
          { accion: "agregar", perfil, clave: campo("clave") || undefined },
          volver,
        );
      }}
    >
      <label>
        {t("Nombre del perfil", "Profile name")}
        <input
          name="nombre"
          autoFocus
          placeholder={t("Mi agente", "My agent")}
          maxLength={42}
          required
        />
      </label>
      <label>
        {t("Conexión", "Connection")}
        <select
          value={tipo}
          onChange={(e) => {
            const x = e.target.value as Tipo;
            elegir(x);
            poner(
              x === "ollama"
                ? "http://127.0.0.1:11434/api/chat"
                : plantillas.Venice,
            );
          }}
        >
          {tipos.map((x) => (
            <option key={x} value={x}>
              {opciones[x]}
            </option>
          ))}
        </select>
      </label>
      {tipo === "ollama" && (
        <p>
          {t("Usa el nombre de", "Use the name from")} <code>ollama list</code>{t(". Con Comprobar configuración podrás consultar el límite de contexto y las herramientas que anuncia. Un servidor local puede reenviar datos a la nube.", ". Check settings to see the context limit and supported tools. A local server can forward data to the cloud.")}
        </p>
      )}
      {tipo === "api" && (
        <label>
          {t("Plantilla", "Preset")}
          <select
            value={
              Object.keys(plantillas).find((k) => plantillas[k] === url) ?? ""
            }
            onChange={(e) => poner(plantillas[e.target.value] ?? "")}
          >
            <option value="">{t("Personalizada", "Custom")}</option>
            {Object.keys(plantillas).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      )}
      {servicio && (
        <label>
          {t("Dirección de envío", "Endpoint")}
          <input
            name="destino"
            type="url"
            value={url}
            required
            onChange={(e) => poner(e.target.value)}
          />
        </label>
      )}
      <label>
        {t("Modelo", "Model")}
        <input
          name="modelo"
          maxLength={140}
          placeholder={
            servicio ? t("ID exacto del modelo", "Exact model ID") : t("Predeterminado de la terminal", "CLI default")
          }
          required={servicio}
        />
      </label>
      {tipo === "api" && (
        <>
          {url.includes("openrouter.ai") && (
            <label>
              {t("Proveedor de OpenRouter", "OpenRouter provider")}
              <input
                required
                name="proveedor"
                placeholder={t("Identificador del proveedor", "Provider ID")}
              />
            </label>
          )}
          <label>
            {t("Credencial", "Credential")}
            <select
              value={secreto}
              onChange={(e) => configurar(e.target.value)}
            >
              <option value="temporal">{t("Solo en memoria", "Memory only")}</option>
              <option value="llavero">{t("Llavero del sistema", "System keyring")}</option>
              <option value="entorno">{t("Variable del servidor", "Server environment variable")}</option>
              <option value="ninguna">{t("Sin clave", "No key")}</option>
            </select>
          </label>
          {secreto === "temporal" ? (
            <Clave />
          ) : (
            secreto !== "ninguna" && (
              <label>
                {t("Alias de la referencia", "Credential alias")}
                <input
                  name="referencia"
                  maxLength={48}
                  required
                  pattern="[a-zA-Z0-9_]+"
                  placeholder="prueba"
                />
                <small>
                  {t("Solo el alias. Al guardar verás el nombre asociado al destino.", "Enter the alias only. Once saved, you’ll see the name associated with this endpoint.")}
                </small>
              </label>
            )
          )}
        </>
      )}
      <details>
        <summary>{t("Límites del encargo", "Task limits")}</summary>
        <label>
          {t("Máximo de llamadas", "Maximum calls")}
          <input
            type="number"
            defaultValue={8}
            min={1}
            max={32}
            name="llamadas"
            required
          />
        </label>
        {servicio ? (
          <>
            <label>
              {t("Contexto en tokens", "Context tokens")}
              <input
                type="number"
                name="contexto"
                defaultValue={16384}
                min={2048}
                max={262144}
                required
              />
            </label>
            <label>
              {t("Salida en tokens", "Output tokens")}
              <input
                type="number"
                name="salida"
                defaultValue={4096}
                min={128}
                max={32768}
                required
              />
            </label>
            {tipo === "api" && (
              <label className="linea">
                <input type="checkbox" name="fragmentos" />
                {t("Recibir por fragmentos", "Stream responses")}
              </label>
            )}
            <label className="linea">
              <input name="herramientas" type="checkbox" />
              {t("Ofrecer la lectura como herramienta nativa. Si se desactiva, el modelo puede pedir un fragmento por JSON.", "Offer file reading as a native tool. When off, the model can request an excerpt via JSON.")}
            </label>
          </>
        ) : (
          <p>
            {t("Filum cuenta cada inicio del programa. Una ejecución de la terminal puede hacer varias consultas a tu proveedor.", "Filum counts each program launch. One CLI run can make several calls to your provider.")}
          </p>
        )}
      </details>
      <div className="pie">
        <button type="button" onClick={volver}>
          {t("Cancelar", "Cancel")}
        </button>
        <button className="primario">{t("Guardar perfil", "Save profile")}</button>
      </div>
    </form>
  );
}

type AjustesAutonomia = {
  estado: Estado;
  hacer: Accion;
  espera: boolean;
};
function Autonomia({ estado, hacer, espera }: AjustesAutonomia) {
  const alcance = estado.alcance_modo;
  const perfil = estado.perfiles.find((p) => p.id === estado.activo);
  const opciones: Record<Modo, string> = {
    get controlado() { return t("Aplica el cambio en tu carpeta y comprueba el resultado.", "Applies the change in your folder and checks the result."); },
    get directo() { return t("Edita y ejecuta órdenes en tu carpeta. Si algo falla o lo detienes, conserva lo escrito.", "Edits and runs commands in your folder. Any edits stay in place if it fails or you stop it."); },
    get asistido() { return t("Prueba el cambio en una copia. Solo lo aplica si pasa todas las pruebas.", "Tests the change in a copy. Applies it only if all tests pass."); },
  };
  return (
    <section aria-label={t("Autonomía", "Autonomy")} className="autonomia">
      <h3>{t("Cuando apruebo un cambio", "When I approve a change")}</h3>
      {alcance && perfil ? (
        <div className="destino-modo">
          <strong>{perfil.nombre}</strong> · <code>{ramaVisible(alcance.rama)}</code>
          <code>{alcance.proyecto}</code>
        </div>
      ) : (
        <p>
          {t("Abre una pizarra en un repositorio y vincula un perfil para elegir el modo.", "Open a board in a repository and connect a profile to choose a mode.")}
        </p>
      )}
      <div role="group" aria-label={t("Elegir autonomía", "Choose autonomy")} aria-busy={espera}>
        {(Object.keys(modos) as Modo[]).map((m) => (
          <button
            key={m}
            type="button"
            disabled={!alcance || !perfil}
            aria-disabled={espera || undefined}
            aria-pressed={estado.modo === m}
            aria-describedby={m === "controlado" ? undefined : "avisoYolo"}
            onClick={() => {
              if (!espera && m !== estado.modo && alcance)
                hacer({
                  accion: "autonomia",
                  ...alcance,
                  modo: m,
                  correcciones: m === "controlado" ? 0 : 2,
                  confirmado: true,
                });
            }}
          >
            <span>
              <strong>{modos[m]}</strong>
              {estado.modo === m && <small>{t("Activo", "Active")}</small>}
            </span>
            <span>{opciones[m]}</span>
          </button>
        ))}
      </div>
      <p id="avisoYolo">
        {t("YOLO se activa por tu cuenta y riesgo en esta sesión. Puede corregir hasta dos veces.", "Use YOLO at your own risk for this session. It can try up to two corrections.")}
      </p>
    </section>
  );
}

function nombreOperacion(valor: string) {
  switch (valor) {
    case "mapear": return t(valor, "mapping");
    case "preparar": return t(valor, "planning");
    case "ejecutar": return t(valor, "running");
    case "explicar": return t(valor, "explaining");
    default: return valor;
  }
}
function Permisos({ nota, ...ajustes }: AjustesAutonomia & { nota: string }) {
  const { estado } = ajustes;
  return (
    <>
      <Autonomia {...ajustes} />
      {nota && <p role="status">{nota}</p>}
      {estado.ultima && (
        <div className="papel">
          <strong>{t("Última operación ·", "Last operation ·")} {estado.ultima.perfil}</strong>
          <p>
            {nombreOperacion(estado.ultima.operacion)} · {estado.ultima.uso.llamadas}{" "}
            {estado.ultima.uso.llamadas === 1 ? t("invocación", "invocation") : t("invocaciones", "invocations")}
          </p>
          {estado.ultima.uso.usos_informados > 0 && (
            <small>
              {t("El proveedor informó", "The provider reported")} {estado.ultima.uso.tokens_entrada} {t("tokens de entrada y", "input tokens and")} {estado.ultima.uso.tokens_salida} {t("de salida en", "output tokens across")}{" "}
              {estado.ultima.uso.usos_informados} {t("respuestas.", "responses.")}
            </small>
          )}
        </div>
      )}
      <h3>{t("Qué recibe el agente", "What the agent receives")}</h3>
      <p>
        {t("Al mapear se comparten las fuentes del inventario. Para preparar y ejecutar se comparte el acuerdo, su contexto y los fragmentos permitidos.", "Mapping shares the source files in the inventory. Planning and execution share the agreement, its context and permitted excerpts.")}
      </p>
      <p>
        {t("Los chats conectados por MCP pueden tener permisos propios fuera de Filum. Revísalos en ese cliente.", "Chats connected via MCP may have separate permissions outside Filum. Check them in your client.")}
      </p>
      {!estado.alcance_modo && (
        <>
          <h3>{t("Carpeta de la pizarra", "Board folder")}</h3>
          <code>{estado.proyecto}</code>
        </>
      )}
    </>
  );
}
function PerfilActivo({
  perfil,
  activo,
  operaciones,
  hacer,
}: {
  perfil: Perfil;
  activo: boolean;
  operaciones: Estado["operaciones"];
  hacer: Accion;
}) {
  const [quitar, confirmar] = useState(false);
  const ocupado = operaciones.length > 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ocupado) return;
        const clave = new FormData(e.currentTarget).get("clave");
        hacer({
          accion: "elegir",
          id: perfil.id,
          confirmado: true,
          clave: clave || undefined,
        });
      }}
    >
      <div className="papel">
        <strong>{perfil.nombre}</strong>
        <p>{perfil.modelo || t("Modelo de la terminal", "CLI model")}</p>
        <code>{perfil.destino_visible}</code>
        {perfil.proveedor && <p>{t("Proveedor ·", "Provider ·")} {perfil.proveedor}</p>}
        {perfil.ubicacion && (
          <p>
            {perfil.credencial === "llavero"
              ? t("Llavero · aplicacion filum perfil", "Keyring · aplicacion filum perfil")
              : t("Variable", "Variable")}{" "}
            <code>{perfil.ubicacion}</code>
          </p>
        )}
      </div>
      {!activo && (
        <>
          {perfil.credencial === "temporal" && !perfil.temporal_presente && (
            <Clave />
          )}
          <label className="linea">
            <input type="checkbox" required />
            {t("Autorizo que esta conexión reciba las fuentes permitidas y el contexto del proyecto al usar los botones de esta sesión.", "I allow this connection to receive permitted sources and project context when I use the buttons during this session.")}
          </label>
          <button className="primario" disabled={ocupado}>
            {t("Usar en esta carpeta", "Use in this folder")}
          </button>
        </>
      )}
      <div className="pie">
        <button
          type="button"
          onClick={() => hacer({ accion: "probar", id: perfil.id })}
        >
          {t("Comprobar configuración", "Check settings")}
        </button>
        {perfil.id !== "codex" && (
          <button
            type="button"
            className="retirar"
            disabled={operaciones.some((o) => o.agente === perfil.nombre)}
            onClick={() =>
              quitar
                ? hacer({ accion: "quitar", id: perfil.id })
                : confirmar(true)
            }
          >
            {quitar ? t("Confirmar retiro", "Confirm removal") : t("Retirar", "Remove")}
          </button>
        )}
      </div>
    </form>
  );
}

type EstadoIdioma = "listo" | "guardando" | "error";

function Configuracion({
  dialogo,
  permisos,
  estadoIdioma,
  guardarIdioma,
}: {
  dialogo: HTMLDialogElement;
  permisos: boolean;
  estadoIdioma: EstadoIdioma;
  guardarIdioma: (valor: string) => void;
}) {
  // Al abrir, el perfil o la rama pueden haber cambiado en otra vista.
  const [estado, actualizar] = useState<Estado>();
  const [pagina, ir] = useState<"agentes" | "permisos" | "nuevo">(
    permisos ? "permisos" : "agentes",
  );
  const [elegido, elegir] = useState("");
  const [espera, esperar] = useState(false);
  const [nota, avisar] = useState("");
  const [error, fallar] = useState("");
  const secuencia = useRef(0);
  const consultando = useRef(false);
  const esperandoParada = useRef(false);
  function cambiarPestana(destino: "agentes" | "permisos") {
    if (pagina === destino) return;
    avisar("");
    fallar("");
    ir(destino);
  }
  function cargar(op?: object, fin?: (v: Estado) => void) {
    if (!op && consultando.current) return;
    consultando.current = true;
    const n = ++secuencia.current;
    if (op) {
      esperar(true);
      avisar("");
      fallar("");
    }
    perfiles(op)
      .then((v) => {
        if (n !== secuencia.current) return;
        actualizar(v);
        if (op) {
          esperandoParada.current = "accion" in op && op.accion === "detener";
          avisar(esperandoParada.current ? "" : avisoMotor(v.mensaje));
        }
        if (esperandoParada.current && !v.operaciones.length) {
          esperandoParada.current = false;
          avisar(t("Ya puedes cambiar de agente.", "You can switch agents now."));
        }
        if (op && "accion" in op && op.accion === "agregar")
          elegir(v.perfiles.at(-1)!.id);
        if (op && "accion" in op && op.accion === "quitar") elegir("");
        fin?.(v);
      })
      .catch((e) => {
        if (n === secuencia.current) fallar(e.message);
      })
      .finally(() => {
        if (n === secuencia.current) {
          consultando.current = false;
          esperar(false);
        }
      });
  }
  useEffect(() => {
    cargar();
  }, []);
  useEffect(() => {
    if (espera) return;
    const i = setInterval(() => cargar(), 1800);
    return () => clearInterval(i);
  }, [espera]);
  const p =
    estado?.perfiles.find(
      (p) => p.id === (elegido || estado.activo || estado.preferido),
    ) ?? estado?.perfiles[0];
  return (
    <>
      <div className="titulo-ajustes">
        <h2 id="tituloAjustes">
          {pagina === "nuevo" ? t("Nuevo perfil", "New profile") : t("Configuración", "Settings")}
        </h2>
        <button
          className="cerrar"
          aria-label={t("Cerrar configuración", "Close settings")}
          onClick={() => dialogo.close()}
        >
          ×
        </button>
      </div>
      {pagina !== "nuevo" && (
        <label className="elegir-idioma">
          {t("Idioma", "Language")}
          <select id="idioma" value={preferencia()} disabled={estadoIdioma === "guardando"}
            onChange={e => guardarIdioma(e.target.value)}>
            <option value="auto">{t("Automático", "Automatic")}</option>
            <option value="es" lang="es">Español</option>
            <option value="en" lang="en">English</option>
          </select>
        </label>
      )}
      {pagina !== "nuevo" && (
        <nav aria-label={t("Configuración de la pizarra", "Board settings")}>
          <button
            aria-pressed={pagina === "agentes"}
            onClick={() => cambiarPestana("agentes")}
          >
            {t("Agentes", "Agents")}
          </button>
          <button
            aria-pressed={pagina === "permisos"}
            onClick={() => cambiarPestana("permisos")}
          >
            {t("Permisos", "Permissions")}
          </button>
        </nav>
      )}
      <div className="contenido">
        {estadoIdioma === "error" && <p role="alert">{t("No se pudo guardar el idioma. Vuelve a intentarlo.", "Could not save the language. Try again.")}</p>}
        {error && <p role="alert">{error}</p>}
        {nota && pagina !== "permisos" && <p role="status">{nota}</p>}
        <fieldset disabled={espera && pagina !== "permisos"}>
          {estado?.operaciones.map((o) => (
            <div className="trabajo" key={o.id}>
              <span>
                {o.agente} · {nombreOperacion(o.operacion)}
                {o.uso.llamadas > 0 && (
                  <>
                    {" "}
                    · {o.uso.llamadas}{" "}
                    {o.uso.llamadas === 1 ? t("llamada", "call") : t("llamadas", "calls")}
                  </>
                )}
                {o.uso.bytes_recibidos > 0 && <> · {o.uso.bytes_recibidos} B</>}
              </span>
              <button
                disabled={espera || o.detenido}
                onClick={() => cargar({ accion: "detener", id: o.id })}
              >
                {o.detenido ? t("Deteniendo…", "Stopping…") : t("Detener", "Stop")}
              </button>
            </div>
          ))}
          {pagina === "agentes" && !!estado?.operaciones.length && (
            <p role="status">
              {estado.operaciones.every((o) => o.detenido)
                ? t("Cerrando el trabajo. Podrás cambiar de agente en cuanto termine.", "Stopping work. You can switch agents when it finishes.")
                : t("Para cambiar de agente, espera a que termine el trabajo o pulsa Detener.", "To switch agents, wait until the task finishes or click Stop.")}
            </p>
          )}
          {!estado ? (
            <p role="status">{t("Consultando perfiles…", "Loading profiles…")}</p>
          ) : pagina === "nuevo" ? (
            <Crear hacer={cargar} volver={() => ir("agentes")} />
          ) : pagina === "permisos" ? (
            <Permisos
              estado={estado}
              hacer={cargar}
              espera={espera}
              nota={nota}
            />
          ) : (
            <>
              <div className="fila">
                <h3>{t("Agente de los botones", "Agent for board actions")}</h3>
                <button
                  onClick={() => {
                    ir("nuevo");
                    avisar("");
                    fallar("");
                  }}
                >
                  {t("+ Añadir perfil", "+ Add profile")}
                </button>
              </div>
              <div className="perfiles">
                {estado.perfiles.map((x) => (
                  <button
                    key={x.id}
                    aria-pressed={p?.id === x.id}
                    onClick={() => {
                      elegir(x.id);
                      avisar("");
                      fallar("");
                    }}
                  >
                    <span className="letra" aria-hidden="true">
                      {x.nombre[0].toUpperCase()}
                    </span>
                    <span>
                      {x.nombre}
                      <small>
                        {x.tipo === "codex" ? "Codex CLI" : opciones[x.tipo]}
                      </small>
                    </span>
                    {x.id === estado.activo && (
                      <small className="seleccionado">{t("✓ En uso", "✓ In use")}</small>
                    )}
                  </button>
                ))}
              </div>
              {!estado.activo && (
                <p>{t("Vincula un perfil local para usar los botones.", "Connect a local profile to use board actions.")}</p>
              )}
              {p && (
                <PerfilActivo
                  key={p.id}
                  perfil={p}
                  activo={p.id === estado.activo}
                  operaciones={estado.operaciones}
                  hacer={cargar}
                />
              )}
              <p className="muted">
                {t("Los perfiles se guardan en este equipo. Cada pizarra conserva sus propios permisos.", "Profiles are saved on this device. Each board keeps its own permissions.")}
              </p>
            </>
          )}
        </fieldset>
      </div>
    </>
  );
}

export function montarConfiguracion() {
  const boton = document.getElementById("configuracion")!;
  const dialogo = document.getElementById("ajustes") as HTMLDialogElement;
  const root = createRoot(dialogo);
  let apertura = 0;
  let permisos = false;
  let estadoIdioma: EstadoIdioma = "listo";
  function pintar() {
    if (!dialogo.open) return;
    root.render(
      <Configuracion key={apertura} dialogo={dialogo} permisos={permisos}
        estadoIdioma={estadoIdioma} guardarIdioma={guardarIdioma} />,
    );
  }
  async function guardarIdioma(valor: string) {
    if (estadoIdioma === "guardando") return;
    estadoIdioma = "guardando";
    pintar();
    try {
      await elegirIdioma(valor);
      estadoIdioma = "listo";
    } catch {
      estadoIdioma = "error";
    }
    pintar();
  }
  const abrir = (verPermisos: boolean) => {
    apertura++;
    permisos = verPermisos;
    if (estadoIdioma === "error") estadoIdioma = "listo";
    dialogo.showModal();
    pintar();
    dialogo.focus();
  };
  boton.onclick = () => abrir(false);
  document.getElementById("modoActivo")!.onclick = () => abrir(true);
  dialogo.onclose = () => {
    if (dialogo.open) return;
    root.render(null);
    boton.focus({ preventScroll: true });
  };
  dialogo.addEventListener("click", (e) => {
    if (e.target === dialogo && e.clientX > dialogo.clientWidth)
      dialogo.close();
  });
  void perfiles().catch(() => {
    boton.dataset.estado = "falta";
  });
}
