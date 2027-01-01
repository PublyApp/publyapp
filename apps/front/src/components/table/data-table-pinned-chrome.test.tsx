/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	PINNED_PAGER_CLASS,
	PINNED_TOOLBAR_CLASS,
} from '~/components/list/pinned-chrome';

import { DataTableCursorFooter, DataTableToolbar } from './data-table';

afterEach(cleanup);

describe('DataTable toolbar and pager, ready to be pinned', () => {
	test('by default they carry no pinning classes', () => {
		render(
			<>
				<DataTableToolbar testId="t" toolbarEnd={<span>end</span>} />
				<DataTableCursorFooter
					testId="t"
					pageIndex={0}
					size={10}
					onSizeChange={vi.fn<(size: number) => void>()}
					pageRowCount={3}
					hasPreviousPage={false}
					hasNextPage={false}
					isPaginationPending={false}
					onNextPage={vi.fn<() => void>()}
					onPreviousPage={vi.fn<() => void>()}
				/>
			</>,
		);

		expect(screen.getByTestId('t-toolbar').className).toBe(
			'publy-data-table-toolbar',
		);
		expect(screen.getByTestId('t-footer').className).toBe(
			'publy-data-table-footer',
		);
	});

	test('the toolbar publishes its height and takes the pinning classes', () => {
		const onHeightChange = vi.fn<(height: number) => void>();
		render(
			<DataTableToolbar
				testId="t"
				className={PINNED_TOOLBAR_CLASS}
				onHeightChange={onHeightChange}
			/>,
		);

		const toolbar = screen.getByTestId('t-toolbar');
		expect(toolbar.className).toContain('publy-data-table-toolbar');
		expect(toolbar.className).toContain('top-(--pinned-top)');
		expect(onHeightChange).toHaveBeenCalledWith(0);
	});

	test('the footer takes the pager classes next to its own', () => {
		render(
			<DataTableCursorFooter
				testId="t"
				className={PINNED_PAGER_CLASS}
				variant="flat"
				pageIndex={0}
				size={10}
				onSizeChange={vi.fn<(size: number) => void>()}
				pageRowCount={3}
				hasPreviousPage={false}
				hasNextPage={false}
				isPaginationPending={false}
				onNextPage={vi.fn<() => void>()}
				onPreviousPage={vi.fn<() => void>()}
			/>,
		);

		const footer = screen.getByTestId('t-footer');
		expect(footer.className).toContain('publy-data-table-footer--flat');
		expect(footer.className).toContain('md:sticky');
	});
});
