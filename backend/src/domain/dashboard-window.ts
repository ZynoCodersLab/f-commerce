import type { DashboardRange } from '@f-commerce/contracts';

export interface DashboardWindows {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
}

function parseIsoDate(value: string): { year: number; month: number; day: number } {
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
}

function formatUtcDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addCalendarDays(isoDate: string, deltaDays: number): string {
  const { year, month, day } = parseIsoDate(isoDate);
  return formatUtcDate(new Date(Date.UTC(year, month - 1, day + deltaDays)));
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Resolve inclusive business calendar windows `[from, to]` and
 * `[previousFrom, previousTo]` from a plain `YYYY-MM-DD` date string using
 * UTC calendar arithmetic so local server timezones never shift a day.
 */
export function resolveDashboardWindows(range: DashboardRange, today: string): DashboardWindows {
  switch (range) {
    case 'today': {
      const yesterday = addCalendarDays(today, -1);
      return {
        from: today,
        to: today,
        previousFrom: yesterday,
        previousTo: yesterday,
      };
    }
    case '7d':
      return {
        from: addCalendarDays(today, -6),
        to: today,
        previousFrom: addCalendarDays(today, -13),
        previousTo: addCalendarDays(today, -7),
      };
    case 'month': {
      const { year, month, day } = parseIsoDate(today);
      const from = formatUtcDate(new Date(Date.UTC(year, month - 1, 1)));
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const clampedDay = Math.min(day, daysInMonth(prevYear, prevMonth));
      const previousFrom = formatUtcDate(new Date(Date.UTC(prevYear, prevMonth - 1, 1)));
      const previousTo = formatUtcDate(new Date(Date.UTC(prevYear, prevMonth - 1, clampedDay)));
      return {
        from,
        to: today,
        previousFrom,
        previousTo,
      };
    }
  }
}
