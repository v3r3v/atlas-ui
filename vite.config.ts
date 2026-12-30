import { defineConfig } from 'vite'
import { resolve } from 'node:path'
export default defineConfig({
  resolve: {
    alias: ['core', 'advanced-table', 'gantt'].flatMap((name) =>
      ['style.css', ''].map((part) => ({
        find: '@v3r3v/' + name + (part ? '/' + part : ''),
        replacement: resolve('packages/' + name + '/src/' + (part ? 'theme.css' : 'index.ts')),
      })),
    ),
  },
})
