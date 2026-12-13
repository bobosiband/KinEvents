import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export interface ModalProps {
  isOpen?: boolean
  open?: boolean
  onClose: () => void

  title?: string
  children: React.ReactNode
  footer?: React.ReactNode
  size?: 'sm' | 'md' | 'lg'
  closeOnEscape?: boolean
  closeOnBackdropClick?: boolean
  className?: string
}

/**
 * Modal / bottom-sheet dialog.
 *
 * Below `sm` the dialog snaps to the bottom of the viewport as a sheet,
 * scrolling its body while the title and footer stay pinned. At `sm` and
 * above it's centred. In both cases the body scrolls instead of getting
 * clipped, the page behind is scroll-locked, and focus is trapped.
 */
export const Modal = React.forwardRef<HTMLDivElement, ModalProps>(function Modal(
  {
    isOpen,
    open,
    onClose,
    title,
    children,
    footer,
    size = 'md',
    closeOnEscape = true,
    closeOnBackdropClick = true,
    className,
  },
  _ref,
) {
  const resolvedIsOpen = open ?? isOpen
  const modalRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!resolvedIsOpen || !closeOnEscape) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [resolvedIsOpen, closeOnEscape, onClose])

  useEffect(() => {
    if (!resolvedIsOpen) return

    const previousOverflow = document.body.style.overflow
    const previousPaddingRight = document.body.style.paddingRight
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = 'hidden'
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return
      const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusable || focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    focusable?.[0]?.focus()

    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.paddingRight = previousPaddingRight
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [resolvedIsOpen])

  if (!resolvedIsOpen) return null

  const sizeClasses: Record<NonNullable<ModalProps['size']>, string> = {
    sm: 'sm:max-w-md',
    md: 'sm:max-w-xl',
    lg: 'sm:max-w-3xl',
  }

  const modalClasses = [
    'relative flex w-full flex-col overflow-hidden bg-background shadow-2xl',
    'rounded-t-3xl sm:rounded-3xl sm:border sm:border-border',
    'max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-4rem)]',
    sizeClasses[size],
    className || '',
  ].filter(Boolean).join(' ')

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (!closeOnBackdropClick) return
    if (e.target === e.currentTarget) onClose()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-black/50 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <div
        ref={modalRef}
        className={modalClasses}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? 'modal-title' : undefined}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {title ? (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/60 px-6 pt-6 pb-4">
            <h2 id="modal-title" className="text-xl font-semibold">
              {title}
            </h2>
            <button
              type="button"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition hover:bg-muted/80 hover:text-foreground"
              onClick={onClose}
              aria-label="Close modal"
            >
              ×
            </button>
          </div>
        ) : null}

        <div
          data-testid="modal-body"
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-4"
        >
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 flex flex-wrap justify-end gap-3 border-t border-border/60 px-6 py-4 bg-background">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
})

Modal.displayName = 'Modal'

export default Modal
