import { Pipe, PipeTransform } from '@angular/core';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]];
const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });

/** "3 hr. ago"; a date once it is over a week old. */
@Pipe({ name: 'ago' })
export class AgoPipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    if (!value) return '';
    const then = new Date(value);
    const elapsed = Date.now() - then.getTime();
    if (elapsed < 60_000) return 'just now';
    if (elapsed > 7 * UNITS[0][1]) return then.toLocaleDateString('en', { month: 'short', day: 'numeric' });
    const [unit, ms] = UNITS.find(([, size]) => elapsed >= size)!;
    return format.format(-Math.floor(elapsed / ms), unit);
  }
}
