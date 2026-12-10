// @ts-check
import { defineConfig } from 'astro/config';

// Mantiene operativos los enlaces heredados del mockup tras agrupar las páginas por rol.
const redirects = {
  "/admin-cancelar-18": {
    "to": "/admin/admin-cancelar-18/",
    "status": 301
  },
  "/admin-cancelar-19": {
    "to": "/admin/admin-cancelar-19/",
    "status": 301
  },
  "/admin-cancelar-20": {
    "to": "/admin/admin-cancelar-20/",
    "status": 301
  },
  "/admin-cancelar-entrega": {
    "to": "/admin/admin-cancelar-entrega/",
    "status": 301
  },
  "/admin-cobro": {
    "to": "/admin/admin-cobro/",
    "status": 301
  },
  "/admin-detalle-19": {
    "to": "/admin/admin-detalle-19/",
    "status": 301
  },
  "/admin-detalle-20": {
    "to": "/admin/admin-detalle-20/",
    "status": 301
  },
  "/admin-detalle": {
    "to": "/admin/admin-detalle/",
    "status": 301
  },
  "/admin-editar": {
    "to": "/admin/admin-editar/",
    "status": 301
  },
  "/admin-entrega": {
    "to": "/admin/admin-entrega/",
    "status": 301
  },
  "/admin-listas": {
    "to": "/admin/admin-listas/",
    "status": 301
  },
  "/admin-mesero": {
    "to": "/admin/admin-mesero/",
    "status": 301
  },
  "/admin-mixto": {
    "to": "/admin/admin-mixto/",
    "status": 301
  },
  "/admin-nueva": {
    "to": "/admin/admin-nueva/",
    "status": 301
  },
  "/admin-pagada": {
    "to": "/admin/admin-pagada/",
    "status": 301
  },
  "/admin-parcial": {
    "to": "/admin/admin-parcial/",
    "status": 301
  },
  "/admin-solicitud": {
    "to": "/admin/admin-solicitud/",
    "status": 301
  },
  "/admin-taquero": {
    "to": "/admin/admin-taquero/",
    "status": 301
  },
  "/admin-tarjeta": {
    "to": "/admin/admin-tarjeta/",
    "status": 301
  },
  "/admin-transferencia": {
    "to": "/admin/admin-transferencia/",
    "status": 301
  },
  "/catalogo": {
    "to": "/admin/catalogo/",
    "status": 301
  },
  "/categorias": {
    "to": "/admin/categorias/",
    "status": 301
  },
  "/platillo": {
    "to": "/admin/platillo/",
    "status": 301
  },
  "/platillo-nuevo": {
    "to": "/admin/platillo-nuevo/",
    "status": 301
  },
  "/historial-admin": {
    "to": "/admin/historial-admin/",
    "status": 301
  },
  "/resumen": {
    "to": "/admin/resumen/",
    "status": 301
  },
  "/cancelar-18": {
    "to": "/mesero/cancelar-18/",
    "status": 301
  },
  "/cancelar-19": {
    "to": "/mesero/cancelar-19/",
    "status": 301
  },
  "/cancelar-20": {
    "to": "/mesero/cancelar-20/",
    "status": 301
  },
  "/cancelar-entrega": {
    "to": "/mesero/cancelar-entrega/",
    "status": 301
  },
  "/cobro": {
    "to": "/mesero/cobro/",
    "status": 301
  },
  "/detalle-19": {
    "to": "/mesero/detalle-19/",
    "status": 301
  },
  "/detalle-20": {
    "to": "/mesero/detalle-20/",
    "status": 301
  },
  "/detalle": {
    "to": "/mesero/detalle/",
    "status": 301
  },
  "/editar": {
    "to": "/mesero/editar/",
    "status": 301
  },
  "/entrega": {
    "to": "/mesero/entrega/",
    "status": 301
  },
  "/listas": {
    "to": "/mesero/listas/",
    "status": 301
  },
  "/mixto": {
    "to": "/mesero/mixto/",
    "status": 301
  },
  "/nueva": {
    "to": "/mesero/nueva/",
    "status": 301
  },
  "/pagada": {
    "to": "/mesero/pagada/",
    "status": 301
  },
  "/parcial": {
    "to": "/mesero/parcial/",
    "status": 301
  },
  "/solicitud": {
    "to": "/mesero/solicitud/",
    "status": 301
  },
  "/tarjeta": {
    "to": "/mesero/tarjeta/",
    "status": 301
  },
  "/transferencia": {
    "to": "/mesero/transferencia/",
    "status": 301
  },
  "/historial-cocina": {
    "to": "/taquero/historial-cocina/",
    "status": 301
  }
};

export default defineConfig({ trailingSlash: "always", redirects });
