import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['shared/**/*.test.ts', 'src/**/*.test.ts', 'tests/**/*.test.ts', 'electron/main/**/*.test.ts']
  },
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'shared')
      }
    }
})