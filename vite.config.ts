import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  server: {
    // Reached over Tailscale (IP and MagicDNS). Vite otherwise rejects
    // unknown Host headers with 403.
    allowedHosts: ['.ts.net', 'z-frint', 'localhost', '.local'],
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    allowedHosts: ['.ts.net', 'z-frint', 'localhost', '.local'],
    host: '0.0.0.0',
    port: 4173,
  },
});