const AMOUNT = /amount|revenue|price|total|sales|cost|spend|value|profit/i;

/** Whether a percentage counts to 1 or to 100. Answers saved before the API said so have none. */
export type PercentUnit = 'fraction' | 'percent';

export function formatPercent(value: number, unit?: PercentUnit): string {
  const fraction = unit ? unit === 'fraction' : Math.abs(value) <= 1;
  return `${(fraction ? value * 100 : value).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
}

/** A cell or KPI value as the reader sees it. */
export function formatValue(value: unknown, semanticType?: string, unit?: PercentUnit): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') {
    if (semanticType === 'Percentage') return formatPercent(value, unit);
    const digits = Number.isInteger(value) ? 0 : 2;
    return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** A headline figure: past a thousand, cents only get in the way. */
export function formatHeadline(value: unknown, semanticType?: string, unit?: PercentUnit): string {
  return typeof value === 'number' && Math.abs(value) >= 1000 && semanticType !== 'Percentage' ? Math.round(value).toLocaleString() : formatValue(value, semanticType, unit);
}

export function isNumericColumn(semanticType?: string, field = ''): boolean {
  return ['Quantity', 'Count', 'Amount', 'Percentage', 'Number'].includes(semanticType ?? '') || AMOUNT.test(field);
}
