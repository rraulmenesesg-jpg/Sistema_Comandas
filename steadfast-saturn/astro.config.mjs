// @ts-check
import { defineConfig } from 'astro/config';

// Las rutas operativas conservan el formato /rol/ usado por el login.
export default defineConfig({ trailingSlash: "always" });
