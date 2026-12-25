/**
 * @vitest-environment jsdom
 */
import { IconFilter } from '@tabler/icons-react';
import { renderHook } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeQuery } from '~/test-helpers/fake-query';

import { useDisplayedRows } from './use-displayed-rows';

type Row = { id: string };
type Props = {
	query: ReturnType<typeof fakeQuery>;
	rows: Row[];
	picked: string[];
};

const OLD: Row[] = [{ id: 'z' }, { id: 'a' }];
const previous = fakeQuery({ data: OLD, isPlaceholderData: true });

const renderRows = () =>
	renderHook(
		({ query, rows, picked }: Props) =>
			useDisplayedRows<Row>(
				{
					rows,
					query,
					columns: [],
					locale: 'fr',
					filters: [
						{
							key: 'f',
							label: 'F',
							icon: IconFilter,
							choices: [],
							valueOf: (row) => row.id,
						},
					],
				},
				{
					tab: undefined,
					filtersValue: { f: picked },
					sorting: [],
					totals: (shown) => new Map([['id', `total ${shown.length}`]]),
				},
			),
		{
			initialProps: {
				query: fakeQuery({ data: OLD }),
				rows: OLD,
				picked: [],
			} as Props,
		},
	);

test.each([
	['failed', fakeQuery({ isError: true, error: new Error('x') })],
	['first', fakeQuery({ isPending: true })],
])(
	'a %s load without data does not replace the view last shown',
	(_label, query) => {
		const { result, rerender } = renderRows();

		rerender({ query, rows: [], picked: ['z'] });
		rerender({ query: previous, rows: OLD, picked: ['a'] });

		expect(result.current.displayed).toEqual(OLD);
		expect(result.current.totalCells.get('id')).toBe('total 2');
	},
);
