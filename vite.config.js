import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  // Development stays at localhost:5173/; production works at the project Pages URL.
  base: command === 'build' ? '/genealo-test/' : '/',
  build: {
    target: 'es2022',
  },
}));
