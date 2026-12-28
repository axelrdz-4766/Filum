// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t, ramaVisible } from "./idioma";
import { rutaVisible } from "./ruta-visible";
import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, tieneRepo } from "./beta";
import { VincularProyecto } from "./vincular-proyecto";
import { usarRepositorio, ramaDestino } from "./vinculo";
import { sesionActual } from "./compartir";
import { ConectarAgente, nombreAgente, type Proyecto } from "./conectar-agente";
import { Icono } from "./icono-entrega";
import { DuracionChat, nombreDuracion, PermisoChat, alcance, nombrePermiso, type Duracion, type Permiso } from "./permiso-chat";

type Canal = {
  escritorio: boolean;
  lectura_actual: boolean;
  mensajes: number;
  controles: number;
  bloqueos: number;
};
type Cliente = {
  actividad: "reciente"|"inactiva"|"cerrada"|"sin_consulta";
  duracion: Duracion;
  vigencia_segundos: number | null;
  hace_segundos: number|null;
  id: string;
  cliente: string;
  movil?: boolean;
  integracion?: string;
  controles_observados?: boolean;
  excluido?: boolean;
  maximo?: Permiso;
  codigo: string;
  permiso?: Permiso | null;
  dialogos: boolean;
  canal?: Canal;
};
export type Lista = {
  carpeta?: string;
  proyecto?: Proyecto;
  multiples?: boolean;
  archivo: string | null;
  clientes: Cliente[];
};
function CodexDesktop() {
  const [ruta, poner] = useState("");
  const [cargando, esperar] = useState(false);
  const [error, fallo] = useState("");
  const [aviso, avisar] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  async function preparar() {
    const sesion = sesionActual();
    esperar(true);
    fallo("");
    try {
      const r = await api<{ carpeta: string }>(
        "/api/conexion/escritorio",
        {},
        sesion,
      );
      if (sesion !== sesionActual()) return;
      poner(r.carpeta);
      requestAnimationFrame(() => campo.current?.focus());
    } catch (e) {
      fallo(String(e));
    } finally {
      esperar(false);
    }
  }
  async function copiar() {
    try {
      await navigator.clipboard.writeText(ruta);
      avisar(t("Ruta copiada. Pégala en el selector de carpetas de Codex.", "Path copied. Paste it into the Codex folder picker."));
    } catch {
      campo.current?.focus();
      campo.current?.select();
      avisar(t("Copia la ruta seleccionada y pégala en Codex.", "Copy the selected path and paste it into Codex."));
    }
  }
  return (
    <section className="chat-escritorio">
      {!ruta ? (
        <>
          <p>
            {t("Abre un chat dedicado a esta pizarra. Filum prepara una carpeta aparte con la conexión y sus controles.", "Open a dedicated chat for this board. Filum creates a separate folder with the connection and its controls.")}
          </p>
          <button
            className="preparar-chat"
            disabled={cargando}
            onClick={() => void preparar()}
          >
            <Icono tipo="carpeta" />{" "}
            {cargando ? t("Preparando…", "Preparing…") : t("Preparar Codex Desktop", "Set up Codex Desktop")}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <>
          <h4>{t("Tu carpeta de chat está lista", "Your chat folder is ready")}</h4>
          <div className="ruta-chat">
            <input
              ref={campo}
              aria-label={t("Carpeta de chat", "Chat folder")}
              value={ruta}
              onFocus={(e) => e.currentTarget.select()}
              title={ruta}
              readOnly
            />
            <button onClick={() => void copiar()}>{t("Copiar ruta", "Copy path")}</button>
          </div>
          {aviso && <p role="status">{aviso}</p>}
          <ol>
            <li>
              {t("En", "In")} <strong>Codex Desktop</strong>{t(", abre esta carpeta como proyecto local.", ", open this folder as a local project.")}
            </li>
            <li>
              {t("En", "In")} <strong>{t("Ajustes → Hooks", "Settings → Hooks")}</strong>{t(", revisa los dos controles de Filum y actívalos si confías en ellos.", ", review both Filum controls. Enable them if you trust them.")}
            </li>
            <li>
              {t("Abre un chat nuevo y pregunta", "Open a new chat and ask")} <em>{t("«¿Qué tengo seleccionado?»", "“What have I selected?”")}</em>{t(". Compara el código aquí y pulsa", " Compare the code here and click")} <strong>{t("Conectar", "Connect")}</strong>{t(". Repite tu mensaje.", ". Send your message again.")}
            </li>
          </ol>
        </>
      )}
    </section>
  );
}

function EstadoCanal({ canal: c }: { canal: Canal }) {
  if (!c.escritorio && !c.mensajes) return null;
  if (!c.mensajes)
    return (
      <p className="paso-chat">
        {t("Vuelve a enviar el mensaje en el chat. Si no llega, revisa los dos controles del cliente.", "Resend your message in the chat. If it doesn’t arrive, check both client controls.")}
      </p>
    );
  return (
    <details className="actividad-chat" open={c.bloqueos > 0}>
      <summary>
        {c.lectura_actual
          ? t("El chat consultó la pizarra", "The chat read the board")
          : t("Aún falta leer la pizarra en este turno", "The chat has not read the board on this turn yet")}
      </summary>
      <ul>
        <li>
          {c.mensajes} {c.mensajes === 1 ? t("mensaje", "message") : t("mensajes", "messages")}
        </li>
        <li>
          {c.controles} {c.controles === 1 ? t("control", "check") : t("controles", "checks")}
        </li>
        {c.bloqueos > 0 && (
          <li>
            {c.bloqueos} {c.bloqueos === 1 ? t("bloqueo", "block") : t("bloqueos", "blocks")}
          </li>
        )}
      </ul>
      {c.bloqueos > 0 && (
        <small>{t("Filum detuvo una petición. Revisa el motivo en el chat.", "Filum stopped a request. Check the chat for details.")}</small>
      )}
    </details>
  );
}

function Invitar({ archivo }: { archivo: string }) {
  const [aviso, avisar] = useState("");
  const [manual, mostrar] = useState("");
  const [ocupado, ocupar] = useState(false);
  async function copiar(codex: boolean) {
    const sesion = sesionActual();
    ocupar(true);
    mostrar("");
    avisar("");
    try {
      const { clave } = await api<{ clave: string }>(
        "/api/conexion/invitar",
        {},
        sesion,
      );
      if (sesion !== sesionActual()) return;
      const url = location.origin + "/mcp?vinculo=" + clave;
      const texto = codex
        ? [
            "codex --sandbox read-only --disable computer_use --disable browser_use",
            "--disable browser_use_external --disable in_app_browser",
            '-c "mcp_servers.filum.url=' + url + '"',
            t("\"Usa el MCP filum para trabajar en esta pizarra. Consulta capacidades y contexto con alcance orientacion. Confirma la seleccion y espera mi peticion. No controles la pantalla ni edites archivos. Para cambios usa proponer_contrato y espera la aprobacion humana.\"", "\"Use the filum MCP server for this board. Call capacidades and contexto with alcance orientacion. Confirm the selection and wait for my request. Do not control the screen or edit files. To make changes use proponer_contrato and wait for human approval.\""),
          ].join(" ")
        : url;
      try {
        await navigator.clipboard.writeText(texto);
        avisar(
          codex
            ? t("Pega el comando en la terminal del proyecto para abrir Codex en lectura.", "Paste the command in the project terminal to open Codex in read-only mode.")
            : t("Pega la dirección en tu cliente MCP.", "Paste the address into your MCP client."),
        );
      } catch {
        mostrar(texto);
        avisar(
          t("Copia el texto seleccionado. ", "Copy the selected text. ") +
            (codex
              ? t("Pégalo en la terminal del proyecto.", "Paste it into your project terminal.")
              : t("Pégalo en tu cliente MCP.", "Paste it into your MCP client.")),
        );
      }
    } catch (e) {
      avisar(String(e));
    } finally {
      ocupar(false);
    }
  }
  return (
    <section className="invitar-chat">
      <h3>
        <span className="archivo-chat">{archivo}</span>
      </h3>
      <CodexDesktop />
      <div className="otros-chats">{t("Otras conexiones", "Other connections")}</div>
      <button disabled={ocupado} onClick={() => void copiar(true)}>
        {t("Copiar inicio para Codex CLI", "Copy Codex CLI command")}
      </button>
      <button disabled={ocupado} onClick={() => void copiar(false)}>
        {t("Copiar enlace para otro agente", "Copy link for another agent")}
      </button>
      {manual && (
        <textarea
          readOnly
          value={manual}
          aria-label={t("Inicio de sesión", "Sign in")}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {aviso && <p role="status">{aviso}</p>}
      <small>
        {t("Estos enlaces son privados y de un uso. Caducan en 3 minutos. El agente conserva sus herramientas externas.", "These links are private and single-use. They expire in 3 minutes. Agents keep their external tools.")}
      </small>
    </section>
  );
}

function Vigencia({ c }: { c: Cliente }) {
  if (c.actividad === "cerrada") return <b>{t("Sesión cerrada", "Session closed")}</b>;
  if (c.excluido) return <b>{t("Chat excluido", "Chat excluded")}</b>;
  const tiempo = c.vigencia_segundos === null ? null : Math.ceil(c.vigencia_segundos / 60) + " min";
  if (!c.permiso) {
    return <span>{t("Solicitud pendiente · ", "Pending request · ")}{tiempo}</span>;
  }
  const actividad = {
    reciente: t("Actividad reciente", "Recent activity"),
    inactiva: t("Sin actividad reciente", "No recent activity"),
    sin_consulta: t("Sin consultas", "No requests"),
  };
  const ultima = c.hace_segundos === null ? undefined
    : t("Última consulta hace ", "Last request ") + c.hace_segundos + t(" s", "s ago");
  return (
    <>
      <b title={ultima}>{actividad[c.actividad]}</b>
      <span>{tiempo === null ? nombreDuracion(c.duracion) : t("Acceso restante · ", "Access left · ") + tiempo}</span>
    </>
  );
}

function Tarjeta({
  c,
  cargar,
  multiples,
  avisarExterno,
  traslado,
}: {
  c: Cliente;
  cargar: () => Promise<void>;
  multiples?: boolean;
  avisarExterno: boolean;
  traslado: (codigo: string) => void;
}) {
  const inicial = c.permiso ?? c.maximo ?? "trabajar";
  const confirmaEnChat = c.permiso === "trabajar" && c.dialogos;
  const [permiso, elegir] = useState<Permiso>(inicial);
  const [duracion, elegirPlazo] = useState<Duracion>(c.permiso ? c.duracion : "sesion");
  const [dialogos, permitir] = useState(confirmaEnChat);
  const [mensaje, avisar] = useState("");
  const [esperando, esperar] = useState(false);
  async function cambiar() {
    esperar(true);
    try {
      const r = await api<{ codigo: string }>("/api/conexion/clientes", {
        id: c.id,
        cambiar: true,
      });
      traslado(r.codigo);
      await cargar();
    } catch (e) {
      avisar(String(e));
    } finally {
      esperar(false);
    }
  }
  async function conceder(
    valor: Permiso | null,
    confirmar = false,
    excluir = false,
  ) {
    esperar(true);
    try {
      await api("/api/conexion/clientes", {
        id: c.id,
        permiso: valor,
        duracion: c.integracion ? undefined : duracion,
        dialogos: confirmar,
        excluir,
      });
      await cargar();
      avisar(valor ? t("Acceso concedido a esta pizarra.", "Board access granted.") : "");
    } catch (e) {
      avisar(String(e));
    } finally {
      esperar(false);
    }
  }
  const actual = c.excluido ? null : c.permiso;
  const cerrado = c.actividad === "cerrada";
  const solicitud = !cerrado && !actual && !c.excluido;
  const opciones = (
    <>
      <PermisoChat
        titulo={actual ? t("Nuevo permiso", "New permission") : t("Permiso en Filum", "Access in Filum")}
        cliente={c.cliente + " " + c.codigo}
        valor={permiso}
        maximo={c.maximo}
        ocupado={esperando}
        elegir={valor => {
          elegir(valor);
          permitir(false);
          avisar("");
        }}
      />
      {!c.integracion && (
        <DuracionChat
          proyecto={false}
          cliente={c.cliente + " " + c.codigo}
          valor={duracion}
          elegir={elegirPlazo}
          ocupado={esperando}
        />
      )}
      {permiso === "trabajar" && (
        <label className="dialogos-mcp">
          <input
            type="checkbox"
            checked={dialogos}
            disabled={esperando}
            onChange={e => permitir(e.target.checked)}
          />
          {t("Quiero aprobar desde el chat", "Let me approve changes in chat")}
        </label>
      )}
    </>
  );
  const aplicar = (
    <button
      className="conceder-chat"
      disabled={esperando}
      onClick={() => void conceder(permiso, permiso === "trabajar" && dialogos)}
    >
      {actual ? t("Actualizar acceso", "Update access") : t("Conectar", "Connect")}
    </button>
  );
  return (
    <article>
      <h3>
        {c.canal?.escritorio
          ? c.integracion && c.integracion !== "codex"
            ? nombreAgente(c.integracion)
            : t("Chat de Codex", "Codex chat")
          : c.cliente}{" "}
        <code>{c.codigo}</code>
      </h3>
      <p className="vigencia-chat"><Vigencia c={c} /></p>
      {actual && !cerrado && (
        <>
          <p className="permiso-actual">
            <strong>{t("Acceso actual · ", "Current access · ")}{nombrePermiso(actual)}</strong>
            <span>{alcance(actual)}</span>
            {confirmaEnChat && <span>{t("Puedes aprobar desde este chat.", "You can approve changes in this chat.")}</span>}
          </p>
          {c.canal && <EstadoCanal canal={c.canal} />}
        </>
      )}
      {!cerrado && (
        actual || c.excluido ? (
          <details className="ajuste-chat" onToggle={e => {
            if (!e.currentTarget.open) {
              elegir(inicial);
              permitir(confirmaEnChat);
            }
          }}>
            <summary>{t("Ajustar acceso", "Adjust access")}</summary>
            {opciones}
            {(actual !== permiso || confirmaEnChat !== dialogos || duracion !== c.duracion) && aplicar}
          </details>
        ) : opciones
      )}
      {!cerrado && !c.excluido && !c.controles_observados && (
        <details className="control-externo">
          <summary>
            <span role={avisarExterno ? "status" : undefined}>
              {t("El editor externo tiene sus propios permisos", "The external editor has its own permissions")}
            </span>
          </summary>
          <p>
            {t("El chat puede editar archivos fuera de Filum incluso con acceso de lectura aquí. En Historial puedes ver qué cambios comprobó Filum.", "The chat can edit files outside Filum even with view-only access here. History shows which changes Filum verified.")}
          </p>
        </details>
      )}
      {actual && !cerrado && c.controles_observados && (
        <small className="control-probado">
          {t("Controles de mensaje y herramienta observados", "Message and tool controls observed")}
        </small>
      )}
      <div className="acciones-chat">
        {solicitud && aplicar}
        {actual && multiples && c.movil && !cerrado && (
          <button disabled={esperando} onClick={() => void cambiar()}>
            {t("Cambiar de pizarra", "Switch board")}
          </button>
        )}
        {(actual || solicitud) && (
          <button disabled={esperando} onClick={() => void conceder(null)}>
            {actual ? t("Retirar acceso", "Revoke access") : t("Denegar", "Deny")}
          </button>
        )}
        {c.integracion && !c.excluido && !cerrado && (
          <button disabled={esperando} onClick={() => void conceder(null, false, true)}>
            {t("Excluir este chat", "Exclude this chat")}
          </button>
        )}
      </div>
      {mensaje && <small role="status">{mensaje}</small>}
    </article>
  );
}

function ProyectoDelChat() {
  const disponible = usarRepositorio();
  return disponible ? (
    <p>
      {t("Proyecto vinculado ·", "Linked project ·")} <strong>{ramaVisible(ramaDestino())}</strong>{t(". El dibujo se guarda en su carpeta original.", ". The board stays in its original folder.")}
    </p>
  ) : (
    <VincularProyecto />
  );
}

export function clientesMcp() {
  const raiz = createRoot(document.getElementById("clientesMcp")!);
  const dialogo = document.getElementById("conexionLocal") as HTMLDialogElement;
  const boton = document.getElementById("estadoMcp")!;
  const acceso = document.getElementById("agenteProyecto")!;
  acceso.onclick = () => boton.click();
  const avisados = new Set<string>();
  const visibles = new Set<string>();
  const aviso = document.createElement("div");
  aviso.className = "aviso-canal";
  aviso.setAttribute("role", "status");
  let plazo = 0;
  const mensajeExterno = () =>
    t("Este chat puede editar archivos fuera de Filum. En Historial verás los cambios que Filum pudo comprobar.", "This chat can edit files outside Filum. History shows which changes Filum verified.");
  let secuencia = 0;
  let traslado = "";
  let gestionandoProyecto = false;
  async function cargar() {
    const n = ++secuencia;
    try {
      const v = await api<Lista>("/api/conexion/clientes");
      if (n !== secuencia) return;
      const pendientes = v.clientes.filter(
        (c) => !c.permiso && !c.excluido && c.actividad!=="cerrada",
      ).length;
      const conectado = v.proyecto?.clientes.some((c) => c.vigente);
      const vinculados = v.clientes.filter((c) => c.permiso && c.actividad==="reciente").length;
      boton.dataset.activo=String(vinculados>0);
      const estado = pendientes
        ? t("Elegir chat", "Choose chat")
        : vinculados
          ? vinculados === 1
            ? "1 chat"
            : vinculados + " chats"
          : conectado
            ? t("Acceso configurado", "Access configured")
            : v.proyecto?.clientes.length
              ? t("Renovar acceso", "Renew access")
              : t("Conectar agente", "Connect agent");
      acceso.hidden = !v.proyecto || !v.archivo;
      acceso.dataset.activo = String(!!vinculados);
      acceso.textContent = v.proyecto?.nombre + " · " + estado;
      acceso.title = [v.proyecto?.nombre, v.archivo, estado].join(" · ");
      // El chat guiado muestra su propia lectura. Los clientes convencionales
      // sólo cuentan con el indicador de última consulta del servidor.
      document.getElementById("actividadMcp")!.hidden = v.clientes.length > 0;
      const sinControl = v.clientes.filter(
        (c) => c.permiso && !c.controles_observados,
      );
      boton.toggleAttribute("data-externo", sinControl.length > 0);
      const nuevos = sinControl.filter((c) => !avisados.has(c.id));
      if (nuevos.length) {
        for (const c of nuevos) {
          avisados.add(c.id);
          if (dialogo.open) visibles.add(c.id);
        }
        if (!dialogo.open) {
          // El área libre cambia de tamaño al abrir un contrato o mover el panel.
          (document.querySelector(".papel") ?? document.body).append(aviso);
          aviso.textContent = mensajeExterno();
          window.clearTimeout(plazo);
          plazo = window.setTimeout(() => (aviso.textContent = ""), 9000);
        }
      }
      if (!sinControl.length || dialogo.open) aviso.textContent = "";
      boton.toggleAttribute("data-pendiente", pendientes > 0);
      boton.title = v.clientes
        .map((c) => c.cliente + " · " + (c.permiso ? nombrePermiso(c.permiso) : t("Espera conexión", "Waiting to connect")))
        .join("\n");
      // Al desconectar un proyecto puede quedar una solicitud de chat.
      // Conserva a la vista los ajustes hasta que la persona cierre el panel.
      if (dialogo.open && v.proyecto?.clientes.length) gestionandoProyecto = true;
      const agrupar = v.clientes.length > 0 && !gestionandoProyecto;
      if (dialogo.open)
        raiz.render(
          <>
            {v.archivo && !tieneRepo() && (
              <ProyectoDelChat key={sesionActual()} />
            )}
            {v.clientes.length > 0 && (
              <p className="pizarra-chat">{t("Pizarra", "Board")} · <strong>{v.archivo}</strong></p>
            )}
            {v.carpeta && <p className="carpeta-chat">{t("Carpeta","Folder")} · <code>{rutaVisible(v.carpeta)}</code></p>}
            {pendientes > 0 && <p>{t("Comprueba que el código coincida con el de tu chat.", "Check that the code matches the one in your chat.")}</p>}
            {traslado &&
              v.clientes.some((c) => c.codigo === traslado && !c.permiso) && (
                <p className="paso-chat" role="status">
                  {t("Elige Conectar en la otra pizarra para el código", "Choose Connect on the other board for code")}{" "}
                  <code>{traslado}</code>{t(". El acceso anterior terminó.", ". Previous access has ended.")}
                </p>
              )}
            {v.clientes.map((c) => (
              <Tarjeta
                key={[c.id, c.permiso, c.duracion, c.maximo, c.dialogos, c.excluido].join("-")}
                avisarExterno={visibles.has(c.id)}
                c={c}
                cargar={cargar}
                multiples={v.multiples}
                traslado={(codigo) => {
                  traslado = codigo;
                }}
              />
            ))}
            {v.archivo ? (
              <details className="otras-conexiones" open={!agrupar}>
                <summary hidden={!agrupar}>
                  {t("Conectar otro chat", "Connect another chat")}
                </summary>
                {v.proyecto && (
                  <ConectarAgente
                    key={sesionActual()}
                    proyecto={v.proyecto}
                    cargar={cargar}
                  />
                )}
                <details open={!v.proyecto}>
                  <summary hidden={!v.proyecto}>
                    {t("Nuevo chat · carpeta aparte o enlace", "New chat · separate folder or link")}
                  </summary>
                  <Invitar key={sesionActual()} archivo={v.archivo} />
                </details>
              </details>
            ) : (
              <p>{t("Abre una pizarra antes de conectar el chat.", "Open a board before connecting your chat.")}</p>
            )}
          </>,
        );
    } catch {
      acceso.dataset.activo=boton.dataset.activo="false";
      if (dialogo.open)
        raiz.render(
          <p role="alert">{t("No se pudieron consultar las conexiones.", "Could not load connections.")}</p>,
        );
    }
  }
  dialogo.addEventListener("close", () => {
    gestionandoProyecto = false;
    visibles.clear();
    raiz.render(null);
  });
  boton.addEventListener("click", () => void cargar());
  window.addEventListener("filum-idioma", () => void cargar());
  window.setInterval(() => {
    if (
      !document.hidden &&
      (dialogo.open || document.body.classList.contains("con-documento"))
    )
      void cargar();
  }, 2400);
}
