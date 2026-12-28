// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
export type Idioma = "es" | "en";
export type Preferencia = Idioma | "auto";

function leer(valor: unknown): Preferencia {
  return valor === "es" || valor === "en" ? valor : "auto";
}
let actual = leer(typeof document === "undefined" ? undefined : document.documentElement.dataset.idioma);
export function preferencia() { return actual; }
export function idioma(): Idioma {
  if (actual !== "auto") return actual;
  return /^es(?:-|$)/i.test(globalThis.navigator?.language) ? "es" : "en";
}
export function t(es: string, en: string) { return idioma() === "es" ? es : en; }

// Los marcadores internos incluyen espacios, imposibles en un nombre de rama de Git.
export function ramaVisible(rama: string) {
  if (rama === "Archivo local") return t("Archivo local", "Local file");
  return rama.replace(/^HEAD separado · /, t("HEAD separado · ", "Detached HEAD · "));
}

export async function elegirIdioma(valor: string) {
  const siguiente = leer(valor);
  const respuesta = await fetch("/api/idioma", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(siguiente),
  });
  if (!respuesta.ok || await respuesta.json() !== siguiente) throw new Error("idioma");
  actual = siguiente;
  window.dispatchEvent(new Event("filum-idioma"));
}

// Vincula sólo la plantilla inicial, antes de insertar contenido del proyecto.
export function traducirPlantilla(mensajes: Readonly<Record<string, string>>) {
  const enlaces: (() => void)[] = [];
  const nodos = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  while (nodos.nextNode()) {
    const nodo = nodos.currentNode;
    const es = nodo.nodeValue ?? "";
    const clave = es.trim();
    if (Object.hasOwn(mensajes, clave)) {
      const en = es.replace(clave, mensajes[clave]);
      enlaces.push(() => { nodo.nodeValue = t(es, en); });
    }
  }
  for (const atributo of ["title", "aria-label", "placeholder"]) {
    for (const elemento of Array.from(document.querySelectorAll("[" + atributo + "]"))) {
      const es = elemento.getAttribute(atributo)!;
      if (Object.hasOwn(mensajes, es)) {
        const en = mensajes[es];
        enlaces.push(() => {
          const valor = elemento.getAttribute(atributo);
          if (valor === es || valor === en) elemento.setAttribute(atributo, t(es, en));
        });
      }
    }
  }
  function aplicar() {
    document.documentElement.lang = idioma();
    document.documentElement.dataset.idioma = actual;
    for (const escribir of enlaces) escribir();
  }
  window.addEventListener("filum-idioma", aplicar);
  aplicar();
}
