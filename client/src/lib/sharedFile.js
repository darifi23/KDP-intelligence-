// Shared-file handoff from the Android app (Share -> KDP Intelligence).
// The native wrapper reads the shared CSV and calls
// window.__kdpReceiveSharedFile(name, base64) — this module turns it into
// a real File and hands it to the Imports page, even if Imports mounts
// later (e.g. the user had to sign in first).
let lastSharedFile = null
const listeners = new Set()

export function getLastSharedFile() {
  return lastSharedFile
}

export function consumeSharedFile() {
  const file = lastSharedFile
  lastSharedFile = null
  return file
}

export function onSharedFile(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function receiveSharedFile(name, base64) {
  try {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const file = new File([bytes], name || 'shared-report.csv', { type: 'text/csv' })
    lastSharedFile = file
    listeners.forEach((fn) => fn(file))
    return true
  } catch {
    return false
  }
}
