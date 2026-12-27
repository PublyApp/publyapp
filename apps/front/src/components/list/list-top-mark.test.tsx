/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { ListTopMark } from './list-top-mark';

const scrollIntoView = vi.fn<(options: ScrollIntoViewOptions) => void>();

afterEach(() => {
	cleanup();
	scrollIntoView.mockReset();
});

const Page = ({
	pageIndex = 0,
	isPrevious = false,
}: {
	pageIndex?: number;
	isPrevious?: boolean;
}) => (
	<main>
		<ListTopMark pageIndex={pageIndex} isPrevious={isPrevious} />
		<div data-list-pager="">
			<button type="button">size</button>
		</div>
	</main>
);

const aboveTheScreen = (above: boolean) => {
	const mark = document.querySelector('span[aria-hidden]') as HTMLElement;
	mark.scrollIntoView = scrollIntoView;
	mark.getBoundingClientRect = () => ({ top: above ? -300 : 40 }) as DOMRect;
};

describe('ListTopMark', () => {
	test('goes back to the top of the list once the next page has arrived', () => {
		const { rerender } = render(<Page />);
		aboveTheScreen(true);
		rerender(<Page pageIndex={1} isPrevious />);
		expect(scrollIntoView).not.toHaveBeenCalled();
		rerender(<Page pageIndex={1} />);
		expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
	});

	test('goes back at once when the next page was already there', () => {
		const { rerender } = render(<Page />);
		aboveTheScreen(true);
		rerender(<Page pageIndex={1} />);
		expect(scrollIntoView).toHaveBeenCalledOnce();
	});

	test('goes back to the top when going to the previous page', () => {
		const { rerender } = render(<Page pageIndex={2} />);
		aboveTheScreen(true);
		rerender(<Page pageIndex={1} />);
		expect(scrollIntoView).toHaveBeenCalledOnce();
	});

	test('stays where it is when the top of the list is already in view', () => {
		const { rerender } = render(<Page />);
		aboveTheScreen(false);
		rerender(<Page pageIndex={1} />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	test('does not move for a click in the pager or for new rows on the same page', () => {
		const { rerender, getByText } = render(<Page />);
		aboveTheScreen(true);
		fireEvent.click(getByText('size'));
		rerender(<Page isPrevious />);
		rerender(<Page />);
		rerender(<Page />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	test('nothing stays armed after the page was reached', () => {
		const { rerender } = render(<Page />);
		aboveTheScreen(true);
		rerender(<Page pageIndex={1} />);
		scrollIntoView.mockClear();
		rerender(<Page pageIndex={1} isPrevious />);
		rerender(<Page pageIndex={1} />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});
