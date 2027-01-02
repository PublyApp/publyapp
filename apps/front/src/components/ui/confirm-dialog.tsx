import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import {
	IconAlertTriangle,
	IconInfoCircle,
	type TablerIcon,
} from '@tabler/icons-react';
import { createElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { useStickyTone } from '~/components/ui/confirm-tone';

/**
 * Centered modals are reserved for confirmation dialogs (validated mock-up,
 * #2881): icon tile on top, 440px, radius 16, no close cross, no footer rule,
 * outline cancel + solid confirm. Every other overlay must use the
 * right-side Drawer.
 */
export type ConfirmDialogProps = {
	isOpen: boolean;
	title: string;
	description: string;
	confirmLabel: string;
	cancelLabel?: string;
	isPending?: boolean;
	isConfirmDisabled?: boolean;
	tone?: 'danger' | 'primary';
	/** Replaces the tone's default icon (e.g. a more specific glyph). */
	icon?: TablerIcon;
	/** Extra confirmation content (user inset card, type-to-confirm field). */
	children?: ReactNode;
	/** The element focused once the window closes (the row's menu button, which
	 * the menu that opened this window has already taken out of the page). */
	finalFocus?: () => HTMLElement | null;
	onConfirm: () => void;
	onOpenChange: (isOpen: boolean) => void;
};

// A long label (a handle in a reconnect prompt) wraps inside the button instead of pushing
// it out of the dialog: the footer wraps, and each button never exceeds the footer.
export const footerButtonClass =
	'h-auto min-h-9 max-w-full py-1.5 text-center whitespace-normal';

const toneStyle = {
	danger: {
		Icon: IconAlertTriangle,
		tile: 'bg-(--publy-danger-tile-bg) text-(--publy-danger-tile-fg)',
		confirmVariant: 'destructive',
		confirmClass:
			'bg-(--publy-destructive-solid) text-(color:--publy-destructive-solid-foreground) hover:bg-(--publy-destructive-solid) hover:opacity-90',
	},
	primary: {
		Icon: IconInfoCircle,
		tile: 'bg-muted text-foreground shadow-[inset_0_0_0_1px_var(--border)]',
		confirmVariant: 'default',
		confirmClass: '',
	},
} as const;

// createElement, not a JSX tag bound to the parameter: the drawer-description
// guard refuses parameter-bound tags (a caller could pass a description part).
const ToneIcon = ({ icon, tile }: { icon: TablerIcon; tile: string }) => (
	<span
		aria-hidden="true"
		data-slot="confirm-dialog-icon"
		className={`mb-3 flex size-9 shrink-0 items-center justify-center rounded-[var(--publy-radius-small-control)] ${tile}`}
	>
		{createElement(icon, { className: 'size-[18px]', 'aria-hidden': true })}
	</span>
);

/** The window every confirmation and notice shares: icon tile, title, optional
 * description and content, and a footer the caller fills with its buttons. */
export const DialogShell = ({
	isOpen,
	tone,
	icon,
	title,
	description,
	children,
	footer,
	isPending = false,
	finalFocus,
	onOpenChange,
}: {
	isOpen: boolean;
	tone: 'danger' | 'primary';
	icon?: TablerIcon;
	title: string;
	description?: string;
	children?: ReactNode;
	footer: ReactNode;
	isPending?: boolean;
	finalFocus?: () => HTMLElement | null;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const effectiveTone = useStickyTone(isOpen, tone);
	const style = toneStyle[effectiveTone];

	return (
		<DialogPrimitive.Root
			open={isOpen}
			disablePointerDismissal={isPending}
			onOpenChange={(next) => {
				if (isPending && !next) {
					return;
				}
				onOpenChange(next);
			}}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop className="publy-overlay-backdrop z-(--publy-z-overlay) transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none supports-backdrop-filter:backdrop-blur-sm" />
				<DialogPrimitive.Popup
					role="alertdialog"
					data-slot="confirm-dialog"
					data-tone={effectiveTone}
					finalFocus={finalFocus}
					className="fixed top-1/2 left-1/2 z-(--publy-z-drawer-surface) flex max-h-[calc(100dvh-2rem)] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-[var(--publy-modal-radius)] border border-border/70 bg-(--publy-overlay-surface) p-5 text-popover-foreground shadow-[var(--publy-shadow-modal)] outline-none transition duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] data-ending-style:translate-y-[calc(-50%+1rem)] data-ending-style:opacity-0 data-starting-style:translate-y-[calc(-50%+1rem)] data-starting-style:opacity-0 motion-reduce:transition-none"
				>
					<ToneIcon icon={icon ?? style.Icon} tile={style.tile} />
					<DialogPrimitive.Title
						data-slot="confirm-dialog-title"
						className="text-base font-semibold tracking-[-0.01em] text-foreground [overflow-wrap:anywhere]"
					>
						{title}
					</DialogPrimitive.Title>
					{description === undefined ? null : (
						<DialogPrimitive.Description className="mt-2 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">
							{description}
						</DialogPrimitive.Description>
					)}
					{children ? (
						<div className="mt-4 flex flex-col gap-3.5">{children}</div>
					) : null}
					<div
						data-slot="confirm-dialog-footer"
						className="mt-5 flex flex-wrap items-center justify-end gap-2"
					>
						{footer}
					</div>
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
};

export const ConfirmDialog = ({
	isOpen,
	title,
	description,
	confirmLabel,
	cancelLabel,
	isPending = false,
	isConfirmDisabled = false,
	tone = 'danger',
	icon,
	children,
	finalFocus,
	onConfirm,
	onOpenChange,
}: ConfirmDialogProps) => {
	const { t } = useTranslation('common');
	const resolvedCancelLabel = cancelLabel ?? t('cancel');
	const effectiveTone = useStickyTone(isOpen, tone);
	const style = toneStyle[effectiveTone];

	return (
		<DialogShell
			isOpen={isOpen}
			tone={tone}
			icon={icon}
			title={title}
			description={description}
			isPending={isPending}
			finalFocus={finalFocus}
			onOpenChange={onOpenChange}
			footer={
				<>
					<Button
						type="button"
						variant="outline"
						className={footerButtonClass}
						onClick={() => onOpenChange(false)}
						disabled={isPending}
					>
						{resolvedCancelLabel}
					</Button>
					<Button
						type="button"
						variant={style.confirmVariant}
						className={`${footerButtonClass} ${style.confirmClass}`}
						// The popup stays clickable during its exit animation: a late
						// second click must not confirm again.
						onClick={() => {
							if (isOpen) {
								onConfirm();
							}
						}}
						loading={isPending}
						disabled={isConfirmDisabled}
					>
						{confirmLabel}
					</Button>
				</>
			}
		>
			{children}
		</DialogShell>
	);
};
