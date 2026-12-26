import { readFile } from 'node:fs/promises'
import init from 'sql.js'
const SQL = await init(),
  db = new SQL.Database()
db.run('PRAGMA foreign_keys=ON')
db.run(await readFile('drizzle/0000_pairing.sql', 'utf8'))
const DB = {
  prepare(sql) {
    return {
      bind(...args) {
        const rows = () => {
          const stmt = db.prepare(sql)
          try {
            stmt.bind(args)
            const out = []
            while (stmt.step()) out.push(stmt.getAsObject())
            return out
          } finally {
            stmt.free()
          }
        }
        return { first: () => rows()[0], all: () => ({ results: rows() }), run: () => db.run(sql, args) }
      },
    }
  },
  batch: (queries) => queries.map((q) => q.run()),
}
export default DB
