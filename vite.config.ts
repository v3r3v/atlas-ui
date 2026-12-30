import { defineConfig } from 'vite'
import { resolve } from 'node:path'
export default defineConfig({
  resolve: {
    alias: ['core', 'advanced-table', 'gantt'].flatMap((name) =>
      (name === 'advanced-table' ? ['source', 'editing', 'style.css', ''] : ['style.css', '']).map(
        (part) => ({
          find: '@v3r3v/' + name + (part ? '/' + part : ''),
          replacement: resolve(
            'packages/' +
              name +
              '/src/' +
              (part === 'style.css' ? 'theme.css' : (part || 'index') + '.ts'),
          ),
        }),
      ),
    ),
  },
})
