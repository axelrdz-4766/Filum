import { t } from "./idioma";
import type { Documento, Paso } from "./beta";

// La invitación a recorrer sólo vale para la apertura que la solicitó.
const pendientes = new WeakSet<Documento>();

export function pedido(practica = false): Documento {
  const paso = (
    id: string,
    nombre: string,
    x: number,
    y: number,
    regla: string,
    tipo: Paso["tipo"] = "accion",
  ): Paso => ({ id, nombre, x, y, regla, tipo, motivo: "", fuente: "", borrador: "" });
  const flecha = (desde: string, hasta: string, etiqueta = "") => ({
    id: desde + "-" + hasta,
    desde,
    hasta,
    etiqueta,
  });
  const d: Documento = {
    id: crypto.randomUUID(),
    formato: 7,
    pasos: [
      paso("pedido", t("Recibir pedido", "Receive order"), 60, 270, t("Una persona pide que le enviemos un paquete.", "Someone asks us to send a package.")),
      paso(
        "datos",
        t("¿Está completo?", "Is it complete?"),
        355,
        262,
        t("El pedido necesita una dirección de entrega.", "The order needs a delivery address."),
        "decision",
      ),
      paso(
        "consulta",
        t("Pedir los datos", "Ask for details"),
        670,
        270,
        t("Avisamos a la persona de que falta su dirección.", "Tell the customer the address is missing."),
      ),
      paso(
        "corregir",
        t("Corregir pedido", "Correct order"),
        670,
        82,
        t("La persona completa los datos. Volvemos a comprobarlos antes de enviar.", "The customer fills in the details. We check again before shipping."),
      ),
      paso(
        "preparar",
        t("Preparar paquete", "Pack order"),
        355,
        472,
        t("El equipo prepara el pedido y escribe la dirección.", "The team packs the order and writes the address."),
      ),
      paso("entregar", t("Entregar pedido", "Deliver order"), 670, 472, t("La persona recibe el paquete.", "The customer receives the package."), "resultado"),
    ],
    conexiones: [
      flecha("pedido", "datos"),
      flecha("datos", "consulta", "No"),
      flecha("consulta", "corregir"),
      flecha("corregir", "datos", t("Volver a revisar", "Check again")),
      flecha("datos", "preparar", t("Sí", "Yes")),
      flecha("preparar", "entregar"),
    ],
  };
  if (practica) {
    const decision = d.pasos.find((p) => p.id === "datos")!;
    decision.regla =
      t("Práctica · Alguien escribió tres espacios en la dirección. ¿Prepararías el paquete?", "Practice · Someone entered three spaces for the address. Would you pack the order?");
    decision.fuente = "pedidos.mjs";
    decision.borrador =
      t("Al revisar un pedido, si la dirección solo tiene espacios, pide los datos. Con una dirección válida sigue preparando el paquete. Conserva las respuestas actuales si no hay dirección. Usa las pruebas de pedidos existentes, sin modificarlas.", "When checking an order, ask for details if the address contains only spaces. With a valid address, keep packing the order. Preserve the current responses for a missing address. Run the existing order tests without modifying them.");
  }
  pendientes.add(d);
  return d;
}
export function inicioEjemplo(doc: Documento) {
  if (pendientes.delete(doc)) return "datos";
}
