const AMOUNT = /amount|revenue|price|total|sales|cost|spend|value|profit/i;

/** A cell or KPI value as the reader sees it. */
export function formatValue(value: unknown, semanticType?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') {
    if (semanticType === 'Percentage') return `${(Math.abs(value) <= 1 ? value * 100 : value).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
    const digits = Number.isInteger(value) ? 0 : 2;
    return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function isNumericColumn(semanticType?: string, field = ''): boolean {
  return ['Quantity', 'Count', 'Amount', 'Percentage', 'Number'].includes(semanticType ?? '') || AMOUNT.test(field);
}
