// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
const fuente = {
  ruta: "sala.js",
  linea: 1,
  simbolo: "reservar",
  rol: "responsable",
};
const ficha = (id, nombre) => ({
  id,
  nombre,
  entrada: "Pedir reserva",
  resultado: "Mostrar estado",
  decisiones: [],
  subacciones: [],
  certeza: "observado",
  fuentes: [fuente],
});
const acciones = {
  sala: ficha("sala", "Reservar"),
  consulta: ficha("consulta", "Ver aforo"),
};
const portada = {
  acciones,
  raices: Object.keys(acciones),
  cobertura: { "sala.js": "Reservas" },
  responsabilidades: [
    {
      id: "entradas",
      nombre: "Entradas",
      proposito: "Reservar asientos",
      acciones: Object.keys(acciones),
    },
  ],
};
const lineal = { profundidad: { tipo: "lineal", actor: "Taquilla" } };
const paso = (id, nombre, tipo) => ({
  id,
  nombre,
  tipo,
  actor: "Taquilla",
  fuentes: [fuente],
});
const rama = (id, hasta, etiqueta) => ({
  id,
  hasta,
  etiqueta,
  desde: "hay",
  tipo: "secuencia",
  fuentes: [fuente],
});
const recorrido = {
  profundidad: { tipo: "recorrido", actor: "Taquilla" },
  flujo: {
    inicio: "hay",
    lectura: ["hay", "reserva"],
    pasos: [
      {
        ...paso("hay", "¿Quedan asientos?", "decision"),
        regla: "El aforo es positivo",
      },
      paso("reserva", "Confirmar", "resultado"),
      paso("llena", "Avisar que está llena", "resultado"),
    ],
    relaciones: [rama("si", "reserva", "Sí"), rama("no", "llena", "No")],
    desenlaces: [
      {
        clase: "efecto",
        condicion: "Quedan asientos",
        paso: "reserva",
        fuentes: [fuente],
      },
      {
        clase: "error",
        condicion: "Sin asientos",
        paso: "llena",
        fuentes: [fuente],
      },
    ],
  },
};
export { acciones, portada, lineal, recorrido };
