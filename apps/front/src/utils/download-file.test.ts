/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { downloadFile, formatExportDateStamp } from '~/utils/download-file';

describe('downloadFile', () => {
	const createObjectURL = vi.fn<() => string>(() => 'blob:mock-url');
	const revokeObjectURL = vi.fn<(url: string) => void>();

	beforeEach(() => {
		createObjectURL.mockClear();
		revokeObjectURL.mockClear();
		URL.createObjectURL = createObjectURL;
		URL.revokeObjectURL = revokeObjectURL;
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	test('creates an object URL, clicks a download anchor, and defers revoking the URL', () => {
		vi.useFakeTimers();
		const clickSpy = vi
			.spyOn(HTMLAnchorElement.prototype, 'click')
			.mockImplementation(() => undefined);

		downloadFile({
			data: new ArrayBuffer(4),
			fileName: 'acme-members-2026-07-12.csv',
			mimeType: 'text/csv',
		});

		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(clickSpy).toHaveBeenCalledTimes(1);
		expect(revokeObjectURL).not.toHaveBeenCalled();

		vi.runAllTimers();

		expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
		vi.useRealTimers();
	});
});

describe('downloadFile CSV mark', () => {
	test('starts a CSV text with a UTF-8 byte order mark, and no other file', async () => {
		const blobs: Blob[] = [];
		URL.createObjectURL = (object) => {
			if (object instanceof Blob) {
				blobs.push(object);
			}
			return 'blob:x';
		};
		URL.revokeObjectURL = () => undefined;
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
			() => undefined,
		);

		downloadFile({
			data: 'name\r\nÉlodie',
			fileName: 'a.csv',
			mimeType: 'text/csv;charset=utf-8',
		});
		downloadFile({
			data: 'x',
			fileName: 'a.json',
			mimeType: 'application/json',
		});

		const csvBytes = new Uint8Array(await blobs[0]!.arrayBuffer());
		expect(Array.from(csvBytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
		expect(await blobs[1]!.text()).toBe('x');
		vi.restoreAllMocks();
	});
});

describe('formatExportDateStamp', () => {
	test('formats a date as zero-padded YYYY-MM-DD', () => {
		expect(formatExportDateStamp(new Date(2026, 0, 5))).toBe('2026-01-05');
		expect(formatExportDateStamp(new Date(2026, 10, 23))).toBe('2026-11-23');
	});
});
