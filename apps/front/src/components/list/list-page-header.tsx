import {
	IconChevronDown,
	IconChevronUp,
	IconDownload,
} from '@tabler/icons-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import {
	PageActions,
	PageHeader,
	type PageAction,
} from '~/components/ui/product-page';

/** The unknown-total convention (§4.1 item 11): « — », never a page sum. */
const DASH = '—';

type ListPageHeaderProps = {
	title: string;
	inset?: { description?: string };
	/** The whole-collection count, or `null` when it is not fully known. */
	count: number | null;
	onExport?: () => void;
	/** The rows on screen are the previous ones: exporting them would answer the
	 * wrong question. The control stays reachable and says why it waits. */
	isExportWaiting?: boolean;
	/** The established test id of the page's export control (the audit log's
	 * export drawer spec opens it by id). */
	exportTestId?: string;
	/** The primary action as data: rendered as the desktop button and as a
	 * mobile speed-dial action. */
	newAction?: PageAction;
	cards?: ReactNode;
	statsOpen: boolean;
	onToggleStats: () => void;
};

/** Kept focusable while it waits, so its reason can be read and the focus is
 * not lost when a page change starts from the keyboard. */
const ExportButton = ({
	onExport,
	waitReason,
	testId,
}: {
	onExport: () => void;
	waitReason?: string;
	testId?: string;
}) => {
	const { t } = useTranslation('common');
	const reasonId = useId();
	return (
		<>
			<Button
				variant="outline"
				aria-label={t('list-export')}
				aria-describedby={waitReason ? reasonId : undefined}
				disabled={waitReason !== undefined}
				focusableWhenDisabled
				onClick={onExport}
				data-testid={testId}
				className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 max-md:hidden"
			>
				<IconDownload data-icon="inline-start" />
				{t('list-export')}
			</Button>
			{waitReason ? (
				<span id={reasonId} hidden>
					{waitReason}
				</span>
			) : null}
		</>
	);
};

/** The list page's title row: the page header or, inside a detail tab, the
 * inset heading with its count pill. Split out of `ListPage` so the component
 * stays under the `react-doctor/no-giant-component` size bound. */
export const ListPageHeader = ({
	title,
	inset,
	count,
	onExport,
	isExportWaiting = false,
	exportTestId,
	newAction,
	cards,
	statsOpen,
	onToggleStats,
}: ListPageHeaderProps) => {
	const { t } = useTranslation('common');
	const exportWaitReason = isExportWaiting ? t('list-export-wait') : undefined;
	const statsToggle = cards ? (
		<Button
			variant="ghost"
			size="icon"
			aria-expanded={statsOpen}
			aria-label={statsOpen ? t('list-stats-collapse') : t('list-stats-expand')}
			onClick={onToggleStats}
		>
			{statsOpen ? (
				<IconChevronUp aria-hidden="true" />
			) : (
				<IconChevronDown aria-hidden="true" />
			)}
		</Button>
	) : undefined;

	if (inset) {
		return (
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-1">
					<h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
						{title}
						<span className="flex h-5 items-center rounded-[var(--publy-radius-chip)] bg-secondary px-2 text-xs font-medium text-secondary-foreground tabular-nums">
							{count ?? DASH}
						</span>
					</h2>
					{inset.description ? (
						<p className="text-sm text-muted-foreground">{inset.description}</p>
					) : null}
				</div>
				{newAction ? (
					<PageActions action={newAction} speedDialLabel={t('actions')} />
				) : null}
			</div>
		);
	}

	return (
		<PageHeader
			title={title}
			actions={
				onExport ? (
					<ExportButton
						onExport={onExport}
						waitReason={exportWaitReason}
						testId={exportTestId}
					/>
				) : null
			}
			action={newAction}
			trailingActions={statsToggle}
			speedDialActions={
				onExport
					? [
							{
								id: 'export',
								label: t('list-export'),
								icon: IconDownload,
								onSelect: onExport,
								disabledReason: exportWaitReason,
							},
						]
					: undefined
			}
			speedDialLabel={t('actions')}
		/>
	);
};
