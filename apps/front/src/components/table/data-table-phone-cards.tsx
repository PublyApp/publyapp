import { Checkbox } from '@radandevist/radan-ui/checkbox';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CardFigures, ListCard, ListCards } from '~/components/list/list-card';
import { ListTopMark } from '~/components/list/list-top-mark';

import type { DataTablePhoneCard } from './data-table-phone-card';
import type { UseRowSelectionResult } from './use-row-selection';

/** The row's selection box on its card: the box is 16 px, the tap area 44. */
const CardSelectBox = ({
	checked,
	name,
	onToggle,
}: {
	checked: boolean;
	name: string;
	onToggle: () => void;
}) => {
	const { t } = useTranslation('common');
	return (
		<Checkbox
			checked={checked}
			onCheckedChange={onToggle}
			aria-label={t('select-row-named', { name })}
			className="relative after:absolute after:-inset-3.5 after:content-['']"
		/>
	);
};

/** Flips one row, keeping the other selected rows that are on the page. */
const toggleRow = <TData extends { id: string }>(
	selection: UseRowSelectionResult,
	rows: readonly TData[],
	id: string,
) => {
	const next = new Set<string>();
	for (const row of rows) {
		if (Boolean(selection.rowSelection[row.id]) !== (row.id === id)) {
			next.add(row.id);
		}
	}
	selection.onSelectionChange(next);
};

/** The rows as cards. */
export const DataTablePhoneCards = <TData extends { id: string }>({
	testId,
	rows,
	card,
	selection,
	getRowLabel,
}: {
	testId: string;
	rows: readonly TData[];
	card: (row: TData) => DataTablePhoneCard;
	selection?: UseRowSelectionResult;
	/** Names the row for its selection box; defaults to the id. */
	getRowLabel?: (row: TData) => string;
}) => (
	<ListCards count={rows.length} empty={null} testId={`${testId}-phone-cards`}>
		{rows.map((row) => {
			const { title, sub, badges, figures, extra, open, actions, current } =
				card(row);
			const checked = Boolean(selection?.rowSelection[row.id]);
			return (
				<ListCard
					key={row.id}
					onOpen={open?.onOpen}
					openLabel={open?.label ?? ''}
					badges={badges}
					actions={actions}
					selected={checked}
					current={current}
					lead={
						selection ? (
							<CardSelectBox
								checked={checked}
								name={getRowLabel ? getRowLabel(row) : row.id}
								onToggle={() => toggleRow(selection, rows, row.id)}
							/>
						) : undefined
					}
					title={title}
					sub={sub}
				>
					{figures ? <CardFigures figures={figures} /> : null}
					{extra ? (
						<div className="[overflow-wrap:anywhere]">{extra}</div>
					) : null}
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
	selection,
	getRowLabel,
	grid,
}: {
	testId: string;
	rows: readonly TData[];
	card: ((row: TData) => DataTablePhoneCard) | undefined;
	selection?: UseRowSelectionResult;
	getRowLabel: (row: TData) => string;
	grid: ReactNode;
}) =>
	card ? (
		<DataTablePhoneCards
			testId={testId}
			rows={rows}
			card={card}
			selection={selection}
			getRowLabel={getRowLabel}
		/>
	) : (
		grid
	);
