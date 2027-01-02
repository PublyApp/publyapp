import { ResponsiveMenu } from '@radandevist/radan-ui/responsive-menu';
import { IconDots } from '@tabler/icons-react';
import type { ComponentProps, ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';

/**
 * Trailing ⋯ row menu for data tables: a ghost trigger, a dropdown from `md`,
 * a bottom sheet on a phone. `ariaLabel` (« Actions for Ada ») names the
 * trigger and heads the sheet; `subtitle` is the grey line under it. Compose
 * `ResponsiveRowActions.Item` / `.Separator` inside `ResponsiveRowActions.Root`.
 *
 * It sits beside `DataTableRowActions` (`./row-actions`) while the other rows
 * move over, each with its tests; that old component is deleted at the end of
 * lot 2b.
 */
const RowActionsRoot = ({
	ariaLabel,
	children,
	testId,
	subtitle,
}: {
	ariaLabel: string;
	children: ReactNode;
	testId?: string;
	subtitle?: string;
}) => {
	const { t } = useTranslation('common');

	return (
		<ResponsiveMenu align="end">
			<ResponsiveMenu.Trigger
				render={
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={ariaLabel}
						data-testid={testId}
						className="publy-row-action-trigger text-muted-foreground"
					/>
				}
			>
				<IconDots className="size-4" />
			</ResponsiveMenu.Trigger>
			<ResponsiveMenu.Content
				title={ariaLabel}
				closeLabel={t('close')}
				className="md:w-52"
			>
				<ResponsiveMenu.Title />
				{subtitle ? (
					<ResponsiveMenu.Subtitle>{subtitle}</ResponsiveMenu.Subtitle>
				) : null}
				{children}
			</ResponsiveMenu.Content>
		</ResponsiveMenu>
	);
};

/** One entry: its icon, its label, and the grey reason when it is impossible (`disabled`). A right the user lacks is not rendered at all. */
const RowActionItem = ({
	icon: Icon,
	children,
	reason,
	...item
}: ComponentProps<typeof ResponsiveMenu.Item> & {
	icon?: ComponentType<{ 'aria-hidden'?: boolean }>;
	reason?: string;
}) => (
	<ResponsiveMenu.Item {...item}>
		{Icon ? (
			<ResponsiveMenu.Item.Icon>
				<Icon aria-hidden />
			</ResponsiveMenu.Item.Icon>
		) : null}
		<ResponsiveMenu.Item.Label>{children}</ResponsiveMenu.Item.Label>
		{reason ? (
			<ResponsiveMenu.Item.Description>
				{reason}
			</ResponsiveMenu.Item.Description>
		) : null}
	</ResponsiveMenu.Item>
);

/** `<ResponsiveRowActions.Root>` with `.Item` / `.Separator` inside (a plain object, so a static scan can resolve every tag). */
export const ResponsiveRowActions = {
	Root: RowActionsRoot,
	Item: RowActionItem,
	Separator: ResponsiveMenu.Separator,
};
