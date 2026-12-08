import { useEffect, useRef } from 'react'

// Calls onClose when a pointer press lands outside the referenced element,
// or when Escape is pressed. Listeners are only attached while `active`
// is true, so closed menus cost nothing.
export function useClickOutside(active, onClose) {
  const ref = useRef(null)

  useEffect(() => {
    if (!active) return undefined
    const onPointerDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose()
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [active, onClose])

  return ref
}
