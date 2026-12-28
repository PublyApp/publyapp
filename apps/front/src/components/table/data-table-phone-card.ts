import type { ReactNode } from 'react';
import { useMediaQuery } from '~/lib/hooks/use-media-query';

/** One row of a read-only table as a card below `md`: every column's value is
 * on it, under the title that names the row. */
export type DataTablePhoneCard = {
	title: ReactNode;
	sub?: ReactNode;
	badges?: ReactNode;
	/** Labelled values, two to a line. */
	figures?: readonly { label: string; value: ReactNode }[];
	/** A block under the figures, as wide as the card. */
	extra?: ReactNode;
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
