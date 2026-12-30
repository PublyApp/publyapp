import { IconUserMinus } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { searchNarrowing } from '~/components/list/list-narrowing';
import QueryDisplay from '~/components/query-display';
import { DataTable } from '~/components/table/data-table';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	useFreezeSearchOnSelection,
	useTableController,
} from '~/components/table/use-table-controller';
import {
	BulkActionsMenu,
	BulkActionsTrigger,
} from '~/components/ui/bulk-actions-trigger';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { DropdownMenu } from '~/components/ui/dropdown-menu';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffGlobalTenantUsersApi,
	toGlobalTenantUserCompanyRows,
	toGlobalTenantUserDetails,
	useGlobalTenantUserCompaniesQuery,
	useGlobalTenantUserDetailsQuery,
} from '~/lib/query/staff-global-tenant-users';
import {
	parseTableSearchParams,
	serializeTableSearchParams,
	validateTableSearchParams,
} from '~/lib/url-state/table-search-params';
import type {
	TableSearchParamInput,
	TableSearchParams,
} from '~/lib/url-state/table-search-params';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { BULK_ACTION_MAX_COUNT } from '@org/shared-ts/lib/constants';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { tenantUserDetailsCrumbs } from './_crumbs';
import { TenantUserDetailsShell } from './_details-shell';
import {
	LinkOrganizationsCta,
	LinkOrganizationsDrawer,
} from './_link-organizations-drawer';
import {
	buildOrganizationColumns,
	makeOrganizationCard,
} from './_organizations-columns';
import { globalTenantUserQueries } from './_preload-spec';
import { useUnlinkTenantUserCompanies } from './_use-unlink-companies';

// react-doctor-disable-next-line react-doctor/no-multi-component-file -- pre-existing develop multi-component route file; surfaced by the #1554 merge only because it mechanically updated this file's imports. Not introduced by this lane. Follow-up: split into single-component route files.
const TenantUserOrganizationsTabPage = () => {
	const { userId } = Route.useParams();

	return (
		<TenantUserDetailsShell userId={userId} activeTab="organizations">
			<OrganizationsTabContent userId={userId} />
		</TenantUserDetailsShell>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenant-users/details/$userId/organizations',
)({
	staticData: {
		i18nNamespaces: ['common'],
		crumbs: tenantUserDetailsCrumbs,
	},
	validateSearch: (search) =>
		validateTableSearchParams(search as TableSearchParamInput),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps, params }) => {
		preloadRouteQueries(
			context.queryClient,
			globalTenantUserOrganizationsQueries({
				userId: params.userId,
				search: parseTableSearchParams(deps as TableSearchParamInput),
			}),
		);
	},
	component: TenantUserOrganizationsTabPage,
});

const DEFAULT_SORT = { id: 'tenant_name', order: 'asc' as const };
// Locked parity default (docs/records/2026-07-29-spec-front-parity-contract.md).
const DEFAULT_SIZE = 100;

/** The tab's queries, declared once: the loader warms them and the page reads
 * the same variables. The shell's details (also the header's company count:
 * the API's live-membership total, not a page length) and the table's first page (the cursor lives in React state,
 * decision 4). The drawer's tenant picker is not here: it is a search-as-you-type
 * query inside a click-opened drawer. */
const globalTenantUserOrganizationsQueries = ({
	userId,
	search,
}: {
	userId: string;
	search: TableSearchParams;
}) => {
	const { q, sortId, sortOrder, size } = buildTableApiVariables(
		search,
		DEFAULT_SORT,
		DEFAULT_SIZE,
	);

	return {
		...globalTenantUserQueries({ userId }),
		companies: {
			options: staffGlobalTenantUsersApi.companies,
			variables: { userId, q, sortId, sortOrder, size },
		},
	};
};

type OrganizationRow = ReturnType<typeof toGlobalTenantUserCompanyRows>[number];

// react-doctor-disable-next-line react-doctor/no-multi-component-file -- pre-existing develop multi-component route file; surfaced by the #1554 merge only because it mechanically updated this file's imports. Not introduced by this lane. Follow-up: split into single-component route files.
const OrganizationsTabContent = ({ userId }: { userId: string }) => {
	const [isLinkOpen, setLinkOpen] = useState(false);
	const [isSessionExpired, setSessionExpired] = useState(false);
	const link = useAddPeopleFlow({
		canAssign: true,
		isFlagOn: isLinkOpen,
		onOpenChange: setLinkOpen,
	});

	if (isSessionExpired) {
		return <LogoutRedirect />;
	}

	return (
		<div className="space-y-4">
			<div className="flex items-center justify-between gap-3">
				<CompanyCountLabel userId={userId} />
				<LinkOrganizationsCta flow={link} />
			</div>
			<OrganizationsTable userId={userId} />
			<LinkOrganizationsDrawer
				userId={userId}
				flow={link}
				onSessionExpired={() => setSessionExpired(true)}
			/>
		</div>
	);
};

// react-doctor-disable-next-line react-doctor/no-multi-component-file -- pre-existing develop multi-component route file; surfaced by the #1554 merge only because it mechanically updated this file's imports. Not introduced by this lane. Follow-up: split into single-component route files.
const CompanyCountLabel = ({ userId }: { userId: string }) => {
	const { t } = useTranslation('common');
	// The count is the details' live-membership total (same query the shell
	// reads, deduped). It was derived from a `size: 1` companies page, so it
	// could never exceed 1 (#2724).
	const query = useGlobalTenantUserDetailsQuery(
		globalTenantUserQueries({ userId }).details.variables,
	);

	return (
		<QueryDisplay query={query} variant="discreet">
			{({ data }) => {
				const companyCount = toGlobalTenantUserDetails(data)?.companyCount ?? 0;

				return (
					<p
						className="text-sm text-muted-foreground"
						data-testid="company-count"
					>
						{t('company-count', { count: companyCount })}
					</p>
				);
			}}
		</QueryDisplay>
	);
};

// react-doctor-disable-next-line react-doctor/no-multi-component-file -- pre-existing develop multi-component route file; surfaced by the #1554 merge only because it mechanically updated this file's imports. Not introduced by this lane. Follow-up: split into single-component route files.
const OrganizationsTable = ({ userId }: { userId: string }) => {
	const { t, i18n } = useTranslation('common');
	const navigate = Route.useNavigate();
	const rawSearch = Route.useSearch() as TableSearchParamInput;
	const search = parseTableSearchParams(rawSearch);
	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeTableSearchParams,
	);
	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
	});
	const queries = globalTenantUserOrganizationsQueries({ userId, search });
	const query = useGlobalTenantUserCompaniesQuery({
		...queries.companies.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	});
	const rows = useMemo(
		() => toGlobalTenantUserCompanyRows(query.data?.data),
		[query.data],
	);
	const selection = useRowSelection(rows.map((row) => row.id));
	const columns = useMemo(
		() => buildOrganizationColumns(t, i18n.language, userId),
		[t, i18n.language, userId],
	);
	const phoneCard = makeOrganizationCard(t, i18n.language, userId);

	const { resetDraftToCommitted } = controller.search;
	useFreezeSearchOnSelection(selection.isSelectionMode, resetDraftToCommitted);

	// Hoisted so the fatal gate reads a plain local.
	const companiesError = query.error;

	if (companiesError !== null && shouldLogoutForFailure(companiesError)) {
		return <LogoutRedirect />;
	}

	return (
		<>
			<DataTable
				testId="tenant-user-companies-table"
				ariaLabel={t('organizations')}
				columns={columns}
				phoneCard={phoneCard}
				getRowLabel={(row) => row.name}
				rows={rows}
				query={query}
				narrowing={searchNarrowing(controller.search)}
				pagination={{
					pageIndex: controller.cursor.pageIndex,
					hasPreviousPage: controller.cursor.hasPreviousPage,
					hasNextPage: query.data?.nextCursor != null,
					isPaginationPending: query.isFetching,
					onNextPage: () =>
						controller.cursor.onNextPage(query.data?.nextCursor ?? undefined),
					onPreviousPage: controller.cursor.onPreviousPage,
				}}
				sort={controller.sort}
				onSortChange={controller.onSortChange}
				size={controller.size}
				onSizeChange={controller.onSizeChange}
				searchDraft={controller.search.draft}
				onSearchDraftChange={controller.search.onDraftChange}
				searchPlaceholder={t('search-tenants')}
				selection={selection}
			/>
			<FloatingSelectionBar
				selectedCount={selection.selectedCount}
				visibleCount={rows.length}
				allVisibleSelected={false}
				onClear={selection.clearSelection}
				onSelectAllVisible={() =>
					selection.onSelectionChange(new Set(rows.map((row) => row.id)))
				}
			>
				<OrganizationsBulkActions
					userId={userId}
					rows={rows}
					selection={selection}
				/>
			</FloatingSelectionBar>
		</>
	);
};

// react-doctor-disable-next-line react-doctor/no-multi-component-file -- pre-existing develop multi-component route file; surfaced by the #1554 merge only because it mechanically updated this file's imports. Not introduced by this lane. Follow-up: split into single-component route files.
const OrganizationsBulkActions = ({
	userId,
	rows,
	selection,
}: {
	userId: string;
	rows: OrganizationRow[];
	selection: ReturnType<typeof useRowSelection>;
}) => {
	const { t } = useTranslation('common');
	const [isOpen, setOpen] = useState(false);
	const { unlink, isPending, shouldLogout } =
		useUnlinkTenantUserCompanies(userId);

	// #1604 — derive selectedIds from the visible rows list, not from the
	// raw selection map. `useRowSelection`'s prune effect runs after the
	// next render, so iterating the map directly can include ids for rows
	// that just left the view — those would be sent as stale bulk targets.
	// Filtering the visible rows keeps the contract tight: every id is
	// something the user can currently see, and the prune window cannot
	// leak a target the server no longer has on this page.
	//
	// Single pass (react-doctor/js-combine-iterations): no chained
	// filter+map. The loop pushes `row.id` for every visible row that is
	// selected, preserving both the visibility filter and the projection.
	const selectedIds: string[] = [];
	for (const row of rows) {
		if (selection.rowSelection[row.id]) {
			selectedIds.push(row.id);
		}
	}
	const isOverLimit = selectedIds.length > BULK_ACTION_MAX_COUNT;

	const confirmRemoveSelectedOrganizations = async () => {
		await unlink(selectedIds, (isAnswered) => {
			setOpen(false);
			if (isAnswered) {
				selection.clearSelection();
			}
		});
	};

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<>
			<DropdownMenu>
				<BulkActionsTrigger
					triggerLabel={t('bulk-actions')}
					isOverLimit={isOverLimit}
					overLimitMessage={t('bulk-action-max-count-exceeded', {
						max: BULK_ACTION_MAX_COUNT,
						count: selectedIds.length,
					})}
				/>
				<BulkActionsMenu
					items={[
						{
							key: 'remove',
							label: t('remove-selected-organizations'),
							icon: <IconUserMinus />,
							variant: 'destructive',
							disabled: isPending,
						},
					]}
					onMenuItemClick={() => {
						setOpen(true);
					}}
				/>
			</DropdownMenu>

			<ConfirmDialog
				isOpen={isOpen}
				title={t('remove-selected-organizations')}
				description={t('confirm-bulk-remove-tenant-user-companies', {
					count: selectedIds.length,
				})}
				confirmLabel={t('remove-from-organization-confirm')}
				tone="danger"
				isPending={isPending}
				onConfirm={() => {
					void confirmRemoveSelectedOrganizations();
				}}
				onOpenChange={(nextOpen) => {
					setOpen(nextOpen);
				}}
			/>
		</>
	);
};
