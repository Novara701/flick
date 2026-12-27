import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { get, put, head, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob'
import init from 'sql.js/dist/sql-wasm-inline.js'
import { adapter } from './sqlite.js'

const sqlite = init()
const schema = readFile(new URL('../drizzle/0000_pairing.sql', import.meta.url), 'utf8')
const path = 'signaling/v1.sqlite'

// Each request gets its own snapshot. If another function commits between
// read and write, replay the operation against the latest private version.
export async function withDatabase(action, store = { get, put, head }) {
  const SQL = await sqlite
  for (let attempt = 0; attempt < 6; attempt++) {
    // After a conflict, obtain the authoritative storage ETag before reading
    // again. A concurrent writer after this point invalidates the next put.
    const metadata =
      attempt && store.head
        ? await store.head(path).catch((error) => {
            if (!(error instanceof BlobNotFoundError)) throw error
          })
        : undefined
    const current = await store.get(path, { access: 'private', useCache: false })
    // HTTP reads can quote the entity tag. The write API expects the bare value.
    const version = metadata?.etag || current?.blob.etag.replace(/^(?:W\/)?"(.+)"$/, '$1')
    if (current && !version) throw new Error('Missing snapshot version')
    const bytes = current ? new Uint8Array(await new Response(current.stream).arrayBuffer()) : undefined
    const db = new SQL.Database(bytes)
    try {
      db.run('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON')
      if (!current) db.run(await schema)
      const result = await action(adapter(db))
      if (!db.exec('SELECT total_changes()')[0].values[0][0]) return result
      try {
        await store.put(path, db.export(), {
          access: 'private',
          addRandomSuffix: false,
          contentType: 'application/octet-stream',
          ttlDays: 1,
          ...(current ? { ifMatch: version } : { allowOverwrite: false }),
        })
        return result
      } catch (error) {
        if (attempt === 5)
          console.warn(
            'Snapshot contention',
            error.constructor.name,
            version?.length,
            current?.blob.etag.length,
          )
        // Two cold starts may both see a missing object. Creation is exclusive.
        if (
          !(error instanceof BlobPreconditionFailedError) &&
          (current || !/already exists/i.test(error.message))
        )
          throw error
      }
    } finally {
      db.close()
    }
    await wait((15 + Math.random() * 30) * 2 ** attempt)
  }
  throw new Error('Concurrent pairing updates')
}
