import { ResponsiveMenu } from '@radandevist/radan-ui/responsive-menu';
import {
	IconChevronDown,
	IconDownload,
	IconFileTypeCsv,
	IconJson,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { auditLogExportDownloadDescriptor } from '~/lib/audit-logs/audit-log-export-format';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	STAFF_AUDIT_LOG_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import {
	useExportStaffAuditLogsMutation,
	type StaffAuditLogExportFormat,
} from '~/lib/query/staff-audit-logs';
import { downloadFile, formatExportDateStamp } from '~/utils/download-file';

import { resolveSupportedLanguage } from '@org/shared-ts/lib/i18n/shared';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

const FORMATS: ReadonlyArray<{
	format: StaffAuditLogExportFormat;
	label: string;
	hintKey: string;
	icon: typeof IconFileTypeCsv;
}> = [
	{
		format: 'csv',
		label: 'CSV',
		hintKey: 'dashboard-export-csv-hint',
		icon: IconFileTypeCsv,
	},
	{
		format: 'json',
		label: 'JSON',
		hintKey: 'dashboard-export-json-hint',
		icon: IconJson,
	},
];

/** The download name, stamped with the day the export is requested. Built
 * outside the component: reading the clock is an event-time act, not a render
 * input. */
const buildExportFileName = (extension: string): string =>
	`audit-logs-${formatExportDateStamp(new Date())}.${extension}`;

/**
 * The reports' one « Exporter » button (§5.4): a single outline button opening
 * the standard dropdown (one group titled « Format d'export », one item per
 * format), then the audit-log export download and its toast; the button
 * shows its busy state while the download runs. The old native select + second button pair is gone.
 */
export const DashboardExportMenu = ({
	startDate,
	onAuthFailure,
}: {
	startDate: string;
	onAuthFailure: () => void;
}) => {
	const { t, i18n } = useTranslation(['common', 'staff-audit-logs']);
	const mayExport = useStaffRights().can(STAFF_AUDIT_LOG_PERMISSION.export);
	const exportMutation = useExportStaffAuditLogsMutation();
	const pending = exportMutation.isPending;

	const run = async (format: StaffAuditLogExportFormat) => {
		let data: ArrayBuffer | undefined;
		try {
			data = await exportMutation.mutateAsync({
				format,
				startDate,
				language: resolveSupportedLanguage(i18n.language),
			});
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onAuthFailure();
				return;
			}
			await displayLocalMutationFailure(error, t('common:export-failed'));
			return;
		}

		if (!data) {
			toastLocalMutationResult.error(t('common:export-failed'));
			return;
		}

		const descriptor = auditLogExportDownloadDescriptor(format);
		const fileName = buildExportFileName(descriptor.extension);
		try {
			downloadFile({
				data,
				fileName,
				mimeType: descriptor.mimeType,
			});
		} catch {
			toastLocalMutationResult.error(t('common:export-failed'));
			return;
		}

		toastLocalMutationResult.success(
			t('dashboard-export-complete', { file: fileName }),
		);
	};

	if (!mayExport) {
		return null;
	}

	return (
		<ResponsiveMenu align="end">
			<ResponsiveMenu.Trigger
				render={
					<Button
						variant="outline"
						className="h-11 md:h-10"
						loading={pending}
						data-testid="staff-dashboard-export-trigger"
					/>
				}
			>
				<IconDownload data-icon="inline-start" aria-hidden="true" />
				{t('dashboard-export')}
				<IconChevronDown
					data-icon="inline-end"
					aria-hidden="true"
					className="text-muted-foreground"
				/>
			</ResponsiveMenu.Trigger>
			<ResponsiveMenu.Content
				title={t('dashboard-export')}
				closeLabel={t('close')}
				className="min-w-48"
			>
				<ResponsiveMenu.Title />
				<ResponsiveMenu.Group>
					<ResponsiveMenu.Heading>
						{t('dashboard-export-format')}
					</ResponsiveMenu.Heading>
					{FORMATS.map((entry) => (
						<ResponsiveMenu.Item
							key={entry.format}
							data-testid={`staff-dashboard-export-${entry.format}`}
							onSelect={() => void run(entry.format)}
						>
							<ResponsiveMenu.Item.Icon>
								<entry.icon aria-hidden="true" />
							</ResponsiveMenu.Item.Icon>
							<ResponsiveMenu.Item.Label>
								{entry.label}
							</ResponsiveMenu.Item.Label>
							<ResponsiveMenu.Item.Meta>
								{t(entry.hintKey)}
							</ResponsiveMenu.Item.Meta>
						</ResponsiveMenu.Item>
					))}
				</ResponsiveMenu.Group>
			</ResponsiveMenu.Content>
		</ResponsiveMenu>
	);
};
