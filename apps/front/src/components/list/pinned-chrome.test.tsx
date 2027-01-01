/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { PinnedPager } from './pinned-chrome';

afterEach(cleanup);

describe('PinnedPager', () => {
	test('is the box the page rules read, around what it is given', () => {
		render(
			<PinnedPager>
				<span>footer</span>
			</PinnedPager>,
		);

		const box = screen.getByText('footer').parentElement;
		expect(box?.hasAttribute('data-list-pager')).toBe(true);
		expect(box?.className).toContain('md:sticky');
		expect(box?.className).toContain('md:bottom-0');
	});
});
