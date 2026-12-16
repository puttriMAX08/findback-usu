// Komponen pagination reusable dan hook usePagination untuk membagi daftar panjang per halaman
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

// Memotong array per halaman dengan auto-reset saat filter berubah dan clamp aman
export function usePagination(items = [], pageSize = 9, resetKey = '') {
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [resetKey])

  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return items.slice(start, start + pageSize)
  }, [items, safePage, pageSize])

  return {
    page: safePage,
    totalPages,
    totalItems,
    pageSize,
    pagedItems,
    setPage,
  }
}

// Menyusun daftar nomor halaman beserta elipsis (…) jika total halaman banyak
function buildPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) pages.push('ellipsis-left')
  for (let p = start; p <= end; p++) pages.push(p)
  if (end < total - 1) pages.push('ellipsis-right')
  pages.push(total)
  return pages
}

// Bar navigasi halaman (Sebelumnya, angka halaman, Berikutnya)
export default function Pagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPage,
  label = 'item',
  scrollTargetId,
}) {
  if (!totalPages || totalPages <= 1) return null

  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, totalItems)
  const numbers = buildPageNumbers(page, totalPages)

  function go(nextPage) {
    const target = Math.min(Math.max(1, nextPage), totalPages)
    if (target === page) return
    onPage(target)
    if (scrollTargetId && typeof document !== 'undefined') {
      const el = document.getElementById(scrollTargetId)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <nav className="fb-pagination" aria-label="Navigasi halaman">
      <span className="fb-pagination-info">
        Menampilkan <strong>{start}–{end}</strong> dari <strong>{totalItems}</strong> {label}
      </span>
      <div className="fb-pagination-controls">
        <button
          type="button"
          className="fb-page-btn"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft size={15} />
          <span className="fb-page-nav-text">Sebelumnya</span>
        </button>

        <div className="fb-page-numbers">
          {numbers.map(n => (
            typeof n === 'string' ? (
              <span key={n} className="fb-page-ellipsis" aria-hidden="true">…</span>
            ) : (
              <button
                key={n}
                type="button"
                className={`fb-page-num${n === page ? ' is-active' : ''}`}
                aria-current={n === page ? 'page' : undefined}
                onClick={() => go(n)}
              >
                {n}
              </button>
            )
          ))}
        </div>

        <button
          type="button"
          className="fb-page-btn"
          disabled={page >= totalPages}
          onClick={() => go(page + 1)}
          aria-label="Halaman berikutnya"
        >
          <span className="fb-page-nav-text">Berikutnya</span>
          <ChevronRight size={15} />
        </button>
      </div>
    </nav>
  )
}
