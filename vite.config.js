import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'out',
    rolldownOptions: { input: ['index.html', '404.html'] },
  },
});
