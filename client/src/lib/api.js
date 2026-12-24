const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

// Backend errors arrive as { error: { message, code } } (see
// server/src/utils/ApiResponse.js). Reading data.error directly puts an
// OBJECT in ApiError.message, which the UI renders as "[object Object]"
// (seen on the sign-in page). Always extract a plain string.
function errorMessage(data, fallback) {
  if (data && typeof data === 'object') {
    if (data.error && typeof data.error === 'object' && data.error.message) return data.error.message
    if (typeof data.message === 'string' && data.message) return data.message
    if (typeof data.error === 'string' && data.error) return data.error
  }
  if (typeof data === 'string' && data) return data
  return fallback
}

async function request(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: 'include', // HTTP-only cookie auth
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  })

  const text = await res.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!res.ok) {
    throw new ApiError(errorMessage(data, `Request failed (${res.status})`), res.status, data)
  }
  return data
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  delete: (path, opts) => request(path, { ...opts, method: 'DELETE' }),

  /** Multipart upload (e.g. KDP report CSV/XLSX). No JSON content-type. */
  upload: async (path, formData, { signal } = {}) => {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
      signal,
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      throw new ApiError(errorMessage(data, `Upload failed (${res.status})`), res.status, data)
    }
    return data
  },

  /** Download a file (CSV/Excel export). Returns the Blob. */
  download: async (path, { signal } = {}) => {
    const res = await fetch(`${BASE_URL}${path}`, { credentials: 'include', signal })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new ApiError(errorMessage(data, `Download failed (${res.status})`), res.status, data)
    }
    return res.blob()
  },
}

export default api
