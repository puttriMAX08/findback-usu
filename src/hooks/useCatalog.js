// Hook pencarian & filter katalog laporan ke endpoint /api/items dengan AbortController
import { useEffect, useState } from 'react'
import { request } from '../config/api'

// Mengembalikan daftar laporan yang cocok dengan filter pencarian aktif
export function useCatalog(items, filters) {
  const query = new URLSearchParams(filters).toString()
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    request('/items?' + query, { signal: controller.signal })
      .then(({ ids }) => setResult({ query, ids }))
      .catch(error => {
        if (!controller.signal.aborted) setResult({ query, error: error.message })
      })
    // Setiap snapshot baru memicu pencarian ulang setelah perubahan transaksi.
    return () => controller.abort()
  }, [items, query])

  const pending = result?.query !== query
  const error = pending ? '' : result.error
  const ids = new Set(pending ? [] : result.ids)
  return { list: items.filter(item => ids.has(item.id)), pending, error }
}
