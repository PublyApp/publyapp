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
	rowsKey,
	isPrevious,
	page = '1',
}: {
	rowsKey: string;
	isPrevious: boolean;
	page?: string;
}) => (
	<main>
		<ListTopMark rowsKey={rowsKey} isPrevious={isPrevious} />
		<div data-list-pager="">
			<button type="button">size</button>
			<span className="publy-pager-current">{page}</span>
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
		const { rerender } = render(<Page rowsKey="a" isPrevious={false} />);
		aboveTheScreen(true);
		rerender(<Page rowsKey="a" isPrevious page="2" />);
		expect(scrollIntoView).not.toHaveBeenCalled();
		rerender(<Page rowsKey="b" isPrevious={false} page="2" />);
		expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
	});

	test('stays where it is when the top of the list is already in view', () => {
		const { rerender } = render(<Page rowsKey="a" isPrevious={false} />);
		aboveTheScreen(false);
		rerender(<Page rowsKey="b" isPrevious={false} page="2" />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	test('does not move after the size menu was opened and closed', () => {
		const { rerender, getByText } = render(
			<Page rowsKey="a" isPrevious={false} />,
		);
		aboveTheScreen(true);
		fireEvent.click(getByText('size'));
		rerender(<Page rowsKey="b" isPrevious={false} />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	test('a size change with the same first row arms nothing for a later refresh', () => {
		const { rerender, getByText } = render(
			<Page rowsKey="a" isPrevious={false} />,
		);
		aboveTheScreen(true);
		fireEvent.click(getByText('size'));
		rerender(<Page rowsKey="a" isPrevious />);
		rerender(<Page rowsKey="a" isPrevious={false} />);
		rerender(<Page rowsKey="c" isPrevious={false} />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});
