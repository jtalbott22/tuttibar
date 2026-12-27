import { defineConfig } from 'vite';
// Relative paths so the build works from any folder, bucket or GitHub Pages.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 800 } });
