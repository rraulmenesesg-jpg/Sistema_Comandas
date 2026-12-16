# Reporte de horas de trabajo
**SISTEMA DE COMANDAS / LOS PEPES**  
*Integración de datos, Plancha FIFO y Supabase Realtime*  
**Fechas:** 15 y 16 de diciembre de 2026

---

## Resumen General
- **Horas-persona:** 3 h
- **Integrantes:** 1
- **Rama / Entregable:** `feat/conexion-datos` (PR hacia `devops-inplementacion-mokops`)

---

## 01 Registro de horas

| Integrante | 15/12/2026 | 16/12/2026 | Total | monto | pago | verificacion |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Alan Kiev Gutiérrez Gómez | 1 h | 2 h | 3 h | 346.5 | pendiente | pendiente |
| **Total** | **1 h** | **2 h** | **3 h** | **346.5** | **pendiente** | **1 pendiente** |

---

## 02 Actividades realizadas

### 15 de diciembre (11:00 p. m. – 12:00 a. m.)
Configuración de entorno y conexión de datos con Supabase; análisis de la estructura del componente de comandas y preparación de la consulta para la vista operativa del taquero.

### 16 de diciembre (12:00 a. m. – 2:00 a. m.)
Implementación de la Plancha FIFO en tiempo real (`src/data/panel.js`), programación del semáforo de tiempos y prioridad, funcionalidad de "Marcar lista" conectada a la actualización de `estado_operativo` en base de datos, suscripción a Supabase Realtime sobre `public.comandas`, prevención de conflictos con el prototipo estático (`src/scripts/panel.js`), pruebas integrales entre roles (`mesero` y `taquero`) y envío de Pull Request hacia `devops-inplementacion-mokops`.

---

## 03 Resultados obtenidos
Plancha de cocina operando en tiempo real con ordenamiento FIFO y sincronización automática entre mesero y taquero sin recargar la página; actualización directa de estados en PostgreSQL/Supabase y entrega formal del código mediante Pull Request en GitHub.

---

> **Observación:** Jornada continua realizada de 11:00 p. m. del 15 de diciembre a 2:00 a. m. del 16 de diciembre de 2026 (1 hora el 15/12 y 2 horas el 16/12, a razón de $115.50/h).
