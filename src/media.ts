// Android photo providers can return non-seekable handles. Read once while the
// picker still owns the selection, without changing the bytes or EXIF metadata.
const types: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  mkv: 'video/x-matroska',
}
export const imageType = (type: string) => /^image\/(jpeg|png|webp|gif|avif|heic|heif|bmp)$/i.test(type)
export const videoType = (type: string) => /^video\/(mp4|webm|quicktime|3gpp|x-matroska)$/i.test(type)
export function mediaType(file: File, head?: Uint8Array) {
  const declared = file.type.toLowerCase().split(';')[0]
  const inferred = types[file.name.split('.').pop()!.toLowerCase()]
  if (head) {
    const str = String.fromCharCode(...head.subarray(0, 16))
    if (head[0] === 255 && head[1] === 216 && head[2] === 255) return 'image/jpeg'
    if (str.startsWith('\x89PNG')) return 'image/png'
    if (str.startsWith('GIF8')) return 'image/gif'
    if (str.startsWith('RIFF') && str.slice(8, 12) === 'WEBP') return 'image/webp'
    if (str.slice(4, 8) === 'ftyp') {
      const brand = str.slice(8, 12)
      if (/^hei[cx]|^mif1/.test(brand)) return 'image/heic'
      if (/^avi[fs]/.test(brand)) return 'image/avif'
      if (/^(isom|iso[2-9]|mp4.|avc1|M4V )/.test(brand) && !declared.startsWith('audio/'))
        return 'video/mp4'
    }
  }
  if (imageType(declared) || videoType(declared)) return declared
  return inferred || declared
}
const temporary = new WeakMap<Blob, string>()
async function remove(key: string) {
  try {
    await (await navigator.storage.getDirectory()).removeEntry(key)
  } catch {
    /* swept on next launch */
  }
}
export function discardSource(file?: Blob) {
  if (!file) return
  const key = temporary.get(file)
  if (key) {
    temporary.delete(file)
    void remove(key)
  }
}
function readWithFileReader(file: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.onabort = () => reject(Error('Read interrupted'))
    reader.readAsArrayBuffer(file)
  })
}
export async function readBytes(file: Blob) {
  try {
    const bytes = await file.arrayBuffer()
    if (bytes.byteLength === file.size) return bytes
  } catch {
    /* Some providers only support FileReader. */
  }
  const result = await readWithFileReader(file)
  if (result.byteLength !== file.size) throw Error('Incomplete file')
  return result
}
export async function prepare(file: File, remaining: number, abort: AbortSignal) {
  const type = mediaType(file)
  if (!file.size && (imageType(type) || videoType(type))) throw Error('Empty media')
  const wrap = (data: BlobPart, mime: string) =>
    new File([data], file.name, { type: mime, lastModified: file.lastModified })
  if (file.size <= Math.min(remaining, 24 * 1024 * 1024)) {
    const bytes = await readBytes(file)
    return {
      file: wrap(bytes, mediaType(file, new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength)))),
      memory: bytes.byteLength,
    }
  }
  // Stream large videos into browser-private temporary storage to keep memory bounded.
  const key =
    'flick-' +
    Date.now() +
    '-' +
    crypto.getRandomValues(new Uint32Array(4)).reduce((s, v) => s + v.toString(16).padStart(8, '0'), '')
  if (navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory()
      const handle = await root.getFileHandle(key, { create: true })
      await file.stream().pipeTo(await handle.createWritable(), { signal: abort })
      const local = await handle.getFile()
      if (local.size !== file.size) throw Error('Incomplete file')
      const head = new Uint8Array(await local.slice(0, 16).arrayBuffer())
      const result = wrap(local, mediaType(file, head))
      temporary.set(result, key)
      return { file: result, memory: 0 }
    } catch {
      await remove(key)
      abort.throwIfAborted()
    }
  }
  // Quota or API unavailable. Keep the original picker handle and stream it in order.
  const reader = file.stream().getReader()
  try {
    const head = await reader.read()
    if (!head.value?.length) throw Error('Unavailable file')
    const mime = mediaType(file, head.value)
    return { file: mime === file.type ? file : wrap(file, mime), memory: 0 }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
