/**
 * @vitest-environment jsdom
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { EntityHeaderSkeleton, FieldRowsSkeleton } from './detail-skeleton';

afterEach(cleanup);

// tailwind-merge must leave exactly the caller's radius on a tile: an unknown
// utility such as `rounded-large` is not merged, so both classes would ship and
// the later one in the stylesheet would win.
const radiusClasses = (element: Element) =>
	element.className.split(' ').filter((name) => name.startsWith('rounded-'));

describe('FieldRowsSkeleton', () => {
	test('renders the requested number of input-height rows by default', () => {
		const { container } = render(<FieldRowsSkeleton count={5} />);

		const wrapper = container.firstElementChild as HTMLElement;
		expect(wrapper.getAttribute('data-slot')).toBe('field-rows-skeleton');
		expect(wrapper.className).toContain('space-y-4');
		const rows = wrapper.querySelectorAll('div.animate-pulse');
		expect(rows).toHaveLength(5);
		for (const row of rows) {
			expect(row.className).toContain('h-11');
			expect(row.className).toContain('md:h-10');
			expect(row.className).toContain('w-full');
			expect(radiusClasses(row)).toEqual([
				'rounded-[var(--publy-radius-control)]',
			]);
		}
	});

	test('lets the caller reshape rows and forwards props to the wrapper', () => {
		const { container } = render(
			<FieldRowsSkeleton
				count={2}
				rowClassName="h-20 w-full"
				data-testid="regional-loading"
				className="pt-2"
			/>,
		);

		const wrapper = container.firstElementChild as HTMLElement;
		expect(wrapper.getAttribute('data-testid')).toBe('regional-loading');
		expect(wrapper.className).toContain('pt-2');
		for (const row of wrapper.querySelectorAll('div.animate-pulse')) {
			expect(row.className).toContain('h-20');
		}
	});
});

describe('EntityHeaderSkeleton', () => {
	test('inline orientation places the tile beside stacked text lines', () => {
		const { container } = render(
			<EntityHeaderSkeleton
				tileClassName="size-14 rounded-[10px]"
				lines={['h-4 w-40', 'h-3 w-56']}
			/>,
		);

		const root = container.firstElementChild as HTMLElement;
		expect(root.getAttribute('data-slot')).toBe('entity-header-skeleton');
		expect(root.className).toContain('flex items-center gap-4');

		const [tile, textBox] = Array.from(root.children) as HTMLElement[];
		expect(tile.className).toContain('size-14');
		expect(radiusClasses(tile)).toEqual(['rounded-[10px]']);
		expect(textBox.className).toContain('space-y-1.5');

		const lines = textBox.querySelectorAll('div.animate-pulse');
		expect(lines).toHaveLength(2);
		expect(lines[0].className).toContain('w-40');
		expect(lines[1].className).toContain('w-56');
		expect(radiusClasses(lines[0])).toEqual([
			'rounded-[var(--publy-radius-control)]',
		]);
	});

	test('stacked orientation stacks the tile above flat text lines', () => {
		const { container } = render(
			<EntityHeaderSkeleton
				orientation="stacked"
				tileClassName="size-10 rounded-[10px]"
				lines={['h-3 w-2/3', 'h-3 w-full']}
			/>,
		);

		const root = container.firstElementChild as HTMLElement;
		expect(root.getAttribute('data-slot')).toBe('entity-header-skeleton');
		expect(root.className).toContain('flex flex-col gap-3');

		const children = root.querySelectorAll(':scope > div.animate-pulse');
		expect(children).toHaveLength(3);
		expect(children[0].className).toContain('size-10');
		expect(radiusClasses(children[0])).toEqual(['rounded-[10px]']);
		expect(children[1].className).toContain('w-2/3');
		expect(children[2].className).toContain('w-full');
	});
});
