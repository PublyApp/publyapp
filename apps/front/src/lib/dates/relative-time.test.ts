import { describe, expect, test } from 'vitest';

import { formatRelativePast } from './relative-time';

const NOW = new Date('2026-12-17T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatRelativePast', () => {
	test('null under a minute, and for a future instant', () => {
		expect(formatRelativePast(ago(59_000), NOW, 'en')).toBeNull();
		expect(formatRelativePast(ago(-5 * MINUTE), NOW, 'en')).toBeNull();
	});

	test('minutes, hours then days, in the viewer language', () => {
		expect(formatRelativePast(ago(5 * MINUTE), NOW, 'en')).toBe(
			'5 minutes ago',
		);
		expect(formatRelativePast(ago(2 * HOUR + 30 * MINUTE), NOW, 'fr')).toBe(
			'Il y a 2 heures',
		);
		expect(formatRelativePast(ago(3 * DAY), NOW, 'fr')).toBe('Il y a 3 jours');
		expect(formatRelativePast(ago(1 * HOUR), NOW, 'en')).toBe('1 hour ago');
	});
});
