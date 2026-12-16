// Komponen input tanggal berformat dd/mm/yyyy dengan kalender native dan nilai ISO internal
import { useEffect, useRef, useState } from 'react'
import { Calendar, X } from 'lucide-react'

// Mengubah format YYYY-MM-DD menjadi dd/mm/yyyy untuk tampilan
function isoToDisplay(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const [yyyy, mm, dd] = iso.split('-')
  return `${dd}/${mm}/${yyyy}`
}

// Memvalidasi input dd/mm/yyyy dan mengonversinya ke YYYY-MM-DD
function parseDisplayToIso(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || '').trim())
  if (!m) return null
  const [, dd, mm, yyyy] = m
  const iso = `${yyyy}-${mm}-${dd}`
  const d = new Date(`${iso}T00:00:00Z`)
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return null
  return iso
}

// Menyisipkan garis miring otomatis saat pengguna mengetik angka tanggal
function formatMaskedDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

export default function DateInput({
  value = '',
  onChange,
  max,
  required = false,
  disabled = false,
  clearable = false,
  maxError = 'Tanggal tidak boleh melebihi batas maksimum.',
  ariaLabel = 'Tanggal (dd/mm/yyyy)',
  className = '',
}) {
  const [text, setText] = useState(() => isoToDisplay(value))
  const textRef = useRef(null)
  const pickerRef = useRef(null)

  useEffect(() => {
    setText(isoToDisplay(value))
  }, [value])

  function validateText(nextText) {
    const el = textRef.current
    if (!el) return
    const trimmed = nextText.trim()
    if (!trimmed) {
      el.setCustomValidity(required ? 'Isi tanggal dengan format dd/mm/yyyy.' : '')
      return
    }
    const iso = parseDisplayToIso(trimmed)
    if (!iso) {
      el.setCustomValidity('Gunakan format tanggal yang valid: dd/mm/yyyy (contoh: 13/12/2026).')
      return
    }
    if (max && iso > max) {
      el.setCustomValidity(maxError)
      return
    }
    el.setCustomValidity('')
  }

  function handleTextChange(e) {
    const formatted = formatMaskedDigits(e.target.value)
    setText(formatted)
    validateText(formatted)
    if (!formatted) {
      onChange('')
      return
    }
    const iso = parseDisplayToIso(formatted)
    if (iso && (!max || iso <= max)) {
      onChange(iso)
    }
  }

  function handleBlur() {
    validateText(text)
    if (!text.trim() && value) {
      onChange('')
    } else if (text.trim() && !parseDisplayToIso(text) && !required) {
      setText(isoToDisplay(value))
      if (textRef.current) textRef.current.setCustomValidity('')
    }
  }

  function openPicker() {
    if (disabled || !pickerRef.current) return
    try {
      pickerRef.current.showPicker()
    } catch {
      pickerRef.current.focus()
      pickerRef.current.click()
    }
  }

  function handlePickerChange(e) {
    const iso = e.target.value
    setText(isoToDisplay(iso))
    if (textRef.current) textRef.current.setCustomValidity('')
    onChange(iso)
  }

  function clearDate() {
    setText('')
    if (textRef.current) textRef.current.setCustomValidity('')
    onChange('')
  }

  return (
    <div className={`date-input-wrap${className ? ' ' + className : ''}`}>
      <input
        ref={textRef}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        aria-label={ariaLabel}
        required={required}
        disabled={disabled}
        maxLength={10}
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        onInvalid={() => validateText(text)}
      />
      {clearable && value && !disabled && (
        <button type="button" className="date-clear-btn" aria-label="Hapus filter tanggal" onClick={clearDate}>
          <X size={14} />
        </button>
      )}
      <button
        type="button"
        className="date-picker-btn"
        aria-label="Pilih tanggal dari kalender"
        disabled={disabled}
        onClick={openPicker}
      >
        <Calendar size={15} />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        className="date-native-hidden"
        disabled={disabled}
        max={max}
        value={value}
        onChange={handlePickerChange}
      />
    </div>
  )
}
