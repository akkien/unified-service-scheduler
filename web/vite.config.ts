/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Demo page (spec AC-27, ADR-0004): React + Tailwind via their Vite plugins; tests run in jsdom. */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  test: { environment: 'jsdom' },
});
