// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t, idioma } from "./idioma";
// Los botones y el chat son canales independientes.
export type Tipo = "codex" | "claude" | "gemini" | "api" | "ollama";
export type Perfil = {
  id: string;
  nombre: string;
  tipo: Tipo;
  modelo: string;
  destino_visible: string;
  ubicacion?: string;
  credencial: "llavero" | "entorno" | "temporal" | "ninguna";
  temporal_presente: boolean;
  proveedor: string;
  max_llamadas: number;
  max_salida: number;
};
type Uso = {
  llamadas: number;
  bytes_recibidos: number;
  usos_informados: number;
  tokens_entrada: number | null;
  tokens_salida: number | null;
};
export type Modo = "controlado" | "asistido" | "directo";
export const modos: Record<Modo, string> = {
  get controlado() { return t("Controlado", "Controlled"); },
  get asistido() { return t("YOLO asistido", "Assisted YOLO"); },
  get directo() { return t("YOLO directo", "Direct YOLO"); },
};
export type Estado = {
  ultima?: { perfil: string; operacion: string; uso: Uso };
  perfiles: Perfil[];
  proyecto: string;
  activo?: string;
  preferido?: string;
  modo: Modo;
  alcance_modo?: {
    sesion: string;
    documento_id: string;
    rama: string;
    proyecto: string;
    perfil_id: string;
  } | null;
  mensaje: string;
  operaciones: {
    id: string;
    operacion: string;
    agente: string;
    detenido: boolean;
    uso: Uso;
  }[];
};
let actual: Estado | undefined;
export function nombrePerfil() {
  return (
    actual?.perfiles.find((p) => p.id === actual?.activo)?.nombre ??
    (actual ? t("Agente sin vincular", "No agent connected") : "Codex")
  );
}
export function modoDeSesion(sesion: string): Modo {
  return actual?.alcance_modo?.sesion === sesion ? actual.modo : "controlado";
}
let consulta = 0;
export async function perfiles(cambio?: object) {
  const secuencia = ++consulta;
  const esModo = cambio && "accion" in cambio && cambio.accion === "autonomia";
  const r = await fetch(
    esModo ? "/api/agentes/autonomia" : "/api/agentes",
    cambio
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Filum-Idioma": idioma() },
          body: JSON.stringify(cambio),
        }
      : { cache: "no-store", headers: { "X-Filum-Idioma": idioma() } },
  );
  if (!r.ok) throw Error(await r.text());
  const valor: Estado = await r.json();
  if (secuencia !== consulta && !cambio) return actual ?? valor;
  actual = valor;
  mostrarPerfil(valor);
  return valor;
}
window.addEventListener("filum-idioma", () => { if (actual) mostrarPerfil(actual); });
function mostrarPerfil(valor: Estado) {
  const modo = document.getElementById("modoActivo");
  if (modo) {
    modo.hidden = valor.modo === "controlado";
    modo.textContent = modos[valor.modo];
    modo.dataset.modo = valor.modo;
    modo.title =
      modos[valor.modo] + " · " + nombrePerfil() + " · " + valor.proyecto;
  }
  const boton = document.getElementById("configuracion");
  if (boton) {
    boton.title = t("Configuración · ", "Settings · ") + nombrePerfil();
    boton.dataset.estado = valor.operaciones.length
      ? "ocupado"
      : valor.activo
        ? "listo"
        : "falta";
  }
}
