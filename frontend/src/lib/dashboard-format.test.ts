import { describe, expect, it } from 'vitest';
import {
  buildDashboardHref,
  compareMetric,
  formatUpdatedLabel,
  formatZeroCostWarning,
  needsRangeNormalization,
  parseDashboardRange,
} from './dashboard-format';

describe('dashboard-format', () => {
  describe('range helpers (AC-13)', () => {
    it('parses valid ranges and defaults missing or unknown values to today', () => {
      expect(parseDashboardRange(null)).toBe('today');
      expect(parseDashboardRange('today')).toBe('today');
      expect(parseDashboardRange('7d')).toBe('7d');
      expect(parseDashboardRange('month')).toBe('month');
      expect(parseDashboardRange('year')).toBe('today');
      expect(parseDashboardRange('')).toBe('today');
    });

    it('identifies when ?range needs URL normalization', () => {
      expect(needsRangeNormalization(null)).toBe(false);
      expect(needsRangeNormalization('7d')).toBe(false);
      expect(needsRangeNormalization('month')).toBe(false);
      expect(needsRangeNormalization('today')).toBe(true);
      expect(needsRangeNormalization('year')).toBe(true);
      expect(needsRangeNormalization('')).toBe(true);
    });

    it('preserves unrelated query parameters when building dashboard links', () => {
      const params = new URLSearchParams('utm=launch&range=today');
      expect(buildDashboardHref('/dashboard', params, 'today')).toBe('/dashboard?utm=launch');
      expect(buildDashboardHref('/dashboard', params, '7d')).toBe('/dashboard?utm=launch&range=7d');
      expect(buildDashboardHref('/dashboard', new URLSearchParams('range=7d'), 'today')).toBe(
        '/dashboard',
      );
    });
  });

  describe('compareMetric (AC-6)', () => {
    it('returns No change when current equals previous, including both zero', () => {
      expect(compareMetric(0, 0, 'today')).toEqual({
        text: 'No change',
        direction: 'flat',
        tone: 'neutral',
      });
      expect(compareMetric(500, 500, '7d')).toEqual({
        text: 'No change',
        direction: 'flat',
        tone: 'neutral',
      });
      expect(compareMetric(-200, -200, 'month')).toEqual({
        text: 'No change',
        direction: 'flat',
        tone: 'neutral',
      });
    });

    it('returns New when previous is 0 and current is positive', () => {
      expect(compareMetric(250, 0, 'today')).toEqual({
        text: 'New',
        direction: 'up',
        tone: 'positive',
      });
    });

    it('returns Down from 0 when previous is 0 and current is negative', () => {
      expect(compareMetric(-250, 0, 'month')).toEqual({
        text: 'Down from 0',
        direction: 'down',
        tone: 'danger',
      });
    });

    it('handles non zero changes that round to 0% or -0%', () => {
      expect(compareMetric(10001, 10000, 'today')).toEqual({
        text: 'Under 1% up vs yesterday',
        direction: 'up',
        tone: 'positive',
      });
      expect(compareMetric(9999, 10000, '7d')).toEqual({
        text: 'Under 1% down vs previous 7 days',
        direction: 'down',
        tone: 'danger',
      });
      expect(compareMetric(9999, 10000, 'month')).toEqual({
        text: 'Under 1% down vs same days last month',
        direction: 'down',
        tone: 'danger',
      });
    });

    it('formats positive and negative whole percents with Unicode minus and window phrases', () => {
      expect(compareMetric(112, 100, 'today')).toEqual({
        text: '+12% vs yesterday',
        direction: 'up',
        tone: 'positive',
      });
      expect(compareMetric(92, 100, '7d')).toEqual({
        text: '\u22128% vs previous 7 days',
        direction: 'down',
        tone: 'danger',
      });
      expect(compareMetric(-50, -100, 'month')).toEqual({
        text: '+50% vs same days last month',
        direction: 'up',
        tone: 'positive',
      });
      expect(compareMetric(-150, -100, 'today')).toEqual({
        text: '\u221250% vs yesterday',
        direction: 'down',
        tone: 'danger',
      });
      expect(compareMetric(50, -50, '7d')).toEqual({
        text: '+200% vs previous 7 days',
        direction: 'up',
        tone: 'positive',
      });
      expect(compareMetric(-50, 50, 'month')).toEqual({
        text: '\u2212200% vs same days last month',
        direction: 'down',
        tone: 'danger',
      });
    });
  });

  describe('formatZeroCostWarning (AC-5)', () => {
    it('returns null for zero and singular/plural warnings for positive counts', () => {
      expect(formatZeroCostWarning(0)).toBeNull();
      expect(formatZeroCostWarning(1)).toBe(
        '1 sold item has no cost set, so profit may be overstated',
      );
      expect(formatZeroCostWarning(3)).toBe(
        '3 sold items have no cost set, so profit may be overstated',
      );
    });
  });

  describe('formatUpdatedLabel (AC-14)', () => {
    it('formats relative elapsed minutes without network polling', () => {
      const start = 1_700_000_000_000;
      expect(formatUpdatedLabel(start, start - 30_000)).toBe('Updated just now');
      expect(formatUpdatedLabel(start, start)).toBe('Updated just now');
      expect(formatUpdatedLabel(start, start + 59_000)).toBe('Updated just now');
      expect(formatUpdatedLabel(start, start + 60_000)).toBe('Updated 1 min ago');
      expect(formatUpdatedLabel(start, start + 5 * 60_000)).toBe('Updated 5 min ago');
      expect(formatUpdatedLabel(start, start + 59 * 60_000)).toBe('Updated 59 min ago');
      expect(formatUpdatedLabel(start, start + 60 * 60_000)).toBe('Updated over 1 hr ago');
    });
  });
});
