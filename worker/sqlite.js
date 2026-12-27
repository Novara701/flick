export function adapter(db) {
  return {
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
          return {
            first: () => rows()[0],
            all: () => ({ results: rows() }),
            run: () => db.run(sql, args),
          }
        },
      }
    },
    batch: (queries) => queries.map((q) => q.run()),
  }
}
