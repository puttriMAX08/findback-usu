// Hook indikator loading otomatis pada tombol dan banner saat mutasi API berjalan
import { useEffect, useRef, useState } from 'react'

export function useActionFeedback() {
  const trigger = useRef(null)
  const pending = useRef(new Set())
  const [processing, setProcessing] = useState(false)

  useEffect(() => {
    // Only associate a button with work started by that click or form submission.
    function capture(event) {
      const button = event.type === 'submit' ? event.submitter : event.target.closest?.('button')
      trigger.current = button
      setTimeout(() => {
        if (trigger.current === button) trigger.current = null
      }, 0)
    }
    document.addEventListener('click', capture, true)
    document.addEventListener('submit', capture, true)
    return () => {
      document.removeEventListener('click', capture, true)
      document.removeEventListener('submit', capture, true)
    }
  }, [])

  // Menandai tombol pemicu sebagai loading dan mengembalikan fungsi pembersih
  function startAction() {
    const button = trigger.current
    const task = { button }
    const tasks = pending.current
    tasks.add(task)
    if (button) button.dataset.fbLoading = 'true'
    // Keep quick requests from flashing a page-wide indicator.
    const timer = setTimeout(() => setProcessing(true), 280)
    return () => {
      clearTimeout(timer)
      tasks.delete(task)
      if (button && ![...tasks].some(other => other.button === button)) {
        delete button.dataset.fbLoading
      }
      if (!tasks.size) setProcessing(false)
    }
  }

  return { processing, startAction }
}
