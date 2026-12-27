import { adapter } from '../worker/sqlite.js'
import { readFile } from 'node:fs/promises'
import init from 'sql.js'
const SQL = await init(),
  db = new SQL.Database()
db.run('PRAGMA foreign_keys=ON')
db.run(await readFile('drizzle/0000_pairing.sql', 'utf8'))
export default adapter(db)
