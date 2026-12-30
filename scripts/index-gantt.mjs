import { connect, close } from '../server/db.mjs'
import { demo } from '../server/policy.mjs'
import { indexSchedules } from '../server/gantt.mjs'

if (process.env.ATLAS_SQL_CONNECTION) throw Error('Use only with the default local demo connection.')
try {
  const db = await connect()
  const database = (await db.request().query('SELECT DB_NAME() AS db')).recordset[0].db
  if (database !== 'AtlasTableDemo') throw Error('Expected AtlasTableDemo')
  console.log('Indexed demo projects', await indexSchedules(db, demo.team, demo.region))
} finally {
  await close()
}
