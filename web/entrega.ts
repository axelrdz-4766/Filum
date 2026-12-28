// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { estadoVisible } from "./resultado";
import { t, idioma, ramaVisible } from "./idioma";
import type { Contenido, Origen } from "./contratos";
import type { ComparacionBreve } from "./fragmento-entrega";
import type { Recibo } from "./recibos";

export const lugares = ["carpeta", "indice", "commit"] as const;
export type Lugar = (typeof lugares)[number];
export type ArchivoComparado = {
  ruta: string;
  estado: string;
  probada?: string | null;
  destino?: string | null;
};
export type Destino = {
  estado:
    | "coincide"
    | "difiere"
    | "no_disponible"
    | "sin_referencia"
    | "inestable";
  motivo?: string;
  referencia?: string;
  huella?: string;
  archivos: ArchivoComparado[];
  diferencias?: { total: number; rutas: string[] } | null;
  entradas?: Record<string, ArchivoComparado[]>;
  balance: "coincide" | "historico" | "revisar";
  cobertura: { id: string; estado: string }[];
};
export type IntentoBreve = Pick<Recibo, "intento" | "estado" | "revision"> & {
  cuando_ms: number | null;
};
export type RevisionEntrega = Pick<
  Recibo,
  | "intento"
  | "contrato"
  | "revision"
  | "sello"
  | "captura"
  | "arbol"
  | "probado"
  | "criterios"
  | "aceptacion_humana"
> & {
  fragmento?: ComparacionBreve;
  resultado_original: string;
  resultado_visible?: { resumen:string;verificacion:string;recorrido:{estado:string;resumen:string} };
  documento_id: string;
  consultado_ms: number;
  commit_solicitado: string | null;
  base: Recibo["probado"] | null;
  destinos: Record<Lugar, Destino>;
  exportacion: { estado: string; ruta?: string };
  evidencia_local?: boolean | null;
  material_local?: {estado:string};
  primera_diferencia?: {tipo:"archivo"|"entrada";ruta:string}|null;
  acuerdo?: Pick<
    Contenido,
    "cambio" | "conservar" | "motivo" | "salidas" | "impacto"
  > & { vigente: number; origenes: Origen[] };
  parches: {
    primero?: string;
    aplicado?: string;
    adicionales: string[];
    sin_cambio: string[];
  };
  avisos: string[];
  historial: {
    total: number;
    desde: number;
    siguiente: number | null;
    intentos: IntentoBreve[];
    contradicciones: number;
    ejemplo_contradiccion?: {
      intento: string;
      criterio: string;
      mismo_contenido: boolean;
    };
    posteriores: number;
    ejemplo_posterior?: IntentoBreve;
    sin_orden: number;
    ejemplo_pendiente?: { intento: string; criterio: string };
  };
};
export function nombre(l: Lugar, v: RevisionEntrega) {
  return l === "carpeta"
    ? t("Mi carpeta", "My folder")
    : l === "indice"
      ? t("Preparado en Git", "Staged in Git")
      : v.commit_solicitado
        ? t("Otro commit", "Another commit")
        : t("Último commit", "Latest commit");
}
export function fecha(ms?: number | null) {
  return ms
    ? new Date(ms).toLocaleString(idioma() === "es" ? "es-MX" : "en-US", {
        dateStyle: "medium",
        timeStyle: "medium",
      })
    : t("Sin fecha registrada", "No date recorded");
}
export const contenido: Record<Destino["estado"], string> = {
  get coincide() { return t("Coincide", "Matches"); },
  get difiere() { return t("Difiere", "Differs"); },
  get no_disponible() { return t("Sin acceso", "No access"); },
  get sin_referencia() { return t("Sin referencia", "No reference"); },
  get inestable() { return t("Cambió al leer", "Changed while reading"); },
};
export const cobertura: Record<string, string> = {
  get coincide() { return t("Mismo contenido", "Same content"); },
  get fallo_registrado() { return t("Falló en la prueba", "Failed in the test"); },
  get sin_prueba() { return t("Falta comprobar", "Needs checking"); },
  get historico() { return t("Acuerdo anterior", "Previous agreement"); },
  get sin_contraste() { return t("Falta comprobar aquí", "Needs checking here"); },
  get revisar_entrada() { return t("Revisar archivo generado", "Review generated file"); },
};
export const entradas: Record<string, string> = {
  get coincide() { return t("Coincide", "Matches"); },
  get difiere() { return t("Cambió", "Changed"); },
  get ausente() { return t("Falta", "Missing"); },
  get inaccesible() { return t("No se puede leer", "Cannot read"); },
  get sin_referencia() { return t("Sin referencia", "No reference"); },
  get modo_distinto() { return t("Permisos o tipo distintos", "Different permissions or type"); },
};
export const evidencia: Record<string, string> = {
  get integra() { return t("Huellas verificadas", "Hashes verified"); },
  get ausente() { return t("Sin exportar en esta copia", "Not exported in this copy"); },
  get incompleta() { return t("Registro incompleto", "Incomplete record"); },
  get alterada() { return t("Faltan archivos o cambiaron", "Files missing or changed"); },
  get inestable() { return t("Cambió al leer", "Changed while reading"); },
  get ilegible() { return t("No se puede leer", "Cannot read"); },
  get no_disponible() { return t("Sin repositorio vinculado", "No repository linked"); },
};
export function evidenciaPrivada(v: RevisionEntrega) {
  const estado = v.material_local?.estado ?? (v.evidencia_local == null
    ? "ausente" : v.evidencia_local ? "integra" : "alterada");
  return t("Evidencia local · ", "Local evidence · ") + (estado === "ausente"
    ? t("Sin archivos privados en esta copia", "No private files in this copy")
    : evidencia[estado]);
}
export function primeraDiferencia(v: RevisionEntrega) {
  const f=v.primera_diferencia;
  if (!f) return "";
  return (f.tipo==="entrada"
    ? t("Entrada distinta en tu carpeta · ","Different input in your folder · ")
    : t("Primera diferencia en tu carpeta · ", "First difference in your folder · ")) + f.ruta;
}
export function advertencias(v: RevisionEntrega) {
  const h = v.historial;
  const mensajes: Record<string, string> = {
    otra_revision:
      t("Ahora rige r", "Now active r") +
      v.acuerdo?.vigente +
      t(". Este intento pertenece a r", ". This attempt belongs to r") +
      v.revision +
      ".",
    sin_acuerdo: t("Falta el acuerdo de este resultado en el dibujo.", "The agreement for this result is missing from the drawing."),
    solo_recibo:
      t("Sólo está el recibo. Faltan los registros que permiten comprobarlo.", "Only the receipt is available. The records needed to check it are missing."),
    revisar_exportacion:
      t("Revisa la copia de evidencia guardada en el repositorio. Falta algo o cambió.", "Review the evidence copy saved in the repository. Something is missing or changed."),
    revisar_local: t("Los archivos del intento local ya no respaldan el recibo.", "The local attempt files no longer support the receipt."),
    resumen_incoherente: t("El resumen contradice los resultados por criterio.", "The summary contradicts the results for individual criteria."),
    resultados_opuestos:
      h.ejemplo_contradiccion?.criterio +
      t(" tiene resultados opuestos en distintos intentos.", " has conflicting results across attempts.") +
      (h.ejemplo_contradiccion?.mismo_contenido
        ? t(" Coinciden las referencias de código y prueba.", " The code and test references match.")
        : ""),
    intento_posterior: t("Hay un intento posterior a este resultado.", "There is an attempt after this result."),
    falta_registro: t("Falta la referencia del registro de una prueba.", "A test record reference is missing."),
    cambio_adicional:
      t("También se modificó fuera de lo previsto · ", "Also changed outside the expected scope · ") +
      v.parches.adicionales.join(", "),
    sin_modificar:
      t("Se esperaba un cambio en ", "A change was expected in ") + v.parches.sin_cambio.join(", ") + ".",
    revisar_procedimiento:
      t("El procedimiento registrado difiere del propuesto. Compara los dos.", "The recorded procedure differs from the proposed one. Compare both."),
    sin_prevision: t("El acuerdo no enumeraba qué archivos se editarían.", "The agreement did not list which files would be edited."),
  };
  return v.avisos.map((k) => mensajes[k] ?? k);
}
export function explicar(v: RevisionEntrega, l: Lugar) {
  const d = v.destinos[l];
  const quien =
    l === "carpeta"
      ? t("Tu carpeta", "Your folder")
      : l === "indice"
        ? t("Lo preparado", "Staged content")
        : t("El commit", "The commit");
  const cual =
    l === "carpeta"
      ? t("tu carpeta", "your folder")
      : l === "indice"
        ? t("lo preparado", "staged content")
        : t("este commit", "this commit");
  const cambio = d.archivos.find((a) => a.estado !== "coincide");
  const falta = d.cobertura.find((k) => k.estado === "revisar_entrada");
  const sinPrueba = d.cobertura.find(
    (k) => k.estado === "sin_prueba" || k.estado === "fallo_registrado",
  );
  if (!v.base)
    return [
      t("Sólo tienes el resultado guardado", "You only have the saved result"),
      t("Vincula el repositorio para comparar las versiones de este cambio.", "Link the repository to compare versions of this change."),
    ];
  if (d.estado === "sin_referencia")
    return [
      t("Se conserva la prueba original", "The original test is preserved"),
      t("Este recibo no identifica una versión comparable. Vuelve a comprobar el cambio.", "This receipt does not identify a comparable version. Check the change again."),
    ];
  if (d.estado === "no_disponible" || d.estado === "inestable")
    return [
      t("Falta comprobar esta versión", "This version needs checking"),
      d.motivo ?? t("Vuelve a revisar el destino.", "Review the target again."),
    ];
  if (d.balance === "historico")
    return [
      t("Este resultado es histórico", "This result is historical"),
      v.acuerdo
        ? t("Revisa la versión aprobada más reciente.", "Review the latest approved version.")
        : t("El acuerdo original no está disponible.", "The original agreement is unavailable."),
    ];
  if (d.estado === "difiere") {
    const sigue = l !== "carpeta" && v.destinos.carpeta.balance === "coincide";
    if (cambio)
      return [
        cambio.estado === "ausente"
          ? t("Falta ", "Missing ") + cambio.ruta + t(" en ", " in ") + cual
          : quien + t(" tiene otra versión de ", " has another version of ") + cambio.ruta,
        sigue && l === "commit"
          ? t("Tu carpeta coincide con lo probado. Si compartes este commit, enviarás una versión distinta.", "Your folder matches what was tested. Sharing this commit will send a different version.")
          : sigue && l === "indice"
            ? t("Tu carpeta coincide con la prueba. Lo preparado para el próximo commit aún es distinto.", "Your folder matches the test. The content staged for the next commit is still different.")
            : t("Revisa la diferencia antes de compartir esta versión.", "Review the difference before sharing this version."),
      ];
    return [
      d.archivos.length
        ? t("Los archivos del cambio coinciden. Hay otras diferencias.", "The changed files match. There are other differences.")
        : t("Hay diferencias en ", "There are differences in ") + cual,
      t("Comprueba si afectan al resultado. Una diferencia por sí sola no indica un fallo.", "Check whether they affect the result. A difference alone does not indicate a failure."),
    ];
  }
  if (falta)
    return [
      t("Falta comprobar ", "Needs checking ") + falta.id + t(" en ", " in ") + cual,
      t("Los archivos de Git coinciden. Revisa también el archivo generado que necesita esta prueba.", "The Git files match. Also review the generated file this test needs."),
    ];
  if (sinPrueba)
    return [
      sinPrueba.estado === "fallo_registrado"
        ? t("La prueba de ", "The test for ") + sinPrueba.id + t(" falló", " failed")
        : sinPrueba.id + t(" sigue pendiente", " is still pending"),
      t("El contenido coincide. Revisa esa condición antes de entregar.", "The content matches. Review that condition before delivery."),
    ];
  if (d.balance !== "coincide")
    return [
      t("El contenido coincide. Queda algo por revisar.", "The content matches. Something still needs reviewing."),
      t("Consulta los avisos antes de usar este resultado.", "Read the notices before using this result."),
    ];
  return [
    quien + t(" coincide con lo que se probó", " matches what was tested"),
    l === "indice"
      ? t("Esto es lo que entraría en el próximo commit. Las pruebas no se repitieron.", "This is what would go into the next commit. The tests were not repeated.")
      : l === "commit"
        ? t("Esta es la versión guardada en tu equipo. No se consultó el remoto ni se repitieron las pruebas.", "This is the version saved on your computer. The remote repository was not queried and the tests were not repeated.")
        : t("Se compararon los archivos de tu carpeta sin repetir las pruebas.", "Your folder's files were compared without repeating the tests."),
  ];
}
export function rotuloMotivo(v: RevisionEntrega) {
  return t(`Motivo al aprobar r${v.revision}`, `Reason when approving r${v.revision}`);
}
export function textoResumen(v: RevisionEntrega, l: Lugar) {
  const d = v.destinos[l];
  const a = v.acuerdo;
  return [
    a?.cambio,
    nombre(l, v) + " · " + contenido[d.estado].toLowerCase(),
    ...explicar(v, l),
    ...advertencias(v),
    t("\nQué se comprobó", "\nWhat was checked"),
    ...v.criterios.flatMap((k, i) => [
      k.id +
        " · " +
        k.criterio +
        " · " +
        estadoVisible(k.estado) +
        t(" en la prueba original · ", " in the original test · ") +
        cobertura[d.cobertura[i].estado],
      ...(d.entradas?.[k.id] ?? []).map(
        (f) => f.ruta + " · " + entradas[f.estado],
      ),
    ]),
    evidenciaPrivada(v),
    primeraDiferencia(v),
    t("Evidencia exportada · ", "Exported evidence · ") + evidencia[v.exportacion.estado],
    t("Aceptación humana · ", "Human acceptance · ") + estadoVisible(v.aceptacion_humana ?? "pendiente"),
    a?.motivo && `\n${rotuloMotivo(v)} · ${a.motivo}`,
    a?.conservar && t("Se conserva · ", "Preserved · ") + a.conservar,
    ...(a?.salidas ?? []).map((s) => s.etiqueta + " → " + s.resultado),
    t("\nReferencias de esta lectura", "\nReferences for this review"),
    v.contrato + " · r" + v.revision + " · " + v.intento,
    t("Sello ", "Seal ") + v.sello,
    t("Resultado original · ", "Original result · ") +
      fecha(v.captura?.cuando_ms) +
      " · " +
      ramaVisible(v.probado.rama) +
      " · " +
      (v.arbol ?? t("sin huella", "no hash")),
    d.referencia && nombre(l, v) + " · " + d.referencia,
    d.huella && t("Contenido ", "Content ") + d.huella,
    ...d.archivos.map((f) => f.ruta + " · " + (entradas[f.estado] ?? f.estado)),
    t("Consulta local · ", "Local query · ") +
      new Date(v.consultado_ms).toISOString() +
      t(". Sin repetir pruebas ni consultar el remoto o el despliegue.", ". Without repeating tests or querying the remote repository or deployment."),
  ]
    .filter(Boolean)
    .join("\n");
}
