import { cleanup, fireEvent, render } from '@testing-library/react';
/**
 * @vitest-environment jsdom
 */
import { useRef } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { useListTop } from './use-list-top';

const scrollIntoView = vi.fn<(options: ScrollIntoViewOptions) => void>();

afterEach(() => {
	cleanup();
	scrollIntoView.mockReset();
});

const Page = ({
	rowsKey,
	isPrevious,
}: {
	rowsKey: string;
	isPrevious: boolean;
}) => {
	const anchor = useRef<HTMLSpanElement>(null);
	const pager = useRef<HTMLDivElement>(null);
	useListTop(anchor, pager, rowsKey, isPrevious);
	return (
		<main>
			<span ref={anchor} data-testid="anchor" />
			<div ref={pager}>
				<button type="button">next</button>
			</div>
		</main>
	);
};

const aboveTheScreen = (above: boolean) => {
	const mark = document.querySelector('[data-testid="anchor"]') as HTMLElement;
	mark.scrollIntoView = scrollIntoView;
	mark.getBoundingClientRect = () => ({ top: above ? -300 : 40 }) as DOMRect;
};

describe('useListTop', () => {
	test('goes back to the top of the list once the asked page has arrived', () => {
		const { rerender, getByText } = render(
			<Page rowsKey="a" isPrevious={false} />,
		);
		aboveTheScreen(true);
		fireEvent.click(getByText('next'));
		rerender(<Page rowsKey="a" isPrevious />);
		expect(scrollIntoView).not.toHaveBeenCalled();
		rerender(<Page rowsKey="b" isPrevious={false} />);
		expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
	});

	test('stays where it is when the top of the list is already in view', () => {
		const { rerender, getByText } = render(
			<Page rowsKey="a" isPrevious={false} />,
		);
		aboveTheScreen(false);
		fireEvent.click(getByText('next'));
		rerender(<Page rowsKey="b" isPrevious={false} />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	test('does not move for rows that changed without a pager click', () => {
		const { rerender } = render(<Page rowsKey="a" isPrevious={false} />);
		aboveTheScreen(true);
		rerender(<Page rowsKey="b" isPrevious={false} />);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});
