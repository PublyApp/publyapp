import { Select as SelectPrimitive } from '@base-ui/react/select';
import { IconSelector, IconCheck } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FIELD_SURFACE } from '~/components/ui/field-surface';
import { ScrollArea } from '~/components/ui/scroll-area';
import { cn } from '~/lib/utils';

const Select = SelectPrimitive.Root;

const SelectValue = ({ className, ...props }: SelectPrimitive.Value.Props) => {
	return (
		<SelectPrimitive.Value
			data-slot="select-value"
			className={cn('flex flex-1 text-left', className)}
			{...props}
		/>
	);
};

const SelectTrigger = ({
	className,
	size = 'default',
	children,
	...props
}: SelectPrimitive.Trigger.Props & {
	size?: 'sm' | 'default';
}) => {
	return (
		<SelectPrimitive.Trigger
			data-slot="select-trigger"
			data-size={size}
			className={cn(
				FIELD_SURFACE,
				"flex w-fit items-center justify-between gap-1.5 px-3 py-2 text-[13px] whitespace-nowrap data-[size=default]:text-base md:data-[size=default]:text-sm hover:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_5%)] data-[popup-open]:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_5%)] data-placeholder:text-muted-foreground data-[size=default]:h-11 md:data-[size=default]:h-10 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon
				render={
					<IconSelector className="pointer-events-none size-4 text-muted-foreground" />
				}
			/>
		</SelectPrimitive.Trigger>
	);
};

const SelectContent = ({
	className,
	children,
	side = 'bottom',
	sideOffset = 4,
	// r3 F13: matches DropdownMenuContent's own default — a popup wider than
	// its trigger (e.g. the page-size select's 28px trigger) hangs from one
	// edge instead of overhanging symmetrically on both sides.
	align = 'start',
	alignOffset = 0,
	alignItemWithTrigger = false,
	...props
}: SelectPrimitive.Popup.Props &
	Pick<
		SelectPrimitive.Positioner.Props,
		'align' | 'alignOffset' | 'side' | 'sideOffset' | 'alignItemWithTrigger'
	>) => {
	const { t } = useTranslation(['common']);

	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Positioner
				side={side}
				sideOffset={sideOffset}
				align={align}
				alignOffset={alignOffset}
				alignItemWithTrigger={alignItemWithTrigger}
				className="isolate z-(--publy-z-select)"
			>
				<SelectPrimitive.Popup
					data-slot="select-content"
					data-align-trigger={alignItemWithTrigger}
					className={cn(
						'relative isolate z-(--publy-z-select) max-h-(--available-height) min-w-(--anchor-width) origin-(--transform-origin) rounded-[10px] bg-popover-surface text-popover-foreground shadow-[var(--effect-popover)] duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
						className,
					)}
					{...props}
				>
					{/* #840: SimpleBar owns popup scrolling. Base UI's ScrollArrows
					   write scrollTop to the list element, which no longer scrolls
					   (SimpleBar's content wrapper does), so they are removed;
					   arrow-key navigation still scrolls via scrollIntoView. */}
					<ScrollArea
						scrollAreaLabel={t('scroll-area-label')}
						className="max-h-(--available-height)"
					>
						<SelectPrimitive.List>{children}</SelectPrimitive.List>
					</ScrollArea>
				</SelectPrimitive.Popup>
			</SelectPrimitive.Positioner>
		</SelectPrimitive.Portal>
	);
};

const SelectItem = ({
	className,
	children,
	...props
}: SelectPrimitive.Item.Props) => {
	return (
		<SelectPrimitive.Item
			data-slot="select-item"
			className={cn(
				"relative flex h-8 w-full cursor-default items-center gap-2 rounded-[var(--publy-radius-menu-item)] py-0 pr-8 pl-2.5 text-[13px] text-foreground outline-hidden select-none focus:bg-[color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)] data-highlighted:bg-[color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)] data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
				className,
			)}
			{...props}
		>
			<SelectPrimitive.ItemText className="flex flex-1 shrink-0 gap-2 whitespace-nowrap">
				{children}
			</SelectPrimitive.ItemText>
			<SelectPrimitive.ItemIndicator
				render={
					<span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center" />
				}
			>
				<IconCheck className="pointer-events-none" />
			</SelectPrimitive.ItemIndicator>
		</SelectPrimitive.Item>
	);
};

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
