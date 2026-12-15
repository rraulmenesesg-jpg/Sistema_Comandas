# ARQUITECTURA TÉCNICA
**Sistema de Comandas Los Pepes — Diseño de solución**  
*Versión 1.0 | Sprint 0 | 04 de diciembre de 2026*

---

## 1. Propósito y alcance
Definir la arquitectura técnica objetivo para implementar el PRD v3.0. La arquitectura mantiene Vercel como plataforma obligatoria de despliegue y utiliza Supabase como servicio administrado de PostgreSQL, autenticación y comunicación en tiempo real. No se requiere un servidor WebSocket propio en Railway.

---

## 2. Stack tecnológico acordado

| Capa | Tecnología | Responsabilidad |
| :--- | :--- | :--- |
| **Aplicación web** | Astro | Rutas, páginas, layouts y endpoints de servidor. |
| **Lenguaje** | TypeScript | Contratos, tipos de dominio y validación estática. |
| **UI** | HTML semántico + CSS | Interfaces responsive para móvil, tablet y escritorio. |
| **Base de datos** | Supabase PostgreSQL | Persistencia relacional y transacciones. |
| **Hosting/despliegue** | Vercel | Build, despliegue, dominios y funciones server-side compatibles. |
| **PWA** | Service Worker | Cache de recursos estáticos e instalación. |
| **Offline** | IndexedDB | Bandeja local de comandas no confirmadas. |
| **Autenticación** | Supabase Auth | Identidad y sesiones; los roles operativos de mesero, taquero y administrador se mantienen en el modelo de la aplicación. |
| **Realtime** | Supabase Realtime | Suscripción a cambios/eventos de PostgreSQL para actualizar KDS y vistas operativas; requiere spike técnico de autorización, latencia y reconexión. |
| **Repositorio** | GitHub | Control de versiones, revisiones y despliegues. |

Supabase proporciona PostgreSQL, Auth y Realtime; Vercel conserva el hosting, despliegue y ejecución de Astro. Son servicios complementarios. El dominio existente se conserva en Vercel.

---

## 3. Arquitectura lógica

```text
Mesero PWA ──HTTPS──> Astro API en Vercel ──TLS/SQL──> Supabase PostgreSQL
       │                         │                         │
       └── IndexedDB             └── commit confirmado ────┴──> Supabase Realtime
                                                               │
KDS Tablet <───────────────────────────────────────────────────┘
Dashboard Admin ──HTTPS/API──> Astro API ──> Supabase PostgreSQL
```

Supabase PostgreSQL es la fuente de verdad. Supabase Realtime notifica cambios confirmados; una pantalla que se reconecta debe consultar nuevamente el estado actual desde la API.

---

## 4. Comunicación en tiempo real con Supabase
Se utilizará Supabase Realtime para notificar cambios de comandas y jornadas a las interfaces conectadas. No se desplegará un servidor WebSocket propio. El mecanismo concreto (Postgres Changes y/o Broadcast) se definirá en el spike técnico según el patrón de eventos, volumen y permisos requeridos. La API de Astro en Vercel seguirá siendo responsable de ejecutar y validar las operaciones de negocio.

* **Requisito:** publicar evento de comanda creada, modificada, lista, entregada, cancelada y jornada cerrada.
* **Requisito:** reconexión con resincronización desde API.
* **Requisito:** autenticación/autorización de canales; no exponer credenciales de base de datos al navegador.
* **Requisito:** las notificaciones deben corresponder a cambios confirmados en PostgreSQL; no se debe anunciar una comanda antes de confirmar su transacción.
* **Requisito:** si realtime falla, el KDS debe poder recuperar la cola mediante consulta API y un mecanismo de respaldo.

---

## 5. Módulos de aplicación

| Módulo | Responsabilidad |
| :--- | :--- |
| **Auth** | Sesiones, identidad, roles y autorización server-side. |
| **Comandero** | Catálogo, carrito, modificadores, borradores y envío idempotente. |
| **Orders API** | Creación, consulta, edición solicitada, cancelación y estados. |
| **KDS** | Cola FIFO, ventana de preparación, tarjetas completas y pedidos listos. |
| **Delivery** | Confirmación de entrega y trazabilidad. |
| **Payments** | Pagos parciales/múltiples, cambio, saldo y confirmación manual. |
| **Shifts** | Jornadas, cierre atómico y snapshots del dashboard. |
| **Reports** | Ventas por categoría/producto, pagos, tiempos y cancelaciones. |
| **Audit** | Registro inmutable de eventos y actor. |

---

## 6. Identidad, roles y acceso
* Las credenciales identifican a una persona/cuenta; los roles determinan permisos.
* El administrador puede abrir vistas operativas desde la misma sesión, sin cerrar sesión ni crear una identidad ficticia.
* El servidor valida permisos en cada endpoint. Ocultar botones en frontend no constituye seguridad.
* El usuario que ejecuta la acción queda registrado en auditoría, incluso cuando el administrador usa el módulo de mesero o KDS.
* Se recomienda PIN corto de reautenticación para acciones sensibles (cancelar, cerrar jornada o registrar ajustes), sujeto a diseño de UX y seguridad.

---

## 7. Estrategia offline y conectividad

### 7.1 Comportamiento esperado
1. El cliente intenta enviar la comanda por HTTPS.
2. Si no hay conexión, guarda el payload y un UUID idempotente en IndexedDB.
3. La interfaz muestra estado `PENDIENTE DE SINCRONIZAR`; no muestra folio definitivo ni confirma recepción en cocina.
4. Al recuperar conectividad, reintenta el envío.
5. El servidor valida el UUID; si ya fue procesado, devuelve la comanda existente en lugar de crear otra.
6. Al recibir confirmación, la app actualiza el estado local y elimina la tarea pendiente.

### 7.2 Límites
Un hotspot móvil sirve como respaldo únicamente si tiene datos móviles y acceso a Internet. Una red Wi-Fi local aislada puede conectar dispositivos entre sí, pero no permite llegar a Vercel o Supabase. El MVP no incluirá un servidor local ni una base de datos autónoma dentro del establecimiento.

---

## 8. Seguridad y protección de datos
* Claves privilegiadas de Supabase solo en variables de entorno server-side de Vercel; nunca exponer `service_role` en el navegador.
* Aplicar políticas RLS a las tablas expuestas por la API de Supabase. Las operaciones privilegiadas se ejecutan exclusivamente desde el backend y con autorización explícita.
* Separar variables de desarrollo, preview y producción.
* Usar TLS y consultas parametrizadas.
* Validar tipos, cantidades, precios y transiciones de estado en backend.
* Aplicar autorización por rol y auditoría de operaciones sensibles.
* No guardar datos completos de tarjeta ni credenciales bancarias.
* Limitar datos personales del cliente a lo estrictamente necesario.
* Configurar backups de Supabase y probar periódicamente restauración.

---

## 9. Integridad y concurrencia
* Creación de comanda, asignación de folio y vínculo con jornada deben ejecutarse en una transacción.
* El cierre de jornada debe bloquear nuevas asignaciones a esa jornada y producir el snapshot de forma atómica.
* La regla de bloqueo de las dos primeras comandas se valida en servidor con bloqueo/aislamiento transaccional adecuado.
* Los cambios de estado deben validar el estado anterior permitido.
* Los importes se almacenan en `NUMERIC`/`DECIMAL`, nunca en punto flotante binario.
* El total de comanda se calcula en servidor con precios vigentes al momento de crearla; el navegador no es autoridad financiera.

---

## 10. Observabilidad y operación
* Registrar errores de API, fallos de sincronización y desconexiones realtime.
* Mostrar indicadores de estado: conectado, sin conexión, pendientes de sincronizar y último sync.
* Monitorear latencia de recepción de comanda y entrega de eventos.
* Configurar alertas de errores de producción y límites de consumo.
* Disponer de entornos Preview/Staging y Production separados.
* Definir procedimiento de rollback de despliegue y recuperación de backup.

---

## 11. Estructura de proyecto sugerida

```text
src/
  components/
    shared/
    order/
    kds/
    payments/
  layouts/
  pages/
    api/
      auth/
      orders/
      payments/
      shifts/
      reports/
    mesero/
    kds/
    admin/
  lib/
    auth/
    db/
    validation/
    realtime/
    offline/
    domain/
  styles/
  types/
  middleware.ts
```

La estructura es una guía inicial; no obliga a introducir capas o abstracciones innecesarias. Se ajustará al repositorio real antes de implementar.

---

## 12. Prueba técnica obligatoria antes de Sprint 3

| Prueba | Criterio de salida |
| :--- | :--- |
| **Deploy en Vercel** | API y variables de entorno operan en Preview y Production. |
| **Supabase Realtime** | KDS recibe evento autorizado en tiempo real y resincroniza al reconectar. |
| **Concurrencia FIFO** | Dos meseros crean comandas simultáneamente sin folios duplicados ni inversión arbitraria. |
| **Cierre concurrente** | No se asignan comandas a jornada ya cerrada. |
| **Offline** | Reintentos no duplican comandas. |

---

## 13. Decisiones explícitas
* Se mantiene Vercel como hosting y despliegue.
* Supabase será el proveedor administrado de PostgreSQL, Auth y Realtime.
* Railway no forma parte de la arquitectura propuesta.
* No se añade framework frontend adicional por defecto.
* No se implementa servidor local en el MVP.
* Supabase Realtime queda sujeto a spike técnico antes del Sprint 3.

---

## 14. Diagnóstico de implementación — auditoría de rama

**Versión documental: 1.1 | Rama revisada: `devops-inplementacion-mokops`**

### 14.1 Alcance de la revisión

Se revisaron archivos de frontend, scripts de datos, layouts, migraciones SQL y configuración del proyecto. Esta auditoría fue de lectura: no se ejecutó el build, pruebas automatizadas ni pruebas contra la instancia viva de Supabase. Por tanto, los hallazgos describen el código revisado y requieren validación de entorno antes de desplegar cambios.

### 14.2 Estado por módulo

| Módulo | Hallazgo | Pendiente / impacto |
| :--- | :--- | :--- |
| Login y roles | `login.js` usa Supabase Auth y consulta `get_my_role()`; `PanelLayout.astro` valida sesión/rol en cliente. | Mantener el flujo. La autorización real debe estar en RLS/RPC; la protección visual no sustituye permisos de datos. |
| Cliente Supabase | La ubicación acordada es `steadfast-saturn/src/scripts/supabase.js`. | Mantener imports/export consistentes; no mover el cliente a `src/lib` ni `src/data`. |
| Catálogo | `src/data/panel.js` consulta categorías y platillos; `catalogo.js` conserva mocks. | Identificar consumidores residuales antes de eliminar mocks. |
| Comandas | Carrito en frontend; no se confirmó persistencia completa de cabecera, artículos y modificadores. Listados/detalles revisados utilizan mocks. | Crear operación atómica, folio servidor, idempotencia y consultas reales. |
| Pagos | La tabla `pagos` existe. En los archivos revisados no se confirmó escritura persistida desde pantallas individuales ni mixtas. | Priorizar métodos individuales. Preservar el comportamiento mixto reportado por el usuario y verificar su persistencia por separado. |
| Jornadas | Se observó uso de `localStorage`, sin conexión efectiva confirmada a `jornadas`. | Persistir jornada y asociar operaciones. |
| KDS | `taquero/index.astro` contiene órdenes estáticas en la versión revisada. | Conectar cola real, FIFO y despacho persistido. |
| Dashboard | La vista administrativa revisada es principalmente visual/estática. | Calcular indicadores desde datos reales y conciliados. |
| Realtime | No se confirmó sincronización completa entre dispositivos. | Implementar suscripciones, deduplicación y recuperación tras reconexión. |

### 14.3 Diagnóstico específico de pagos

Hay dos dimensiones que deben mantenerse separadas:

* **Comportamiento de interfaz:** el usuario reporta que el flujo mixto funciona con normalidad y que los métodos individuales son los que fallan. El mixto debe preservarse y servir como referencia de análisis.
* **Persistencia:** la revisión de archivos no confirmó escrituras reales en la tabla `pagos`. Por tanto, no se debe afirmar que el mixto ya persiste correctamente en Supabase.

Plan de corrección:

1. Documentar el comportamiento actual de `cobro-mixto.js` y `mixto.astro`.
2. No rediseñar el flujo mixto ni sustituir su UX.
3. Corregir primero efectivo, transferencia y tarjeta.
4. Registrar pagos y actualizar estado mediante RPC/función transaccional autorizada.
5. Validar pago parcial, liquidación, saldo cero, importe excedido, doble envío y reintento.
6. Ejecutar regresión del mixto antes y después de cualquier cambio de persistencia.

La migración revisada no concede al cliente una actualización directa irrestricta de `estado_pago`; no se debe relajar RLS como atajo para corregir el cobro.

### 14.4 Riesgos y decisiones técnicas

| Riesgo | Prioridad | Acción |
| :--- | :--- | :--- |
| Comandas en memoria o mocks | Crítica | Persistencia atómica y consultas reales. |
| Pago visual sin movimiento persistido | Crítica | Operación transaccional, idempotencia y conciliación. |
| Actualización de estado de pago desde cliente | Alta | RPC autorizada; mantener RLS. |
| Jornada en `localStorage` | Alta | Supabase como fuente de verdad. |
| KDS con órdenes estáticas | Alta | Cola real y despacho persistido. |
| Realtime no validado E2E | Media/Alta | Pruebas multi-dispositivo y reconexión. |
| `steadfast-saturn` como gitlink/submódulo | Media | Confirmar estrategia de checkout, build y despliegue; no asumir que es un defecto. |
| Diferencia de versión en metadatos de package/lock | Baja/Media | Validar sincronía y ejecutar instalación/build. |

### 14.5 Plan de remediación por sprint

| Sprint | Alcance | Definition of Done |
| :--- | :--- | :--- |
| A — Comandas | Persistencia y consulta real. | Cabecera/artículos/modificadores atómicos; folio servidor; idempotencia; listado/detalle reales; pruebas de duplicidad y fallo. |
| B — Pagos | Métodos individuales y preservación del mixto. | Efectivo/transferencia/tarjeta persistidos; parcial/completo correctos; sin sobrepago ni duplicidad; regresión mixta aprobada. |
| C — Jornadas | Apertura/cierre persistidos. | Estado en BD, bloqueo al cerrar y conciliación por jornada. |
| D — KDS | Cola real de cocina. | FIFO desde BD, transiciones y despacho persistidos, tiempos trazables. |
| E — Realtime/dashboard | Sincronización y métricas. | Dos o más dispositivos sincronizados; reconexión sin duplicados; dashboard conciliado. |

### 14.6 Reglas de implementación

* Trabajar sobre la rama de desarrollo indicada y revisar su estado antes de cada cambio.
* Conservar el cliente Supabase en `steadfast-saturn/src/scripts/supabase.js`.
* No solicitar ni exponer `service_role`, Secret Key ni contraseña PostgreSQL. En frontend utilizar únicamente URL y publishable key públicas.
* Mantener RLS como barrera efectiva de datos.
* Evitar cambios amplios: cada sprint debe producir un diff pequeño y revisable.
* No alterar el flujo mixto salvo el cambio mínimo de persistencia aprobado y cubierto por regresiones.
* Distinguir borrador local, operación pendiente de sincronización y estado confirmado por base de datos.

### 14.7 Limitaciones

No se ejecutó `npm install`, `npm run build`, pruebas automatizadas ni pruebas manuales en staging. Tampoco se consultaron datos vivos, políticas desplegadas o eventos Realtime de producción. Los hallazgos deben contrastarse con el entorno real antes de aplicar migraciones o cambios operativos.
