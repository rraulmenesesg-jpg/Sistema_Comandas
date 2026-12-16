# Sistema de Comandas — Taquería Los Pepes

Sistema web para gestionar comandas, preparación, pagos y jornadas de la taquería.

## Estado actual

- Arquitectura objetivo: Astro + TypeScript + Supabase + Vercel.
- Persistencia y autenticación previstas: Supabase (PostgreSQL y Auth).
- Actualización en tiempo real prevista: Supabase Realtime, pendiente de spike técnico.
- La pantalla `/login` es únicamente una maqueta visual. Todavía no autentica usuarios ni consulta Supabase.
- El proyecto Astro creado localmente como `steadfast-saturn` todavía no está integrado correctamente en la raíz. El elemento `steadfast-saturn` de GitHub es un gitlink, no una carpeta con el código fuente disponible en este repositorio.

## Interfaz de login

- `src/pages/login.astro`: página de acceso, ruta `/login`.
- `src/styles/login.css`: estilos responsive.
- La interacción de mostrar/ocultar contraseña y el envío de demostración están dentro de la página. No se transmiten credenciales.

Para ejecutar la ruta debe integrarse el proyecto Astro completo en la raíz y existir `package.json`, `package-lock.json`, `astro.config.mjs` y la configuración de dependencias.

## Configuración de Supabase

1. Copia `.env.example` como `.env` en la raíz.
2. Sustituye `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_PUBLISHABLE_KEY` por los valores de Supabase Dashboard → Project Settings → API Keys.
3. No subas el archivo `.env` real.
4. Nunca expongas `service_role` ni Secret Keys mediante variables `PUBLIC_`.

La Publishable Key puede estar disponible en el cliente únicamente con políticas RLS correctamente configuradas. La seguridad no debe depender de ocultar esa clave.

## Estructura prevista

```text
Sistema_Comandas/
├── public/
├── src/
│   ├── components/
│   ├── layouts/
│   ├── lib/
│   ├── pages/
│   │   └── login.astro
│   └── styles/
│       └── login.css
├── documentacion/
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── astro.config.mjs
```

## Desarrollo local

Cuando Astro esté integrado en la raíz:

```powershell
npm ci
npm run dev
```

Astro suele iniciar en `http://localhost:4321`.

## Documentación

Consulta `documentacion/` para el PRD, los flujos operativos, el diagnóstico técnico y la guía visual.

## Próximos pasos técnicos

1. Integrar el proyecto Astro existente y corregir el gitlink `steadfast-saturn` sin perder archivos locales.
2. Verificar instalación, scripts y build de producción.
3. Configurar Supabase SSR/Auth con `@supabase/ssr` y `@supabase/supabase-js`.
4. Definir perfiles y roles (mesero, taquero, administrador) junto con políticas RLS.
5. Implementar autenticación y protección server-side de rutas.
6. Validar Supabase Realtime antes de adoptar el flujo operativo.

## Seguridad

- No guardar secretos en el repositorio.
- No utilizar credenciales privilegiadas desde el navegador.
- Validar permisos y reglas de negocio en servidor y base de datos.
- Mantener auditoría de cambios operativos.
