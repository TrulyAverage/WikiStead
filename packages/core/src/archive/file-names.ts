/** Names that Windows keeps for devices. */
const DEVICES = /^(con|prn|aux|nul|com\d|lpt\d)$/i
/** Most systems allow 255 bytes. This leaves room for the ending and a number. */
const LONGEST = 200

/** Makes names that every system can unpack. Each one is given out only once. */
export function createFileNames(): (folders: string[], name: string, ending: string) => string {
  const taken = new Set<string>()
  return (folders, name, ending) => {
    const path = [...folders, name].map(safe).join('/')
    for (let number = 1; ; number++) {
      const candidate = `${path}${number === 1 ? '' : `-${number}`}${ending}`
      const key = candidate.normalize('NFD').toUpperCase()
      if (taken.has(key)) continue
      taken.add(key)
      return candidate
    }
  }
}

function safe(name: string): string {
  let short = ''
  for (const character of name) {
    if (Buffer.byteLength(short) + Buffer.byteLength(character) > LONGEST) break
    short += character
  }
  return DEVICES.test(short) ? `${short}_` : short
}
