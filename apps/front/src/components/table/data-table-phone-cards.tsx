import {
	CardFigures,
	CardFoot,
	ListCard,
	ListCards,
} from '~/components/list/list-card';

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
			const { title, sub, badges, figures, extra, foot, open } = card(row);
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
					{foot ? <CardFoot label={foot.label} value={foot.value} /> : null}
				</ListCard>
			);
		})}
	</ListCards>
);
