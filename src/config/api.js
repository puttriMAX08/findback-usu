// Klien HTTP frontend: mengelola token sesi (sessionStorage) dan pemanggilan fetch ke /api
const SESSION_KEY = 'findback-session'

// Menyimpan atau menghapus token sesi Bearer di sessionStorage tab browser
export function setSession(token) {
  if (token) sessionStorage.setItem(SESSION_KEY, token)
  else sessionStorage.removeItem(SESSION_KEY)
}

// Mengirim permintaan HTTP JSON ke /api dengan header Authorization otomatis
export async function request(path, { method = 'GET', body, signal, responseType } = {}) {
  const token = sessionStorage.getItem(SESSION_KEY)
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch('/api' + path, {
    method, headers, signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 204) return null

  if (response.ok && responseType === 'blob') return response.blob()
  const isJson = response.headers.get('content-type')?.includes('application/json')
  const data = isJson ? await response.json() : null
  if (!response.ok || !isJson) {
    throw Object.assign(new Error(data?.error || 'Permintaan gagal.'), { status: response.status })
  }
  return data
}
