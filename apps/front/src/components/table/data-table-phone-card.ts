import type { ReactNode } from 'react';
import { useMediaQuery } from '~/lib/hooks/use-media-query';

import type { TanStackTable } from './column-type';

/** One row of a table as a card below `md`: every column's value is
 * on it, under the title that names the row. */
export type DataTablePhoneCard = {
	title: ReactNode;
	sub?: ReactNode;
	badges?: ReactNode;
	/** Labelled values, two to a line. */
	figures?: readonly { label: string; value: ReactNode }[];
	/** A block under the figures, as wide as the card. */
	extra?: ReactNode;
	/** The row's menu or buttons, at the end of the card's top line. */
	actions?: ReactNode;
	/** What the row opens: the whole card is then one link. */
	open?: { label: string; onOpen: () => void };
};

/** The card builder while the window is below `md`, else nothing: the table
 * and the cards are never both in the page. Desktop first on the server. */
export const usePhoneCard = <TData>(
	card: ((row: TData) => DataTablePhoneCard) | undefined,
) => (useMediaQuery('(min-width: 48rem)') ? undefined : card);

/** `data-phone-cards` is what the stylesheet reads to let the card frame step aside. */
export const phoneCardsMarker = (card: unknown): { 'data-phone-cards'?: '' } =>
	card ? { 'data-phone-cards': '' } : {};

/** The pager under the cards is the flat one the list pages use. */
export const phoneFooterVariant = (card: unknown): 'card' | 'flat' =>
	card ? 'flat' : 'card';

/** The Sort button shows only for a card table with a column to sort by. */
export const hasPhoneSort = <TData extends { id: string }>(
	card: unknown,
	table: TanStackTable<TData>,
): boolean =>
	card !== undefined &&
	table.getAllLeafColumns().some((column) => column.getCanSort());

/** Room under the cards while rows are ticked, so the floating bar hides neither the last card nor the pager. */
export const phoneSelectionRoom = (
	card: unknown,
	isSelectionMode: boolean,
): string | undefined =>
	card && isSelectionMode
		? 'pb-[calc(7rem+env(safe-area-inset-bottom,0px))]'
		: undefined;
