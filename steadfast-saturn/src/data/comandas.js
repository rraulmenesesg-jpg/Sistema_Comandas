// Comandas ficticias para pruebas visuales; no representan registros reales.
export const comandas = [
  { folio: 18, tipo: "General", estado: "En preparación", total: 150, rutaDetalle: "/detalle" },
  { folio: 19, tipo: "Para llevar", estado: "En cola", total: 120, rutaDetalle: "/detalle-19" },
  { folio: 20, tipo: "General", estado: "En cola", total: 90, rutaDetalle: "/detalle-20" },
  { folio: 17, tipo: "General", estado: "Pago pendiente", total: 150, rutaDetalle: "/entrega" },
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
