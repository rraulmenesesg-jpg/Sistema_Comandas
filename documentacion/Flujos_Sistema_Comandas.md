# MODELO DE DATOS Y FLUJOS
**Sistema de Comandas Los Pepes — Diseño relacional y reglas transaccionales**  
*Versión 1.0 | Sprint 0 | 04 de diciembre de 2026*

---

## 1. Objetivo
Definir entidades, relaciones, estados y transacciones críticas que soportan el PRD v3.0. Se utiliza Supabase PostgreSQL (PostgreSQL relacional). Los artículos de cada comanda se almacenan en una tabla hija; `JSONB` no será el almacén principal de líneas de pedido. Supabase Auth gestionará la identidad de acceso y el modelo `usuarios` conservará los datos operativos y la relación con los roles de la aplicación.

---

## 2. Entidades principales

| Tabla | Propósito |
| :--- | :--- |
| `usuarios` | Identidad de cada persona y estado de acceso. |
| `roles` / `usuario_roles` | Roles asignados a una cuenta. |
| `categorias` | Clasificación administrable de productos. |
| `platillos` | Catálogo y precio vigente. |
| `jornadas` | Periodo operativo con inicio y cierre. |
| `comandas` | Cabecera de cada pedido, folio y estado. |
| `items_comanda` | Líneas de producto con precio y categoría históricos. |
| `modificadores_item` | Modificadores seleccionados por artículo. |
| `pagos` | Uno o varios pagos aplicados a una comanda. |
| `comanda_eventos` | Bitácora cronológica de acciones. |
| `resumen_jornada_categoria` | Snapshot de ventas por categoría. |
| `resumen_jornada_producto` | Snapshot de unidades e ingresos por producto. |

---

## 3. Relaciones

```text
usuarios 1 ── N comandas (creada_por)
usuarios 1 ── N pagos (registrado_por)
usuarios 1 ── N comanda_eventos (actor)
categorias 1 ── N platillos
jornadas 1 ── N comandas
comandas 1 ── N items_comanda
items_comanda 1 ── N modificadores_item
comandas 1 ── N pagos
comandas 1 ── N comanda_eventos
jornadas 1 ── N resumen_jornada_categoria
jornadas 1 ── N resumen_jornada_producto
```

---

## 4. Esquema SQL inicial
SQL de referencia para revisión de Sprint 0. La implementación final deberá incorporar migraciones versionadas, restricciones adicionales y pruebas.

```sql
CREATE TABLE usuarios (
  id BIGSERIAL PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE categorias (
  id BIGSERIAL PRIMARY KEY,
  nombre VARCHAR(60) NOT NULL UNIQUE,
  activa BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE platillos (
  id BIGSERIAL PRIMARY KEY,
  categoria_id BIGINT NOT NULL REFERENCES categorias(id),
  nombre VARCHAR(100) NOT NULL,
  precio NUMERIC(10,2) NOT NULL CHECK (precio >= 0),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE jornadas (
  id BIGSERIAL PRIMARY KEY,
  folio_jornada BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  iniciada_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cerrada_at TIMESTAMPTZ,
  cerrada_por BIGINT REFERENCES usuarios(id),
  estado VARCHAR(12) NOT NULL DEFAULT 'abierta'
    CHECK (estado IN ('abierta','cerrada')),
  resumen_generado_at TIMESTAMPTZ,
  CHECK (
    (estado = 'abierta' AND cerrada_at IS NULL) OR
    (estado = 'cerrada' AND cerrada_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_jornada_abierta
ON jornadas ((estado))
WHERE estado = 'abierta';

CREATE TABLE comandas (
  id UUID PRIMARY KEY,
  jornada_id BIGINT NOT NULL REFERENCES jornadas(id),
  folio_diario INTEGER NOT NULL CHECK (folio_diario > 0),
  nombre_cliente VARCHAR(100),
  tipo_orden VARCHAR(20) NOT NULL DEFAULT 'general'
    CHECK (tipo_orden IN ('general','llevar')),
  estado_operativo VARCHAR(20) NOT NULL DEFAULT 'en_cola'
    CHECK (estado_operativo IN (
      'en_cola','en_preparacion','lista','entregada','cancelada'
    )),
  estado_pago VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado_pago IN ('pendiente','parcial','pagada','ajuste_requerido')),
  total NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  captured_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  preparation_started_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  created_by BIGINT NOT NULL REFERENCES usuarios(id),
  idempotency_key UUID NOT NULL UNIQUE,
  UNIQUE (jornada_id, folio_diario)
);

CREATE TABLE items_comanda (
  id BIGSERIAL PRIMARY KEY,
  comanda_id UUID NOT NULL REFERENCES comandas(id),
  platillo_id BIGINT REFERENCES platillos(id),
  nombre_producto_historico VARCHAR(100) NOT NULL,
  categoria_historica VARCHAR(60) NOT NULL,
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(10,2) NOT NULL CHECK (precio_unitario >= 0),
  subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  notas TEXT
);

CREATE TABLE modificadores_item (
  id BIGSERIAL PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES items_comanda(id),
  nombre VARCHAR(80) NOT NULL
);

CREATE TABLE pagos (
  id BIGSERIAL PRIMARY KEY,
  comanda_id UUID NOT NULL REFERENCES comandas(id),
  metodo VARCHAR(20) NOT NULL
    CHECK (metodo IN ('efectivo','transferencia','tarjeta')),
  importe NUMERIC(12,2) NOT NULL CHECK (importe > 0),
  efectivo_recibido NUMERIC(12,2),
  cambio_entregado NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (cambio_entregado >= 0),
  verificacion_manual BOOLEAN NOT NULL DEFAULT FALSE,
  referencia TEXT,
  registrado_por BIGINT NOT NULL REFERENCES usuarios(id),
  registrado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE comanda_eventos (
  id BIGSERIAL PRIMARY KEY,
  comanda_id UUID NOT NULL REFERENCES comandas(id),
  actor_id BIGINT REFERENCES usuarios(id),
  tipo_evento VARCHAR(40) NOT NULL,
  estado_anterior VARCHAR(30),
  estado_nuevo VARCHAR(30),
  motivo TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE resumen_jornada_categoria (
  jornada_id BIGINT NOT NULL REFERENCES jornadas(id),
  categoria_nombre VARCHAR(60) NOT NULL,
  unidades INTEGER NOT NULL DEFAULT 0,
  total_ventas NUMERIC(12,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (jornada_id, categoria_nombre)
);

CREATE TABLE resumen_jornada_producto (
  jornada_id BIGINT NOT NULL REFERENCES jornadas(id),
  platillo_id BIGINT,
  nombre_producto_historico VARCHAR(100) NOT NULL,
  categoria_historica VARCHAR(60) NOT NULL,
  unidades INTEGER NOT NULL DEFAULT 0,
  total_ventas NUMERIC(12,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (jornada_id, nombre_producto_historico, categoria_historica)
);

CREATE INDEX idx_comandas_jornada_estado
  ON comandas (jornada_id, estado_operativo, received_at);
CREATE INDEX idx_comandas_received
  ON comandas (received_at);
CREATE INDEX idx_items_comanda
  ON items_comanda (comanda_id);
CREATE INDEX idx_pagos_comanda
  ON pagos (comanda_id, registrado_at);
CREATE INDEX idx_eventos_comanda
  ON comanda_eventos (comanda_id, created_at);
```

> **Nota de implementación:** La restricción de una sola jornada abierta y la asignación de folios requieren transacciones y manejo de concurrencia. El índice parcial de jornada abierta debe validarse en migración; la lógica de cierre debe impedir carreras entre creación y cierre.

---

## 5. Estados y transiciones

| Estado | Transición permitida | Actor |
| :--- | :--- | :--- |
| `en_cola` | `en_preparacion` / `cancelada` | Sistema / taquero / mesero con confirmación |
| `en_preparacion` | `lista` / `cancelada` | Taquero / mesero con confirmación |
| `lista` | `entregada` / `cancelada` | Mesero / mesero con confirmación |
| `entregada` | `cancelada` antes de pago; ajuste después de pago | Mesero / administrador |
| `cancelada` | Terminal; no se reactiva en MVP | Ninguno |

El estado operativo y el estado de pago son dimensiones separadas. Una comanda puede estar entregada y seguir pendiente de pago.

---

## 6. Regla FIFO y edición
* El servidor registra `received_at` y asigna folio al confirmar la transacción.
* La cola activa se ordena por `received_at ASC` y, como desempate, por `id`.
* Las dos primeras comandas activas son no editables.
* Desde la posición 3 se acepta solicitud de modificación, previa validación transaccional de la posición.
* Una modificación no cambia `received_at`, folio ni jornada.
* Si una comanda avanza a posición 1 o 2 antes de procesar el cambio, se rechaza.
* El estado local pendiente de sincronización no tiene posición FIFO hasta que el servidor lo reciba.

---

## 7. Pagos mixtos y cambio
La tabla `pagos` registra cada tramo del pago. El backend calcula `saldo_pendiente = total_comanda - SUM(pagos aplicados)`. La comanda se marca pagada cuando el saldo es cero, dentro de una transacción.

| Ejemplo | Importe |
| :--- | :--- |
| Total comanda | $150.00 |
| Pago efectivo aplicado | $100.00 |
| Efectivo entregado | $100.00 |
| Pago transferencia aplicado | $50.00 |
| Saldo pendiente | $0.00 |
| Cambio | $0.00 |

**Ejemplo de cambio:** Si el total es $150 y el cliente entrega $200 en efectivo, se registra importe aplicado de $150, efectivo recibido de $200 y cambio de $50. En pagos mixtos, el importe aplicado a efectivo no puede exceder el saldo asignado a efectivo; la interfaz debe mostrar el saldo restante antes de registrar el siguiente método.

---

## 8. Cancelación y desperdicio
* Cancelar requiere motivo y confirmación explícita.
* La cancelación se registra como evento, no como `DELETE`.
* Cancelaciones anteriores al inicio de preparación no generan desperdicio de cocina.
* Cancelaciones posteriores al inicio de preparación se reportan separadas como preparación desperdiciada/cancelada.
* Una comanda pagada no se borra ni se marca simplemente como no pagada: requiere ajuste/reembolso registrado por administrador.

---

## 9. Cierre de jornada
1. El administrador solicita `CERRAR JORNADA` y confirma la acción.
2. El backend inicia una transacción y bloquea la jornada abierta.
3. Se calculan totales por categoría, producto, comanda, pago, saldo y cancelaciones.
4. Se guardan snapshots de resumen y se registra `cerrada_at` / `cerrada_por`.
5. Se confirma la transacción; el dashboard histórico queda asociado a esa jornada.
6. La siguiente comanda recibida crea o utiliza la nueva jornada automáticamente y recibe folio `#001`.

Una vista previa del dashboard no ejecuta el cierre. El cierre debe ser una acción explícita, irreversible desde la interfaz normal. Cualquier corrección posterior requiere un proceso de ajuste auditado, no editar el snapshot.

---

## 10. Consultas principales del dashboard
* **Unidades vendidas por producto:** `SUM(items_comanda.cantidad)`, excluyendo comandas canceladas.
* **Ventas por categoría:** `SUM(items_comanda.subtotal)`, usando `categoria_historica`.
* **Producto más vendido:** ranking por unidades descendente.
* **Total vendido:** suma de subtotales de comandas no canceladas.
* **Total cobrado:** suma de pagos aplicados, separado por método.
* **Saldo pendiente:** venta válida menos pagos aplicados.
* **Tiempo de preparación:** `ready_at - preparation_started_at`; si no existe inicio, identificar cálculo alternativo.
* **Tiempo de entrega:** `delivered_at - ready_at`.

---

## 11. Retención e histórico
No se eliminarán detalles de comandas a los 3 días ni comandas individuales a los 30 días. El sistema conservará comandas, artículos, pagos y eventos para consulta y auditoría. El rendimiento se resolverá mediante índices, consultas acotadas, snapshots de jornada y, si el volumen futuro lo justifica, archivado/particionamiento con política aprobada.

---

## 12. Pruebas de integridad obligatorias

| Prueba | Validación |
| :--- | :--- |
| Doble envío | Mismo `idempotency_key` crea una sola comanda. |
| Concurrencia | Dos altas simultáneas no duplican folios. |
| FIFO edición | La posición se vuelve a validar dentro de transacción. |
| Pago mixto | La suma de pagos no puede exceder el total sin flujo de cambio/ajuste definido. |
| Cambio | El cambio no se contabiliza como venta ni como pago adicional. |
| Cancelación | No se suma a ventas; permanece en historial. |
| Cierre simultáneo | Una comanda cae íntegramente en jornada anterior o siguiente, nunca en ambas. |
| Precio histórico | Cambiar precio del catálogo no altera items existentes. |
| Reintento offline | No duplica comandas. |

---

## 13. Puntos que requieren implementación detallada
* Definir autenticación y recuperación de cuenta antes de producción.
* Definir política de ajustes/reembolsos de pagos después del cierre.
* Definir si el catálogo maneja modificadores con costo adicional o solo instrucciones.
* Definir umbrales SLA configurables y horario operativo inicial.
* Validar SQL y transacciones mediante pruebas de integración antes de desplegar.

---

## 14. Actualización de flujos operativos posterior a auditoría

**Versión documental: 1.1 | Complemento de los flujos y modelo de datos existentes**

Los nombres de tablas y campos definitivos deben corresponder a las migraciones vigentes del repositorio. Los siguientes pasos describen el comportamiento esperado de integración; no implican que ya esté implementado.

### 14.1 Flujo de envío y persistencia de comanda

1. Mesero selecciona modalidad, productos, cantidades, modificadores y notas.
2. La interfaz valida que exista al menos un artículo válido y genera/conserva un UUID idempotente para el intento.
3. Si no hay conexión, guarda el borrador pendiente en almacenamiento local y muestra **PENDIENTE DE SINCRONIZAR**. No asigna folio definitivo ni confirma recepción en cocina.
4. Con conexión, envía la operación al backend/Supabase.
5. La operación valida usuario, rol, jornada abierta, catálogo/precios y estructura de artículos.
6. La base de datos asigna folio y timestamp de recepción; guarda cabecera, artículos y modificadores de forma atómica.
7. Si confirma, la interfaz muestra folio, limpia el borrador y el KDS puede recibir el cambio.
8. Si falla, conserva el borrador y permite reintentar con la misma clave idempotente.
9. Al consultar listado o detalle, la interfaz obtiene la información persistida; no utiliza datos mock como fuente de verdad.

### 14.2 Flujo de pago individual

1. Mesero abre el cobro y consulta total, pagos previamente aplicados y saldo pendiente desde datos persistidos.
2. Selecciona efectivo, transferencia o tarjeta.
3. Captura el importe y los datos requeridos por el método. Para transferencia/tarjeta, confirma manualmente que verificó comprobante o terminal; no existe validación bancaria automática.
4. La interfaz envía comanda, jornada, método, importe y clave idempotente a una operación transaccional autorizada.
5. El backend valida rol, jornada, saldo e importe.
6. En una transacción registra el movimiento y recalcula el estado de pago.
7. Si el acumulado cubre el total, la comanda queda pagada; si es menor, permanece parcial. Un importe superior al saldo se rechaza según las reglas de negocio.
8. La interfaz muestra confirmación solo después de recibir el resultado persistido y vuelve a consultar el saldo actualizado.

### 14.3 Flujo mixto — preservar implementación existente

El usuario reportó que el flujo mixto funciona con normalidad en la interfaz. Debe conservarse como referencia y no rediseñarse como parte de la corrección de métodos individuales.

1. Revisar la secuencia actual de `cobro-mixto.js` y `mixto.astro`: validaciones, distribución por método, suma de importes, navegación y estados.
2. Mantener la experiencia visual y reglas funcionales existentes.
3. Verificar por separado si cada tramo del pago se persiste realmente en `pagos`; la funcionalidad de interfaz no demuestra persistencia.
4. Si requiere conexión a base de datos, introducir únicamente el cambio mínimo aprobado para persistir la operación de forma atómica e idempotente.
5. Ejecutar pruebas de regresión antes/después: suma de tramos, pago parcial, liquidación, cambio, sobrepago, doble toque y reintento.
6. Cualquier cambio adicional de UX o comportamiento requiere aprobación expresa.

### 14.4 Flujo de jornada

1. La aplicación consulta la jornada operativa desde Supabase.
2. La apertura/cierre se registra en la tabla `jornadas`; el estado local solo puede actuar como caché visual.
3. Las comandas y pagos quedan vinculados a la jornada correspondiente.
4. El administrador solicita cierre explícito.
5. El backend valida permisos, bloquea la jornada y calcula los resúmenes dentro de una operación atómica.
6. Tras confirmar, la interfaz presenta el cierre persistido. Una vista previa no cierra la jornada.
7. Las nuevas comandas posteriores al cierre se asignan a la siguiente jornada conforme a la regla del producto.

### 14.5 Flujo KDS y despacho

1. KDS consulta comandas activas reales de la jornada.
2. Ordena por timestamp de recepción del servidor y folio como criterio de desempate.
3. Presenta partidas, cantidades, modificadores, notas y cronómetro.
4. Taquero inicia preparación y después marca la comanda como lista.
5. Cada transición valida rol y estado anterior permitido y registra actor/fecha.
6. Mesero confirma entrega; el sistema persiste la transición.
7. Si falla la conexión, la interfaz no marca la acción como confirmada. Al reconectar vuelve a consultar el estado real.

### 14.6 Flujo Realtime y recuperación

1. Las vistas autorizadas se suscriben a los cambios relevantes de su jornada.
2. Solo se notifican operaciones confirmadas por la base de datos.
3. Cada tarjeta se identifica por UUID de comanda para evitar duplicados.
4. Si se pierde conexión, la interfaz indica estado degradado y no simula confirmaciones.
5. Al reconectar, vuelve a consultar la fuente de verdad y reconcilia el estado local antes de continuar.

### 14.7 Excepciones e invariantes

| Condición | Respuesta del sistema | Invariante |
| :--- | :--- | :--- |
| Doble toque o reintento | Reutilizar clave idempotente y devolver resultado existente. | Una operación lógica no crea duplicados. |
| Error al guardar una partida | Revertir la transacción completa y conservar borrador. | No hay comandas incompletas. |
| Pago superior al saldo | Rechazar y mostrar saldo actualizado. | No hay sobrepago accidental. |
| Pago duplicado | Rechazar por idempotencia/restricción única. | No se duplica el ingreso. |
| Jornada cerrada | Rechazar operaciones no autorizadas para esa jornada. | No se agregan operaciones a jornada cerrada. |
| Rol insuficiente | RLS/RPC rechaza la operación. | La seguridad no depende de ocultar botones. |
| Realtime desconectado | Consultar nuevamente al reconectar. | La interfaz converge con el estado persistido. |

### 14.8 Fuente de verdad por operación

| Operación | Fuente de verdad | Control |
| :--- | :--- | :--- |
| Crear comanda | `comandas`, `items_comanda`, `modificadores_item` | Operación atómica, rol y jornada activa. |
| Registrar pago | `pagos` y estado de pago de comanda | RPC/función transaccional e idempotencia. |
| Jornada | `jornadas` | Permiso de administrador y cierre atómico. |
| Preparación/entrega | `comandas` y `comanda_eventos` | Transiciones válidas, actor y timestamp. |
| Métricas | Comandas, partidas, pagos y resúmenes | Lectura autorizada y conciliación. |

Los nombres de RPC, parámetros y restricciones definitivos se fijarán al revisar la implementación y migraciones activas; no se presuponen nombres de funciones aún no verificadas.
