const dateOnlyPart = (value) => {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
  return match ? match[1] : null;
};

export const formatExpenseDateInput = (value) => {
  if (!value) return '';
  const dateOnly = dateOnlyPart(value);
  if (dateOnly) return dateOnly;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

export const formatExpenseDate = (value) => {
  if (!value) return '—';
  const dateOnly = dateOnlyPart(value);
  const date = new Date(dateOnly ? `${dateOnly}T00:00:00.000Z` : value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
};
