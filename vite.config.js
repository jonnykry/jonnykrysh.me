import { defineConfig } from 'vite';
import typegpu from 'unplugin-typegpu/vite';

export default defineConfig({
  plugins: [typegpu()],
  build: {
    outDir: 'out',
    rolldownOptions: { input: ['index.html', '404.html', 'type.html'] },
  },
});
