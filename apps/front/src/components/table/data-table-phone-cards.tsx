import type { ReactNode } from 'react';
import { CardFigures, ListCard, ListCards } from '~/components/list/list-card';
import { ListTopMark } from '~/components/list/list-top-mark';

import type { DataTablePhoneCard } from './data-table-phone-card';

/** The rows as cards. */
export const DataTablePhoneCards = <TData extends { id: string }>({
	testId,
	rows,
	card,
}: {
	testId: string;
	rows: readonly TData[];
	card: (row: TData) => DataTablePhoneCard;
}) => (
	<ListCards count={rows.length} empty={null} testId={`${testId}-phone-cards`}>
		{rows.map((row) => {
			const { title, sub, badges, figures, extra, open } = card(row);
			return (
				<ListCard
					key={row.id}
					onOpen={open?.onOpen}
					openLabel={open?.label ?? ''}
					badges={badges}
					title={title}
					sub={sub}
				>
					{figures ? <CardFigures figures={figures} /> : null}
					{extra}
				</ListCard>
			);
		})}
	</ListCards>
);

/** A new page of a table drawn as cards starts at the top of the list. */
export const DataTablePhoneTopMark = ({
	active,
	pageIndex,
	isPrevious,
}: {
	active: boolean;
	pageIndex: number;
	isPrevious: boolean;
}) =>
	active ? (
		<ListTopMark pageIndex={pageIndex} isPrevious={isPrevious} pullUp="-mt-3" />
	) : null;

/** The cards of a phone, else the table's own grid. */
export const DataTableCardsOrGrid = <TData extends { id: string }>({
	testId,
	rows,
	card,
	grid,
}: {
	testId: string;
	rows: readonly TData[];
	card: ((row: TData) => DataTablePhoneCard) | undefined;
	grid: ReactNode;
}) =>
	card ? <DataTablePhoneCards testId={testId} rows={rows} card={card} /> : grid;
