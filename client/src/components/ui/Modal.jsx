import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export default function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-2xl',
  fullScreen = false,
}) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    if (!isOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center overflow-hidden ${
        fullScreen
          ? 'items-center p-2 sm:p-4'
          : 'items-end p-0 sm:items-center sm:p-4'
      }`}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-sidebar/80 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Dialog */}
      <div
        className={`relative z-10 flex w-full flex-col border border-border bg-card shadow-2xl transition-transform ${
          fullScreen
            ? 'h-full max-w-none rounded-xl animate-in fade-in zoom-in-95'
            : `${maxWidth} max-h-[92dvh] rounded-t-2xl border-t sm:my-8 sm:max-h-[88vh] sm:rounded-xl sm:border animate-in slide-in-from-bottom sm:slide-in-from-bottom-2`
        }`}
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3.5 sm:px-6 sm:py-4 flex-shrink-0">
          <div className="min-w-0 pr-2">
            <h3 className="text-base sm:text-lg font-bold text-text truncate">{title}</h3>
            {description && (
              <p className="mt-0.5 text-xs text-muted truncate">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-muted hover:bg-primary-light hover:text-text transition-colors flex-shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center -mr-1 focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-safe sm:p-6">
          {children}
        </div>
      </div>
    </div>
  );
}

