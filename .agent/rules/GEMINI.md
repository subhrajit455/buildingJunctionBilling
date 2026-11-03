## UI / Design system (follow strictly)
- Font: Inter (Google Fonts), base size 14px. Use tabular-nums on all
  amounts and quantities. Right-align numeric columns.
- Colors (define as Tailwind theme tokens, never hardcode hex in components):
  sidebar #0F172A, sidebar-accent #FBBF24, primary #C2410C,
  primary-hover #9A3412, page-bg #F8FAFC, surface #FFFFFF,
  border #E2E8F0, text #0F172A, muted #64748B,
  success #15803D, danger #B91C1C, warning #B45309, info #1D4ED8.
- Layout: dark fixed sidebar (w-64), light content area, top bar with
  page title and logout. Content max width 1280px, padding 24px.
- Components: build reusable ones in client/src/components/ui:
  Button (primary/secondary/danger/ghost), Input, Select, Card,
  Table, Badge, Modal, PageHeader, EmptyState, Spinner, Toast.
  Use these everywhere; no one-off styling.
- Radius 8px, border 1px slate-200, shadow-sm on cards.
- Every list page needs: loading state, empty state, error state.
- Forms: label above input, inline validation errors in red under
  the field, primary button bottom-right.
- Currency: format with Intl.NumberFormat('en-IN') as ₹ via one
  helper in client/src/utils/format.js. Dates: DD MMM YYYY.
- Must be usable on a laptop and tablet widths. Tables scroll
  horizontally on small screens.

## Purchase / ledger conventions
- Supplier ledger: "credit" increases what we owe the supplier,
  "debit" reduces it. balanceAfter = previous balance + credit - debit
  (positive = we owe them).
- Average cost is stored per baseUnit and excludes GST:
  newAvg = (oldStock*oldAvg + baseQty*ratePerBaseUnit) / (oldStock+baseQty)
  where ratePerBaseUnit = enteredRate / unit.factor.
- Always read the supplier's last LedgerEntry inside the same
  transaction to compute balanceAfter, to avoid race conditions.
- Purchase documents are never deleted. Cancelling creates reversing
  StockMovement and LedgerEntry rows.
- Document numbers (PUR-YYYY-0001) come from the Counter collection.