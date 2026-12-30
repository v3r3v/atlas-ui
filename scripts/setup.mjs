import { setupSQL } from '../server/seed.mjs'
import { writeFileSync, readFileSync } from 'node:fs'
writeFileSync(
  'server/setup.sql',
  setupSQL() +
    '\n' +
    ['order', 'enterprise', 'gantt']
      .map((name) => readFileSync('server/' + name + '.sql', 'utf-8').trimEnd())
      .join('\n'),
)
