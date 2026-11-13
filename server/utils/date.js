/**
 * Normalizes an input date into a Date object.
 * If input is a date-only string (e.g. 'YYYY-MM-DD'), merges the current local time-of-day
 * so that transactions created sequentially on the same calendar day retain their real-time chronological order.
 *
 * @param {string|Date} [inputDate]
 * @returns {Date}
 */
const parseTransactionDate = (inputDate) => {
  const now = new Date();
  if (!inputDate) return now;

  if (inputDate instanceof Date) {
    return isNaN(inputDate.getTime()) ? now : inputDate;
  }

  if (typeof inputDate === 'string') {
    const trimmed = inputDate.trim();
    if (!trimmed) return now;

    // Matches 'YYYY-MM-DD'
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [year, month, day] = trimmed.split('-').map(Number);
      return new Date(
        year,
        month - 1,
        day,
        now.getHours(),
        now.getMinutes(),
        now.getSeconds(),
        now.getMilliseconds()
      );
    }

    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? now : parsed;
  }

  return now;
};

module.exports = {
  parseTransactionDate,
};

