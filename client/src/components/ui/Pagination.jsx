import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

export default function Pagination({
  currentPage = 1,
  totalPages = 1,
  onPageChange,
  total = 0,
  limit = 20,
  onLimitChange,
  limitOptions = [10, 20, 50, 100],
  className = '',
}) {
  const page = Math.max(1, Number(currentPage) || 1);
  const maxPages = Math.max(1, Number(totalPages) || 1);

  if (total === 0 && maxPages <= 1) return null;

  const startItem = total > 0 ? (page - 1) * limit + 1 : 0;
  const endItem = total > 0 ? Math.min(page * limit, total) : 0;

  // Generate page numbers with ellipses on desktop
  const getPageNumbers = () => {
    const pages = [];
    if (maxPages <= 7) {
      for (let i = 1; i <= maxPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (page > 3) pages.push('...');
      const start = Math.max(2, page - 1);
      const end = Math.min(maxPages - 1, page + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (page < maxPages - 2) pages.push('...');
      if (!pages.includes(maxPages)) pages.push(maxPages);
    }
    return pages;
  };

  return (
    <div
      className={`flex flex-col md:flex-row items-center justify-between gap-3.5 pt-4 border-t border-border mt-4 ${className}`}
      aria-label="Pagination Navigation"
    >
      {/* Left side: Items count & optional page size select */}
      <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 text-xs text-muted tabular-nums">
        {total > 0 ? (
          <div>
            Showing <span className="font-semibold text-text">{startItem}</span> to{' '}
            <span className="font-semibold text-text">{endItem}</span> of{' '}
            <span className="font-semibold text-text">{total}</span> entries
          </div>
        ) : (
          <span>Page {page} of {maxPages}</span>
        )}

        {onLimitChange && (
          <div className="flex items-center gap-1.5 pl-2 border-l border-border">
            <span>Rows:</span>
            <select
              value={limit}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              className="min-h-[44px] rounded border border-border bg-card px-3 py-2 text-base text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
            >
              {limitOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Right side: Navigation Controls */}
      {maxPages > 1 && (
        <div className="flex items-center gap-1 sm:gap-1.5 w-full md:w-auto justify-center md:justify-end">
          {/* First Page Button */}
          {maxPages > 3 && (
            <button
              type="button"
              onClick={() => onPageChange(1)}
              disabled={page <= 1}
              className="p-2 min-h-[44px] min-w-[44px] rounded border border-border bg-card text-muted hover:text-text hover:bg-card disabled:opacity-40 disabled:pointer-events-none transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
              title="First Page"
              aria-label="First page"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
          )}

          {/* Previous Button */}
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            className="flex items-center gap-1 px-3 py-1.5 min-h-[44px] rounded border border-border bg-card text-xs font-medium text-text hover:bg-card disabled:opacity-40 disabled:pointer-events-none transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          {/* Mobile Current Page Badge */}
          <div className="sm:hidden flex min-h-[44px] items-center px-3 py-1.5 text-xs font-semibold text-text bg-primary-light rounded border border-border tabular-nums">
            {page} / {maxPages}
          </div>

          {/* Desktop Page Numbers */}
          <div className="hidden sm:flex items-center gap-1">
            {getPageNumbers().map((p, idx) => {
              if (p === '...') {
                return (
                  <span key={`dots-${idx}`} className="px-2 py-1 text-xs text-muted">
                    ...
                  </span>
                );
              }
              const isCurrent = p === page;
              return (
                <button
                  key={`page-${p}`}
                  type="button"
                  onClick={() => onPageChange(p)}
                  className={`min-h-[44px] min-w-[44px] rounded text-xs font-medium transition-colors tabular-nums focus:outline-none focus:ring-2 focus:ring-primary ${
                    isCurrent
                      ? 'bg-primary text-on-primary font-semibold shadow-xs'
                      : 'text-text hover:bg-card border border-transparent'
                  }`}
                  aria-current={isCurrent ? 'page' : undefined}
                  aria-label={`Go to page ${p}`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          {/* Next Button */}
          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= maxPages}
            className="flex items-center gap-1 px-3 py-1.5 min-h-[44px] rounded border border-border bg-card text-xs font-medium text-text hover:bg-card disabled:opacity-40 disabled:pointer-events-none transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label="Next page"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-4 w-4" />
          </button>

          {/* Last Page Button */}
          {maxPages > 3 && (
            <button
              type="button"
              onClick={() => onPageChange(maxPages)}
              disabled={page >= maxPages}
              className="p-2 min-h-[44px] min-w-[44px] rounded border border-border bg-card text-muted hover:text-text hover:bg-card disabled:opacity-40 disabled:pointer-events-none transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
              title="Last Page"
              aria-label="Last page"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

