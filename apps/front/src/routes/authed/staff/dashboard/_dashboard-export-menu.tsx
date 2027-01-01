import {
	IconChevronDown,
	IconDownload,
	IconFileTypeCsv,
	IconJson,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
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
		<DropdownMenu>
			<DropdownMenuTrigger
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
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="min-w-48">
				<DropdownMenuGroup>
					<DropdownMenuLabel>{t('dashboard-export-format')}</DropdownMenuLabel>
					{FORMATS.map((entry) => (
						<DropdownMenuItem
							key={entry.format}
							data-testid={`staff-dashboard-export-${entry.format}`}
							onClick={() => void run(entry.format)}
						>
							<entry.icon aria-hidden="true" />
							{entry.label}
							<span className="ml-auto text-xs text-muted-foreground">
								{t(entry.hintKey)}
							</span>
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
};
