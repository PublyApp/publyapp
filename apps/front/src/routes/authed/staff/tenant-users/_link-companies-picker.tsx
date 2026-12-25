import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import {
	toTenantPickerOptions,
	useGlobalTenantUsersPickerQuery,
} from '~/lib/query/staff-global-tenant-users';
import { trimSearchText } from '~/lib/url-state/table-search-params';

import {
	CompaniesPickerError,
	CompanyOptionsBody,
	EmptyCompanies,
} from './_link-companies-parts';

const PICKER_PAGE_SIZE = 20;

/**
 * Searchable, selectable list of organizations. Owns the picker query so the
 * drawer host only keeps the selection state (single responsibility).
 */
export const LinkCompaniesPicker = ({
	userId,
	isOpen,
	search,
	selectedIds,
	onToggle,
}: {
	userId: string;
	isOpen: boolean;
	search: string;
	selectedIds: ReadonlySet<string>;
	onToggle: (id: string, checked: boolean) => void;
}) => {
	const { t } = useTranslation('common');
	const hasSearch = Boolean(search);

	// preload-exempt: search-as-you-type picker inside a click-opened drawer
	// The picker only fetches while open — an idle drawer never hits /staff/tenants.
	const pickerQuery = useGlobalTenantUsersPickerQuery(
		{ q: trimSearchText(search), size: PICKER_PAGE_SIZE, linkedUserId: userId },
		{ enabled: isOpen },
	);

	// F-M1 (#2341): ErrorSlot must be an ELEMENT with a stable type, not an
	// inline arrow. QueryDisplay mounts a function slot as a component, so an
	// arrow would remount the held-data list on every render.
	const errorContent = (
		<CompaniesPickerError
			error={pickerQuery.error}
			onRetry={() => void pickerQuery.refetch()}
		/>
	);
	// A failed refetch (TanStack v5 flips `status: 'error'` without clearing
	// `data`) still shows the loaded rows; a first-load failure shows the error alone.
	const errorSlot =
		pickerQuery.data === undefined ? (
			errorContent
		) : (
			<CompanyOptionsBody
				lead={errorContent}
				options={toTenantPickerOptions(pickerQuery.data)}
				hasSearch={hasSearch}
				selectedIds={selectedIds}
				onToggle={onToggle}
			/>
		);

	return (
		<QueryDisplay
			query={pickerQuery}
			LoadingSlot={
				<p
					className="py-6 text-center text-sm text-muted-foreground"
					data-testid="link-companies-loading"
				>
					{t('loading')}
				</p>
			}
			ErrorSlot={errorSlot}
			EmptySlot={<EmptyCompanies hasSearch={hasSearch} />}
		>
			{({ data }) => (
				<CompanyOptionsBody
					lead={null}
					options={toTenantPickerOptions(data)}
					hasSearch={hasSearch}
					selectedIds={selectedIds}
					onToggle={onToggle}
				/>
			)}
		</QueryDisplay>
	);
};
