import { t } from "./idioma";
import type { Recibo } from "./recibos";
export const etiquetas: Record<string, string> = {
  get preparando() { return t("Preparando la copia de trabajo", "Preparing the working copy"); },
  get decision_pendiente() { return t("Hay una decisión pendiente en este contrato", "There is a decision pending in this contract"); },
  get esperando_parche() { return t("Esperando el primer parche del chat", "Waiting for the first patch from chat"); },
  get codex() { return t("El agente está preparando el parche", "The agent is preparing the patch"); },
  get fallo() { return t("Falló la ejecución", "Run failed"); },
  get interrumpido() { return t("Ejecución interrumpida", "Run interrupted"); },
  get parche_recibido() { return t("Primer parche recibido", "First patch received"); },
  get aplicando() { return t("Integrando tus cambios y los del parche", "Integrating your changes and the patch"); },
  get aplicado() { return t("Parche aplicado", "Patch applied"); },
  get aislado_fallido() { return t("Falló una prueba · propuesta aislada", "A test failed · isolated proposal"); },
  get aislado_pendiente() { return t("Propuesta aislada · falta comprobar", "Isolated proposal · needs checking"); },
  get conflicto() { return t("Hay cambios superpuestos", "There are overlapping changes"); },
  get pruebas_pendientes() { return t("Parche aplicado · comprobación pendiente", "Patch applied · checks pending"); },
  get verificando() { return t("Comprobando el código aplicado", "Checking the applied code"); },
  get comprobado() { return t("Criterios comprobados", "Criteria checked"); },
  get pruebas_fallidas() { return t("Parche aplicado · fallaron las pruebas", "Patch applied · tests failed"); },
};
export function trabajando(estado: string) {
  return [
    "codex",
    "preparando",
    "aplicando",
    "verificando",
    "aplicado",
    "parche_recibido",
    "esperando_parche",
  ].includes(estado);
}
export function tono(estado: string) {
  if (trabajando(estado)) return "activo";
  if (estado === "comprobado") return "listo";
  if (estado === "fallo" || estado === "pruebas_fallidas" || estado === "aislado_fallido") return "error";
  return "pendiente";
}
export function textoResultado(r: Recibo) {
  const aprobados = r.criterios.filter((k) => k.estado === "pasó").length;
  const fallos = r.criterios.filter((k) => k.estado === "falló").length;
  const pendientes = r.criterios.length - aprobados - fallos;
  if (r.criterios.length === 1) {
    return aprobados
      ? t("Criterio superado · 1 de 1", "Criterion passed · 1 of 1")
      : fallos
        ? t("El criterio falló", "The criterion failed")
        : t("Criterio pendiente", "Criterion pending");
  }
  return [
    aprobados + t(" de ", " of ") + r.criterios.length + t(" criterios superados", " criteria passed"),
    fallos === 1 ? t("1 fallo", "1 failure") : fallos ? fallos + t(" fallos", " failures") : "",
    pendientes === 1 ? t("1 pendiente", "1 pending") : pendientes ? pendientes + t(" pendientes", " pending") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function estadoVisible(estado: string) {
  return estado === "pasó" ? t("pasó", "passed") : estado === "falló" ? t("falló", "failed") : estado === "pendiente" ? t("pendiente", "pending") : estado === "aceptada" ? t("aceptada", "accepted") : estado === "rechazada" ? t("rechazada", "rejected") : estado;
}
