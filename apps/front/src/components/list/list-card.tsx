import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PreviousRowsRegion } from '~/components/table/previous-rows';
import { cn } from '~/lib/utils';

/** One labelled figure of a card. */
const Figure = ({
	label,
	strong,
	children,
}: {
	label: string;
	strong?: boolean;
	children: ReactNode;
}) => (
	<div className="min-w-0">
		<dt className="text-xs text-muted-foreground">{label}</dt>
		<dd
			className={cn(
				'flex flex-wrap items-center gap-1 tabular-nums [overflow-wrap:anywhere]',
				strong && 'font-semibold',
			)}
		>
			{children}
		</dd>
	</div>
);

/** The labelled figures of a card, two to a line. */
export const CardFigures = ({
	figures,
}: {
	figures: readonly { label: string; value: ReactNode }[];
}) => (
	<dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
		{figures.map(({ label, value }) => (
			<Figure key={label} label={label}>
				{value}
			</Figure>
		))}
	</dl>
);

/** A card's bottom line: what `children` say, then `label` and its `value`. */
export const CardFoot = ({
	children,
	label,
	value,
}: {
	children?: ReactNode;
	label: string;
	value: ReactNode;
}) => (
	<div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs text-muted-foreground">
		{children}
		<span className="ml-auto">
			{label} <span className="font-medium text-foreground">{value}</span>
		</span>
	</div>
);

/** A 44 px place for a control; a tap in it, or in a menu or window it opens, never opens the card. */
const CardControl = ({ children }: { children: ReactNode }) => (
	<div
		className="flex min-h-11 min-w-11 items-center justify-center first:-ml-1 last:-mr-1"
		data-card-control=""
	>
		{children}
	</div>
);

/** The link behaviour of a card that opens its row, else nothing. */
const openerProps = (onOpen: (() => void) | undefined, openLabel: string) =>
	onOpen === undefined
		? undefined
		: {
				role: 'link',
				tabIndex: 0,
				'aria-label': openLabel,
				onClick: (event: MouseEvent<HTMLDivElement>) => {
					// Not a tap on a control of the card, nor in a menu or window
					// it opened (React lets those bubble up from their portal).
					const { target, currentTarget } = event;
					if (
						target instanceof Element &&
						currentTarget.contains(target) &&
						!target.closest('[data-card-control]')
					) {
						onOpen();
					}
				},
				onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
					if (event.key === 'Enter' && event.target === event.currentTarget) {
						onOpen();
					}
				},
			};

/** The card's top line: selection box, code, badges, end text, row menu. */
const CardHeader = ({
	code,
	badges,
	end,
	lead,
	actions,
}: {
	code?: string;
	badges?: ReactNode;
	end?: ReactNode;
	lead?: ReactNode;
	actions?: ReactNode;
}) =>
	code || badges || end || lead || actions ? (
		<div className="flex min-h-11 items-center gap-2 px-2 py-1.5">
			{lead ? <CardControl>{lead}</CardControl> : null}
			{code ? (
				<span className="text-sm font-medium whitespace-nowrap text-muted-foreground">
					{code}
				</span>
			) : null}
			{badges}
			<span className="ml-auto text-xs whitespace-nowrap text-muted-foreground">
				{end}
			</span>
			{actions ? <CardControl>{actions}</CardControl> : null}
		</div>
	) : null;

/**
 * One row of a list as a card below `md` (Shopkart OS `list-card.tsx`): a
 * header (code, badges, end), then the title, its sub line and the figures.
 * The whole card opens the row; without `onOpen` it is a plain card (no link
 * role, focus stop or pointer cursor).
 */
export const ListCard = ({
	onOpen,
	openLabel,
	code,
	badges,
	end,
	lead,
	actions,
	selected,
	title,
	sub,
	children,
}: {
	/** Absent for a row that cannot be opened. */
	onOpen?: () => void;
	openLabel: string;
	/** The header's small code; omit it when the card has none (a person's
	 * name is the title, not a code) so nothing is shown twice. */
	code?: string;
	badges?: ReactNode;
	end?: ReactNode;
	/** A control before the code (a selection box). */
	lead?: ReactNode;
	/** Controls at the end of the header (a row menu): a tap on them never opens the row. */
	actions?: ReactNode;
	selected?: boolean;
	title: ReactNode;
	sub?: ReactNode;
	children?: ReactNode;
}) => {
	const opener = openerProps(onOpen, openLabel);
	return (
		<div
			{...opener}
			className={cn(
				'rounded-[var(--publy-radius-control)] bg-card p-1 shadow-[var(--effect-raised-control)] outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
				opener && 'cursor-pointer',
				selected && 'ring-2 ring-primary/40',
			)}
			data-state={selected ? 'selected' : undefined}
		>
			<CardHeader
				code={code && code !== title && code !== sub ? code : undefined}
				badges={badges}
				end={end}
				lead={lead}
				actions={actions}
			/>
			<div className="flex flex-col gap-3 rounded-[var(--publy-radius-medium-control)] border bg-background p-3">
				<div>
					<p className="text-[15px] font-medium">{title}</p>
					{sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
				</div>
				{children}
			</div>
		</div>
	);
};

/** The table footer as a card (the recap): one figure per total. */
const SummaryCard = ({
	figures,
}: {
	figures: { label: string; value: string }[];
}) => {
	const { t } = useTranslation('common');
	return (
		<div className="rounded-[var(--publy-radius-control)] bg-card p-1 shadow-[var(--effect-raised-control)]">
			<div className="px-3 pt-1 pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
				{t('list-summary')}
			</div>
			<dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-[var(--publy-radius-medium-control)] border bg-background p-3 text-sm">
				{figures.map((figure) => (
					<Figure key={figure.label} label={figure.label}>
						{figure.value}
					</Figure>
				))}
			</dl>
		</div>
	);
};

/** Below `md`: `empty` without rows, one card per row, then the recap. */
export const ListCards = ({
	count,
	empty,
	summary,
	testId,
	children,
}: {
	count: number;
	empty: ReactNode;
	summary?: { label: string; value: string }[];
	testId?: string;
	children: ReactNode;
}) => (
	<PreviousRowsRegion
		className="md:hidden"
		rowsClassName="flex flex-col gap-3"
		testId={testId}
	>
		{count === 0 ? empty : null}
		{children}
		{count > 0 && summary ? <SummaryCard figures={summary} /> : null}
	</PreviousRowsRegion>
);
