import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Mirrors the `@/*` path in tsconfig.json, so a test can import a route handler
// (which pulls in `@/lib/...` and `@/services/...`) the way the app does.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
});
