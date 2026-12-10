// Comandas ficticias para pruebas visuales; no representan registros reales.
export const comandas = [
  { folio: 18, tipo: "General", estado: "En preparación", total: 150, items: [{ productoId: "pastor", cantidad: 2, nota: "Sin cebolla" }, { productoId: "gringa", cantidad: 1 }] },
  { folio: 19, tipo: "Para llevar", estado: "En cola", total: 120, items: [{ productoId: "burrito-pastor", cantidad: 1 }, { productoId: "horchata", cantidad: 2 }] },
  { folio: 20, tipo: "General", estado: "En cola", total: 90, items: [{ productoId: "bistec", cantidad: 3 }] },
  { folio: 17, tipo: "General", estado: "Pago pendiente", total: 150, items: [{ productoId: "pastor", cantidad: 2 }, { productoId: "gringa", cantidad: 1 }] },
];

export const borradorInicial = {
  tipo: "General",
  productos: [
    { productoId: "pastor", cantidad: 2, nota: "Sin cebolla" },
    { productoId: "gringa", cantidad: 1, nota: "" },
    { productoId: "burrito-pastor", cantidad: 1, nota: "" },
    { productoId: "horchata", cantidad: 1, nota: "" },
  ],
};
