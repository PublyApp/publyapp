import type { ReactNode } from 'react';
import {
	CardFigures,
	CardFoot,
	ListCard,
	ListCards,
} from '~/components/list/list-card';
import { useMediaQuery } from '~/lib/hooks/use-media-query';

/** One row of a read-only table as a card below `md`: every column's value is
 * on it, under the title that names the row. */
export type DataTablePhoneCard = {
	title: ReactNode;
	sub?: ReactNode;
	badges?: ReactNode;
	/** Labelled values, two to a line. */
	figures?: readonly (readonly [label: string, value: ReactNode])[];
	/** A block under the figures, as wide as the card. */
	extra?: ReactNode;
	foot?: readonly [label: string, value: ReactNode];
	/** What the row opens: the whole card is then one link. */
	open?: { label: string; onOpen: () => void };
};

/** The card builder while the window is below `md`, else nothing: the table
 * and the cards are never both in the page. Desktop first on the server. */
export const usePhoneCard = <TData,>(
	card: ((row: TData) => DataTablePhoneCard) | undefined,
) => (useMediaQuery('(min-width: 768px)') ? undefined : card);

/** `data-phone-cards` is what the stylesheet reads to swap the table for the cards. */
export const phoneCardsMarker = (card: unknown): { 'data-phone-cards'?: '' } =>
	card ? { 'data-phone-cards': '' } : {};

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
					{foot ? <CardFoot label={foot[0]} value={foot[1]} /> : null}
				</ListCard>
			);
		})}
	</ListCards>
);
