import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const root = import.meta.dirname

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve(root, 'shared')
      }
    },
    build: {
      lib: {
        entry: resolve(root, 'electron/main/index.ts')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve(root, 'shared')
      }
    },
    build: {
      lib: {
        entry: resolve(root, 'electron/preload/index.ts')
      }
    }
  },
  renderer: {
    root: resolve(root, 'src/renderer'),
    resolve: {
      alias: {
        '@shared': resolve(root, 'shared'),
        '@renderer': resolve(root, 'src'),
        '@shared/types': resolve(root, 'shared/types.ts')
      }
    },
    build: {
      rollupOptions: {
        input: resolve(root, 'src/renderer/index.html')
      }
    },
    plugins: [react()]
  }
})