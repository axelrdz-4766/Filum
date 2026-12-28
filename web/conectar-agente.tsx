// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t } from "./idioma";
import React, { useState } from "react";
import { DuracionChat, nombreDuracion, PermisoChat, type Duracion, type Permiso } from "./permiso-chat";
import { api } from "./beta";
import { sesionActual } from "./compartir";

const guias: Record<string, { nombre: string; paso: string }> = {
  codex: {
    nombre: "Codex Desktop",
    get paso() { return t("Elige esta carpeta en Codex. En Ajustes → Hooks, revisa los dos controles de filum_proyecto. Si ya están activos, sigue con el chat.", "Pick this folder in Codex. Under Settings → Hooks, check the two filum_proyecto controls. If they’re already active, continue in the chat."); },
  },
  cursor: {
    nombre: "Cursor",
    get paso() { return t("Abre sólo la carpeta del proyecto en Cursor. En sus ajustes revisa filum_proyecto y los controles. Si tu versión no los admite, usa la conexión de MCP local.", "Open just the project folder in Cursor. Check filum_proyecto and its controls in Settings. If your version does not support them, connect via local MCP."); },
  },
  gemini: {
    nombre: "Gemini CLI",
    get paso() { return t("Vuelve a abrir Gemini CLI en tu carpeta. Comprueba en /mcp que está conectado filum_proyecto y en /hooks que ambos controles están activos.", "Reopen Gemini CLI in your folder. Check /mcp for the filum_proyecto connection and /hooks for both active controls."); },
  },
  claude: {
    nombre: "Claude Code",
    get paso() { return t("Reinicia Claude Code en este proyecto. Revisa filum_proyecto en /mcp y los controles en /hooks.", "Restart Claude Code in this project. Check filum_proyecto in /mcp and both controls in /hooks."); },
  },
};
export function nombreAgente(cliente: string) {
  return guias[cliente]?.nombre ?? cliente;
}
export type Proyecto = {
  nombre: string;
  clientes: {
    modo: string;
    guardada?: string;
    cliente: string;
    permiso: Permiso;
    vigente: boolean;
    duracion: Duracion;
  }[];
};
export function ConectarAgente({
  proyecto,
  cargar,
}: {
  proyecto: Proyecto;
  cargar: () => Promise<void>;
}) {
  const [abierto, abrir] = useState(false);
  const [cliente, elegir] = useState(proyecto.clientes[0]?.cliente ?? "codex");
  const [permiso, acceso] = useState<Permiso>("trabajar");
  const [modo, fijar] = useState("automatica");
  const [plazo, elegirPlazo] = useState<Duracion>("sesion");
  const duracion = modo === "permanente" && plazo === "sesion" ? "minutos" : plazo;
  const [espera, esperar] = useState(false);
  const [error, fallo] = useState("");
  const [nuevo, indicar] = useState(false);
  const adicionales = Object.keys(guias).filter(
    (k) => !proyecto.clientes.some((c) => c.cliente === k),
  );
  function seleccionar(id: string) {
    const actual = proyecto.clientes.find((c) => c.cliente === id);
    elegir(id);
    acceso(actual?.permiso ?? "trabajar");
    elegirPlazo(actual?.duracion ?? "sesion");
    fijar(actual?.modo ?? "automatica");
    indicar(false);
    fallo("");
  }
  async function cambiar(activar: boolean, detener = false) {
    esperar(true);
    fallo("");
    const sesion = sesionActual();
    try {
      await api(
        "/api/conexion/proyecto",
        { activar, cliente, permiso, modo, detener, duracion },
        sesion,
      );
      if (sesion !== sesionActual()) return;
      if (!activar)
        seleccionar(
          proyecto.clientes.find((c) => c.cliente !== cliente)?.cliente ??
            "codex",
        );
      abrir(false);
      indicar(activar && !vinculo);
      await cargar();
    } catch (e) {
      fallo(e instanceof Error ? e.message : String(e));
    } finally {
      esperar(false);
    }
  }
  const vinculo = proyecto.clientes.find((c) => c.cliente === cliente);
  return (
    <section className="enlace-proyecto" aria-label={t("Agente del proyecto", "Project agent")}>
      <div className="titulo-agente">
        <strong>{proyecto.nombre}</strong>
        {vinculo && (
          <span role="status">
            {vinculo.vigente ? t("Proyecto conectado", "Project connected") : t("Acceso caducado", "Access expired")}
          </span>
        )}
      </div>
      {vinculo && !abierto ? (
        <>
          <p>
            {proyecto.clientes.length > 1 ? (
              <select
                aria-label={t("Conexiones activas", "Active connections")}
                disabled={espera}
                value={cliente}
                onChange={(e) => seleccionar(e.target.value)}
              >
                {proyecto.clientes.map((c) => (
                  <option value={c.cliente} key={c.cliente}>
                    {nombreAgente(c.cliente)}
                  </option>
                ))}
              </select>
            ) : (
              nombreAgente(cliente)
            )}{" "}
            ·{" "}
            <span>
              {vinculo.modo === "individual"
                ? t("Individual", "Individual")
                : vinculo.modo === "permanente"
                  ? t("Consultar al cerrar", "Read after closing")
                  : t("Automática", "Automatic")}
            </span>{" "}
            · {nombreDuracion(vinculo.duracion)}
          </p>
          {vinculo.vigente && vinculo.guardada && (
            <p>
              {t("Al cerrar Filum se puede consultar", "When Filum is closed, the chat can read")}{" "}
              <strong>{vinculo.guardada}</strong> {t("tal como lo guardaste. Para aprobar cambios, vuelve a abrirlo.", "as last saved. Reopen it to approve changes.")}
            </p>
          )}
          {nuevo && (
            <div className="paso-chat">
              <b>{t("Un paso en", "One step in")} {nombreAgente(cliente)}</b>
              <p>
                {guias[cliente].paso} {t("Abre un chat nuevo en esta carpeta y pregunta «¿Qué tengo seleccionado?».", "Open a new chat in this folder and ask “What have I selected?”")}
              </p>
            </div>
          )}
          <div className="opciones-agente">
            {vinculo.guardada && (
              <button
                type="button"
                disabled={espera}
                onClick={() => void cambiar(false, true)}
              >
                {t("Detener al cerrar", "Stop on close")}
              </button>
            )}
            <button
              type="button"
              disabled={espera}
              onClick={() => {
                seleccionar(cliente);
                abrir(true);
              }}
            >
              {vinculo.vigente ? t("Ajustar conexión", "Adjust connection") : t("Renovar acceso", "Renew access")}
            </button>
            <button
              type="button"
              disabled={espera}
              onClick={() => void cambiar(false)}
            >
              {t("Desconectar proyecto", "Disconnect project")}
            </button>
            {!!adicionales.length && (
              <button
                type="button"
                disabled={espera}
                onClick={() => {
                  seleccionar(adicionales[0]);
                  abrir(true);
                }}
              >
                {t("Conectar otro agente", "Connect another agent")}
              </button>
            )}
          </div>
        </>
      ) : abierto ? (
        <>
          <label>
            {t("Cliente del proyecto", "Project client")}
            <select
              disabled={espera}
              value={cliente}
              onChange={(e) => seleccionar(e.target.value)}
            >
              {(vinculo ? [cliente] : adicionales).map((id) => (
                <option value={id} key={id}>
                  {nombreAgente(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Activación", "Activation")}
            <select value={modo} onChange={(e) => fijar(e.target.value)}>
              <option value="automatica">{t("Automática por proyecto", "Automatic for this project")}</option>
              <option value="permanente">
                {t("Consultar al cerrar", "Read after closing")}
              </option>
              <option value="individual">{t("Individual por conversación", "Individual for each conversation")}</option>
            </select>
          </label>
          <small>
            {modo === "permanente"
              ? t("Al cerrar, el chat puede leer este archivo guardado hasta que caduque el permiso. Para editar o aprobar, abre la pizarra.", "After you close the board, the chat can read this saved file until access expires. Open the board to edit or approve.")
              : modo === "individual"
                ? t("Pide en tu chat que consulte Filum. Después elige Conectar junto a su código. Los demás chats quedan libres.", "Ask your chat to check Filum. Then select Connect next to its code. Other chats stay independent.")
                : t("Los chats de esta copia se conectan mientras Filum está abierto. Si hay varias pizarras, elige una por chat.", "Chats in this copy connect while Filum is open. If multiple boards are open, choose one per chat.")}
          </small>
          {cliente === "cursor" && (
            <small>
              {modo === "permanente"
                ? t("Consultar al cerrar necesita que Cursor inicie el conector local. Este ajuste afecta a sus proyectos en este equipo.", "Reading after you close Filum requires Cursor to launch the local connector. This setting affects Cursor projects on this device.")
                : t("Cursor usa la dirección de la aplicación abierta. Si otro proyecto permite consultar al cerrar, Cursor tendrá que iniciar el conector local.", "Cursor uses the open app’s address. If another project allows reading after closing, Cursor must launch the local connector.")}
            </small>
          )}
          <PermisoChat
            titulo={t("Permiso en Filum", "Access in Filum")}
            valor={permiso}
            elegir={acceso}
            ocupado={espera}
          />
          <DuracionChat
            proyecto
            valor={duracion}
            elegir={elegirPlazo}
            ocupado={espera}
            lecturaAlCerrar={modo === "permanente"}
          />
          <p>
            {t("Filum añade un conector local y dos controles a tu perfil de", "Filum adds a local connector and two controls to your profile in")}{" "}
            {nombreAgente(cliente)}{t(". Se activan al abrir este proyecto. Puedes retirarlos aquí.", ". They turn on when you open this project. You can remove them here.")}
          </p>
          <div className="opciones-agente">
            <button
              type="button"
              disabled={espera}
              className="activar"
              onClick={() => void cambiar(true)}
            >
              {espera ? t("Conectando…", "Connecting…") : t("Activar para este proyecto", "Enable for this project")}
            </button>
            <button
              type="button"
              disabled={espera}
              onClick={() => {
                seleccionar(proyecto.clientes[0]?.cliente ?? "codex");
                abrir(false);
              }}
            >
              {t("Cancelar", "Cancel")}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {t("Usa el chat de tu proyecto para mostrar un paso o pedir un cambio sin salir de esta pizarra.", "Use your project chat to show a step or request a change without leaving this board.")}
          </p>
          <button type="button" className="activar" onClick={() => abrir(true)}>
            {t("Conectar mi agente", "Connect my agent")}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
