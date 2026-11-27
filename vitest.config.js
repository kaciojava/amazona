// Configuração do Vitest (o "executor" dos testes).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Variáveis de ambiente usadas apenas nos testes
    env: {
      JWT_SECRET: 'segredo-de-teste',
    },
    coverage: {
      provider: 'v8',
      include: ['backend/**/*.js'],
      exclude: ['backend/data.js'],
      reporter: ['text', 'html'],
    },
  },
});
