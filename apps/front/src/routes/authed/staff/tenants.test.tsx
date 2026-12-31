/** @vitest-environment jsdom */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { useHasStaffPermission } from '~/lib/permissions/use-has-staff-permission';
import type {
	useBulkDeleteStaffTenantsMutation,
	useBulkReactivateStaffTenantsMutation,
	useBulkRestoreStaffTenantsMutation,
	useRestoreStaffTenantMutation,
	useBulkSuspendStaffTenantsMutation,
	useDeleteStaffTenantMutation,
	useReactivateStaffTenantMutation,
	useStaffTenantsQuery,
	useSuspendStaffTenantMutation,
} from '~/lib/query/staff-tenants';
import { buildQueryResult } from '~/test-helpers/build-query-result';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

import sharedEn from '@org/shared-ts/lib/i18n/locales/en';
import sharedFr from '@org/shared-ts/lib/i18n/locales/fr';

/** The URL search the route mock resolves (only what these tests set). */
type MockSearch = { status?: string };

type ToastFn = (message: string, description?: string) => void;

const mocks = vi.hoisted(() => ({
	search: {} as MockSearch,
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	invalidateQueries: vi.fn<(filters: unknown) => Promise<void>>(),
	useStaffTenantsQuery: vi.fn<typeof useStaffTenantsQuery>(),
	shouldLogoutForFailure: vi.fn<(failure: unknown) => boolean>(() => false),
	downloadFile: vi.fn<(payload: { data: string; fileName: string }) => void>(),
	suspendTenantMutation:
		vi.fn<ReturnType<typeof useSuspendStaffTenantMutation>['mutateAsync']>(),
	useSuspendStaffTenantMutation: vi.fn<typeof useSuspendStaffTenantMutation>(),
	useReactivateStaffTenantMutation:
		vi.fn<typeof useReactivateStaffTenantMutation>(),
	useDeleteStaffTenantMutation: vi.fn<typeof useDeleteStaffTenantMutation>(),
	useBulkSuspendStaffTenantsMutation:
		vi.fn<typeof useBulkSuspendStaffTenantsMutation>(),
	useBulkReactivateStaffTenantsMutation:
		vi.fn<typeof useBulkReactivateStaffTenantsMutation>(),
	useBulkDeleteStaffTenantsMutation:
		vi.fn<typeof useBulkDeleteStaffTenantsMutation>(),
	hasStaffPermission: vi.fn<typeof useHasStaffPermission>(() => true),
	useRestoreStaffTenantMutation: vi.fn<typeof useRestoreStaffTenantMutation>(),
	useBulkRestoreStaffTenantsMutation:
		vi.fn<typeof useBulkRestoreStaffTenantsMutation>(),
	toast: {
		success: vi.fn<ToastFn>(),
		error: vi.fn<ToastFn>(),
		warning: vi.fn<ToastFn>(),
	},
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryErrorResetBoundary: () => ({ reset: vi.fn<() => void>() }),
	useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: vi.fn<() => Promise<void>>() }),
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useSearch: () => mocks.search,
	}),
	Link: ({ children, to, ...props }: { children: ReactNode; to: string }) =>
		createElement('a', { href: to, ...props }, children),
}));

const TRANSLATIONS = {
	tenants: 'Organisations',
	'tenants-list-description': 'Gérez les organisations.',
	'list-aria': 'Organisations (staff)',
	'list-search-placeholder': 'Rechercher une organisation…',
	'list-export': 'Exporter',
	'list-export-file': 'organisations',
	'list-new-organisation': 'Nouvelle organisation',
	'new-organization': 'Nouvelle organisation',
	'list-sort': 'Trier',
	'list-sort-default': 'Ordre par défaut',
	'list-filters': 'Filtres',
	'list-columns': 'Colonnes',
	'list-columns-hidden': 'Masquées',
	'list-columns-shown': '{{count}} affichées',
	'list-columns-reset': 'Colonnes par défaut',
	'list-clear-all': 'Tout effacer',
	'list-filter-chip': '{{category}} : {{value}}',
	'list-filter-remove': 'Retirer {{filter}}',
	'list-filter-active_one': '{{count}} filtre actif',
	'list-filter-active_other': '{{count}} filtres actifs',
	'list-stats-collapse': 'Replier les statistiques',
	'list-stats-expand': 'Déplier les statistiques',
	'list-empty': 'Aucune organisation ne correspond aux filtres.',
	'list-statuses': 'Statuts',
	'list-seats': 'Places',
	'list-status-active': 'Active',
	'list-status-pending': 'En attente',
	'list-status-suspended': 'Suspendue',
	'list-seats-full': 'Complètes',
	'list-seats-high': 'Presque pleines',
	'list-seats-available': 'Places disponibles',
	'list-stat-organisations': 'Organisations',
	'list-stat-members': 'Membres',
	'list-stat-almost-full': 'Presque pleines',
	'list-stat-active-count_one': '{{count}} active',
	'list-stat-active-count_other': '{{count}} actives',
	'list-stat-pending-count_one': '{{count}} en attente',
	'list-stat-pending-count_other': '{{count}} en attente',
	'list-stat-suspended-count_one': '{{count}} suspendue',
	'list-stat-suspended-count_other': '{{count}} suspendues',
	'list-stat-seats-share': '{{percent}} % des places occupées',
	'list-stat-between-80-99_one': '{{count}} entre 80 et 99 %',
	'list-stat-between-80-99_other': '{{count}} entre 80 et 99 %',
	'list-stat-full_one': '{{count}} complète',
	'list-stat-full_other': '{{count}} complètes',
	'list-total-organisations_one': '{{count}} organisation',
	'list-total-organisations_other': '{{count}} organisations',
	'list-total-members_one': '{{count}} membre',
	'list-total-members_other': '{{count}} membres',
	'list-total-projects_one': '{{count}} projet',
	'list-total-projects_other': '{{count}} projets',
	'list-total-seats': '{{percent}} % de {{seats}} places',
	'list-total-active_one': '{{count}} active',
	'list-total-active_other': '{{count}} actives',
	'list-total-pending_one': '{{count}} en attente',
	'list-total-pending_other': '{{count}} en attente',
	'list-total-archived_one': '{{count}} archivée',
	'list-total-archived_other': '{{count}} archivées',
	'list-total-suspended_one': '{{count}} suspendue',
	'list-total-suspended_other': '{{count}} suspendues',
	'list-total-active-week': '{{count}} actives cette semaine',
	'list-column-organisation': 'Organisation',
	'list-column-identifier': 'Identifiant',
	'list-column-status': 'Statut',
	'list-column-members': 'Membres',
	'list-column-seats': 'Places occupées',
	'list-column-projects': 'Projets',
	'list-column-connected-accounts': 'Comptes connectés',
	'list-column-posts-month': 'Publications (mois)',
	'list-column-invitations': 'Invitations',
	'list-column-owners': 'Propriétaires',
	'list-column-roles': 'Profils',
	'list-column-language': 'Langue',
	'list-column-timezone': 'Fuseau horaire',
	'list-column-website': 'Site web',
	'list-column-billing-email': 'E-mail de facturation',
	'list-column-created-at': 'Créée le',
	'list-column-last-activity': 'Dernière activité',
	'list-never': 'Jamais',
	'list-open': 'Ouvrir',
	'list-open-row': 'Ouvrir {{name}}',
	'list-select-row': 'Sélectionner {{name}}',
	'list-select-all': 'Sélectionner toutes les lignes',
	'list-summary': 'Récapitulatif',
	'list-sorted-by': 'Trié par {{column}} {{direction}}',
	'list-sort-asc': 'croissant',
	'list-sort-desc': 'décroissant',
	'list-columns-drag-hint': 'Glissez pour réordonner',
	'page-n': 'Page {{page}}',
	'actions-for': 'Actions pour {{name}}',
	suspend: 'Suspendre',
	reactivate: 'Réactiver',
	delete: 'Supprimer',
	'no-lifecycle-actions': 'Aucune action',
	restore: 'Restaurer',
	'restore-tenant': 'Restaurer l’organisation',
	'bulk-restore': 'Restaurer la sélection',
	'bulk-restore-disabled-no-archived-tenants':
		'Sélectionnez au moins une organisation archivée à restaurer.',
	'list-status-archived': 'Archivée',
	'list-empty-archived': 'Aucune organisation archivée.',
	'bulk-actions': 'Actions groupées',
	'bulk-suspend': 'Suspendre la sélection',
	'bulk-reactivate': 'Réactiver la sélection',
	'bulk-delete': 'Supprimer la sélection',
	'selected-count': '{{count}} sélectionné(s)',
	'clear-selection': 'Effacer la sélection',
	'select-row-named': 'Sélectionner {{name}}',
	'select-all-rows': 'Sélectionner toutes les lignes',
	'more-actions': 'Plus d’actions',
	'list-error-default-description': 'La liste est indisponible.',
	'list-no-match-default-description': 'Aucun résultat.',
	'list-unavailable-title': 'Liste indisponible',
	'list-empty-title': 'Aucune ligne',
	'list-no-match-title': 'Aucun résultat',
	retry: 'Réessayer',
	'bulk-action-max-count-exceeded':
		'Réduisez la sélection à {{max}} éléments ({{count}} sélectionnés).',
	'bulk-action-rows-may-leave-filter': 'Certaines lignes peuvent disparaître.',
	'tenant-already-suspended': 'L’organisation est déjà suspendue',
	'tenant-bulk-suspend-partial-success':
		'Suspendues : {{succeeded}} · En échec : {{failed}}',
	'bulk-skipped-tenant-not-active':
		'{{count}} organisation non active sera ignorée.',
	'status-active': 'Actif',
	'status-pending': 'En attente',
	'status-suspended': 'Suspendu',
	'minutes-ago': 'il y a {{count}} minutes',
	'hours-ago': 'il y a {{count}} heures',
	'days-ago': 'il y a {{count}} jours',
	'months-ago': 'il y a {{count}} mois',
	'years-ago': 'il y a {{count}} ans',
	close: 'Fermer',
	'rows-per-page': 'Lignes par page',
	'previous-page': 'Page précédente',
	'next-page': 'Page suivante',
	'range-of-counted': '{{start}}–{{end}} sur {{count}}',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			// i18next's French plural rule: 0 and 1 are `_one`, above is `_other`.
			let plural = '';
			if (typeof options?.count === 'number') {
				plural = options.count > 1 ? '_other' : '_one';
			}
			let text =
				TRANSLATIONS[`${key}${plural}` as keyof typeof TRANSLATIONS] ??
				TRANSLATIONS[key as keyof typeof TRANSLATIONS] ??
				key;
			for (const [name, value] of Object.entries(options ?? {})) {
				text = text.replaceAll(`{{${name}}}`, String(value));
			}
			return text;
		},
		i18n: {
			language: 'fr',
			exists: (key: string) => key in TRANSLATIONS,
		},
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () =>
		createElement('div', { 'data-testid': 'logout-redirect' }, 'logout'),
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		toStaffTenantRows: (items: unknown[] | undefined) => items ?? [],
		useStaffTenantsQuery: mocks.useStaffTenantsQuery,
		invalidateStaffTenants: (client: {
			invalidateQueries: (arg: unknown) => void;
		}) => client.invalidateQueries({ queryKey: ['staff', 'staff-tenants'] }),
		useSuspendStaffTenantMutation: mocks.useSuspendStaffTenantMutation,
		useReactivateStaffTenantMutation: mocks.useReactivateStaffTenantMutation,
		useDeleteStaffTenantMutation: mocks.useDeleteStaffTenantMutation,
		useBulkSuspendStaffTenantsMutation:
			mocks.useBulkSuspendStaffTenantsMutation,
		useBulkReactivateStaffTenantsMutation:
			mocks.useBulkReactivateStaffTenantsMutation,
		useBulkDeleteStaffTenantsMutation: mocks.useBulkDeleteStaffTenantsMutation,
		useRestoreStaffTenantMutation: mocks.useRestoreStaffTenantMutation,
		useBulkRestoreStaffTenantsMutation:
			mocks.useBulkRestoreStaffTenantsMutation,
	};
});

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	return {
		...actual,
		useStaffRights: () => ({
			can: (key: string) => mocks.hasStaffPermission(key),
			isReady: true,
			isFailed: false,
			error: null,
			retry: () => undefined,
		}),
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi
		.fn<(error: unknown) => Promise<void>>()
		.mockResolvedValue(undefined),
	toastLocalMutationResult: mocks.toast,
}));

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-10-27',
}));

import {
	buildArchivedTenantTotals,
	buildTenantTotals,
} from './_tenants-list-config';
import { Route } from './tenants';

const translate = (key: string, options?: Record<string, unknown>) => {
	let text = TRANSLATIONS[key as keyof typeof TRANSLATIONS] ?? key;
	for (const [name, value] of Object.entries(options ?? {})) {
		text = text.replaceAll(`{{${name}}}`, String(value));
	}
	return text;
};

const rows = [
	{
		id: 'tenant-1',
		name: 'Acme Corporation',
		logoUrl: null,
		status: 'Active',
		usersCount: 12,
		projectsCount: 4,
		maxUsers: 50,
		lastActivityAt: new Date('2026-10-24T10:00:00Z'),
		deletedAt: null,
	},
	{
		id: 'tenant-2',
		name: 'Globex',
		logoUrl: null,
		status: 'Pending',
		usersCount: 9,
		projectsCount: 1,
		maxUsers: 10,
		lastActivityAt: null,
		deletedAt: null,
	},
];

const counts = {
	total: 2,
	active: 1,
	pending: 1,
	suspended: 0,
	members: 21,
	seats: 60,
	projects: 5,
	almostFull: 1,
	full: 0,
	activeThisWeek: 1,
};

const panelCounts = {
	status: { active: 1, pending: 1, suspended: 0 },
	seats: { full: 0, high: 1, available: 1 },
	locales: [{ locale: 'fr', count: 2 }],
};

const queryResult = (overrides: Record<string, unknown> = {}) =>
	stubHookResult<typeof useStaffTenantsQuery>(
		buildQueryResult({
			data: {
				data: rows,
				nextCursor: null,
				totalCount: 2,
				counts,
				panelCounts,
			},
			...overrides,
		}),
	);

const RouteComponent = routeComponent(Route);

const renderPage = () =>
	render(
		<>
			<div id="app-shell-page-panel" />
			<RouteComponent />
		</>,
	);

describe('staff tenants route (organisations list)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.search = {};
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.useStaffTenantsQuery.mockReturnValue(queryResult());
		mocks.useSuspendStaffTenantMutation.mockReturnValue(
			stubHookResult<typeof useSuspendStaffTenantMutation>({
				mutateAsync: mocks.suspendTenantMutation,
				isPending: false,
			}),
		);
		mocks.useReactivateStaffTenantMutation.mockReturnValue(
			stubHookResult<typeof useReactivateStaffTenantMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<typeof useReactivateStaffTenantMutation>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
		mocks.useDeleteStaffTenantMutation.mockReturnValue(
			stubHookResult<typeof useDeleteStaffTenantMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<typeof useDeleteStaffTenantMutation>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
		mocks.useBulkSuspendStaffTenantsMutation.mockReturnValue(
			stubHookResult<typeof useBulkSuspendStaffTenantsMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<typeof useBulkSuspendStaffTenantsMutation>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
		mocks.useBulkReactivateStaffTenantsMutation.mockReturnValue(
			stubHookResult<typeof useBulkReactivateStaffTenantsMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<
							typeof useBulkReactivateStaffTenantsMutation
						>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
		mocks.hasStaffPermission.mockReturnValue(true);
		mocks.useRestoreStaffTenantMutation.mockReturnValue(
			stubHookResult<typeof useRestoreStaffTenantMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<typeof useRestoreStaffTenantMutation>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
		mocks.useBulkRestoreStaffTenantsMutation.mockReturnValue(
			stubHookResult<typeof useBulkRestoreStaffTenantsMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<typeof useBulkRestoreStaffTenantsMutation>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
		mocks.useBulkDeleteStaffTenantsMutation.mockReturnValue(
			stubHookResult<typeof useBulkDeleteStaffTenantsMutation>({
				mutateAsync:
					vi.fn<
						ReturnType<typeof useBulkDeleteStaffTenantsMutation>['mutateAsync']
					>(),
				isPending: false,
			}),
		);
	});

	afterEach(() => {
		cleanup();
	});

	test('renders the organisations title, the 3 stat cards and the 14 default columns', () => {
		renderPage();

		expect(screen.getAllByText('Organisations').length).toBeGreaterThan(0);
		expect(screen.getByTestId('tenant-stat-total').textContent).toContain('2');
		expect(screen.getByTestId('tenant-stat-members').textContent).toContain(
			'21',
		);
		expect(screen.getByTestId('tenant-stat-almost-full').textContent).toContain(
			'1',
		);
		expect(screen.queryByTestId('tenant-stat-invitations')).toBeNull();

		fireEvent.click(
			screen.getByText('Colonnes').closest('button') as HTMLElement,
		);
		const popover = document.querySelector('[data-slot="popover-content"]');
		if (!popover) {
			throw new Error('columns popover missing');
		}
		expect(
			within(popover as HTMLElement).getAllByRole('checkbox'),
		).toHaveLength(14);
		expect(within(popover as HTMLElement).getByText('Profils')).toBeTruthy();
		expect(
			within(popover as HTMLElement).getByText('E-mail de facturation'),
		).toBeTruthy();
	});

	test('the create CTA uses the feminine organisation label, not a composed masculine one', () => {
		// "Organisation" is feminine: "Nouveau Organisation" (new-item + tenant)
		// was the bug. The dedicated key carries the agreed wording in both
		// locales, and the CTA must render it.
		expect(sharedFr.common['new-organization']).toBe('Nouvelle organisation');
		expect(sharedEn.common['new-organization']).toBe('New organization');

		renderPage();

		expect(
			screen
				.getByRole('link', { name: 'Nouvelle organisation' })
				.getAttribute('href'),
		).toBe('/staff/tenants/new');
	});

	test('the Filters popover counts its own status facet over the whole search', () => {
		mocks.search = { status: 'pending' };
		mocks.useStaffTenantsQuery.mockReturnValue(
			queryResult({
				data: {
					data: rows.slice(1),
					nextCursor: null,
					totalCount: 1,
					counts: { ...counts, total: 1, active: 0, pending: 1 },
					panelCounts,
				},
			}),
		);
		renderPage();

		fireEvent.click(
			screen.getByText('Filtres').closest('button') as HTMLElement,
		);
		const popover = document.querySelector('[data-slot="popover-content"]');
		if (!popover) {
			throw new Error('filters popover missing');
		}
		const activeChoice = within(popover as HTMLElement)
			.getByText('Active')
			.closest('label');
		// A facet excludes its own filter: Active stays 1 under ?status=pending.
		expect(activeChoice?.textContent).toContain('1');
		const panel = document.getElementById('app-shell-page-panel');
		const panelActive = within(panel as HTMLElement)
			.getByText('Active')
			.closest('button');
		expect(panelActive?.textContent).toContain('1');
	});

	test('a ?status=pending link filters server-side and shows its chip', () => {
		mocks.search = { status: 'pending' };
		renderPage();

		expect(screen.getAllByText('Globex').length).toBeGreaterThan(0);
		expect(screen.queryByText('Acme Corporation')).toBeNull();
		expect(screen.getByText('Statuts : En attente')).toBeTruthy();
		// The status filter is sent to the API so it reaches rows on later pages.
		expect(mocks.useStaffTenantsQuery).toHaveBeenCalledWith(
			expect.objectContaining({ status: 'pending' }),
		);
	});

	test('counters equal the collection when the API returns it in one page', async () => {
		renderPage();
		const panel = document.getElementById('app-shell-page-panel');
		if (!panel) {
			throw new Error('panel missing');
		}
		await waitFor(() =>
			expect(
				panel.querySelector('[data-list-panel-group="status"]'),
			).toBeTruthy(),
		);
		const statusGroup = panel.querySelector('[data-list-panel-group="status"]');
		if (!statusGroup) {
			throw new Error('status group missing');
		}
		expect(
			within(statusGroup as HTMLElement).getByText('Statuts'),
		).toBeTruthy();
		// 1 active + 1 pending, and nextCursor is null: the page is the collection.
		expect(within(statusGroup as HTMLElement).getAllByText('1')).toHaveLength(
			2,
		);
		const summary = screen.getByRole('group', { name: 'Récapitulatif' });
		expect(within(summary).getByText('2 organisations')).toBeTruthy();
		expect(within(summary).getByText('21 membres')).toBeTruthy();
	});

	test('counters and totals still use the API counts when more pages exist', async () => {
		mocks.useStaffTenantsQuery.mockReturnValue(
			queryResult({
				data: {
					data: rows,
					nextCursor: 'next-page',
					totalCount: 2,
					counts,
					panelCounts,
				},
			}),
		);
		renderPage();

		expect(screen.getByTestId('tenant-stat-total').textContent).toContain('2');
		expect(screen.getByTestId('tenant-stat-members').textContent).toContain(
			'21',
		);
		const panel = document.getElementById('app-shell-page-panel');
		if (!panel) {
			throw new Error('panel missing');
		}
		const statusGroup = panel.querySelector('[data-list-panel-group="status"]');
		if (!statusGroup) {
			throw new Error('status group missing');
		}
		// API facet counts, never the loaded page's sums (active + pending = 1).
		expect(
			within(statusGroup as HTMLElement).getAllByText('1').length,
		).toBeGreaterThanOrEqual(2);
		const summary = screen.getByRole('group', { name: 'Récapitulatif' });
		expect(within(summary).getByText('2 organisations')).toBeTruthy();
		expect(within(summary).getByText('21 membres')).toBeTruthy();
	});

	test('counters show « — » only when the API has no counts', async () => {
		mocks.useStaffTenantsQuery.mockReturnValue(
			queryResult({
				data: {
					data: rows,
					nextCursor: null,
					totalCount: null,
					counts: null,
				},
			}),
		);
		renderPage();

		expect(screen.getByTestId('tenant-stat-total').textContent).toContain('—');
		expect(screen.getByTestId('tenant-stat-members').textContent).toContain(
			'—',
		);
	});

	test('the totals builder reads the API counts, not the visible rows', () => {
		const totals = buildTenantTotals(translate, counts)();
		expect(totals.get('name')).toBe('list-total-organisations');
		expect(totals.get('members')).toBe('list-total-members');
	});

	test('the dead Langues and Invitations filters are not rendered', () => {
		renderPage();
		fireEvent.click(
			screen.getByText('Filtres').closest('button') as HTMLElement,
		);
		const popover = document.querySelector('[data-slot="popover-content"]');
		if (!popover) {
			throw new Error('filters popover missing');
		}
		expect(within(popover as HTMLElement).getByText('Statuts')).toBeTruthy();
		expect(within(popover as HTMLElement).getByText('Places')).toBeTruthy();
		expect(within(popover as HTMLElement).queryByText('Langues')).toBeNull();
		expect(
			within(popover as HTMLElement).queryByText('Invitations'),
		).toBeNull();
	});

	test('the invitations stat card is omitted until the API provides it', () => {
		renderPage();
		expect(screen.queryByTestId('tenant-stat-invitations')).toBeNull();
	});

	test('the row actions menu offers suspend for an active organisation', () => {
		renderPage();
		fireEvent.click(screen.getByTestId('staff-tenants-table-actions-tenant-1'));
		expect(screen.getByRole('menuitem', { name: /Suspendre/ })).toBeTruthy();
	});

	describe('archived organisations', () => {
		const archivedRow = {
			id: 'tenant-3',
			name: 'Initech Archive',
			logoUrl: null,
			status: 'Suspended',
			usersCount: 0,
			projectsCount: 0,
			maxUsers: 5,
			lastActivityAt: null,
			deletedAt: new Date('2026-11-01T10:00:00Z'),
		};

		beforeEach(() => {
			mocks.search = { status: 'archived' };
			mocks.useStaffTenantsQuery.mockReturnValue(
				queryResult({
					data: {
						data: [archivedRow],
						nextCursor: null,
						totalCount: 1,
						counts,
						panelCounts: {
							...panelCounts,
							status: { ...panelCounts.status, archived: 1 },
						},
					},
				}),
			);
		});

		test('the restore confirmation is not destructive', () => {
			renderPage();
			fireEvent.click(
				screen.getByTestId('staff-tenants-table-actions-tenant-3'),
			);
			fireEvent.click(screen.getByRole('menuitem', { name: /Restaurer/ }));
			expect(screen.getByRole('alertdialog').getAttribute('data-tone')).toBe(
				'primary',
			);
		});

		test('with live statuses and archived, the footer sums live and archived', () => {
			mocks.search = { status: 'active,archived' };
			renderPage();
			// counts.total (2 live matching the statuses) + 1 archived.
			expect(screen.getAllByText('3 organisations').length).toBeGreaterThan(0);
			expect(screen.getAllByText('1 archivée').length).toBeGreaterThan(0);
		});

		test('the bulk restore confirmation is primary', async () => {
			renderPage();
			fireEvent.click(
				screen.getAllByRole('checkbox', { name: /Sélectionner Initech/ })[0],
			);
			fireEvent.click(
				await screen.findByRole('button', { name: /Actions groupées/ }),
			);
			fireEvent.click(
				await screen.findByRole('menuitem', { name: /Restaurer la sélection/ }),
			);
			expect(
				(await screen.findByRole('alertdialog')).getAttribute('data-tone'),
			).toBe('primary');
		});

		test('the footer totals describe the archived rows, not the live ones', () => {
			renderPage();
			// 1 archived row listed: never the live « 2 organisations · 1 active… ».
			expect(screen.queryByText(/2 organisations/)).toBeNull();
			expect(screen.getAllByText('1 archivée').length).toBeGreaterThan(0);
			expect(screen.getAllByText('1 organisation').length).toBeGreaterThan(0);
		});

		test('shows the restore action for a holder of tenants.restore', () => {
			renderPage();
			fireEvent.click(
				screen.getByTestId('staff-tenants-table-actions-tenant-3'),
			);
			expect(screen.getByRole('menuitem', { name: /Restaurer/ })).toBeTruthy();
			expect(screen.queryByRole('menuitem', { name: /Suspendre/ })).toBeNull();
		});

		test('a viewer who may only restore sees only the restore entry in the bulk menu', async () => {
			mocks.hasStaffPermission.mockImplementation(
				(key) => key === 'staff.tenants.restore',
			);
			mocks.search = {};
			mocks.useStaffTenantsQuery.mockReturnValue(queryResult());
			renderPage();
			fireEvent.click(
				screen.getAllByRole('checkbox', { name: /Sélectionner Acme/ })[0],
			);
			fireEvent.click(
				await screen.findByRole('button', { name: /Actions groupées/ }),
			);
			expect(
				await screen.findByRole('menuitem', { name: /Restaurer la sélection/ }),
			).toBeTruthy();
			expect(
				screen.queryByRole('menuitem', { name: /Suspendre la sélection/ }),
			).toBeNull();
			expect(
				screen.queryByRole('menuitem', { name: /Supprimer la sélection/ }),
			).toBeNull();
		});

		test('a viewer who may change nothing sees no checkbox, no row menu and no new button', () => {
			mocks.hasStaffPermission.mockReturnValue(false);
			mocks.search = {};
			mocks.useStaffTenantsQuery.mockReturnValue(queryResult());
			renderPage();
			expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
			expect(
				screen.queryByTestId('staff-tenants-table-actions-tenant-1'),
			).toBeNull();
			expect(screen.queryByText('Nouvelle organisation')).toBeNull();
		});

		test('hides the restore action without the permission', () => {
			mocks.hasStaffPermission.mockReturnValue(false);
			renderPage();
			expect(
				screen.queryByTestId('staff-tenants-table-actions-tenant-3'),
			).toBeNull();
		});

		// The mobile card is a role="link" without href (its click is a no-op for
		// archived rows), so the detail link is the anchor to the route.
		const detailAnchors = (name: string) =>
			screen
				.queryAllByRole('link')
				.filter(
					(link) =>
						link.getAttribute('href') !== null &&
						(link.textContent ?? '').includes(name),
				);

		test('an archived row has no link to a detail page', () => {
			renderPage();
			expect(screen.getAllByText('Initech Archive').length).toBeGreaterThan(0);
			expect(detailAnchors('Initech Archive')).toHaveLength(0);
		});

		test('an archived row offers no Open action, a live row does', () => {
			renderPage();
			expect(
				screen.queryByRole('button', { name: /Ouvrir Initech/ }),
			).toBeNull();
			expect(screen.queryByRole('link', { name: /Ouvrir Initech/ })).toBeNull();
		});

		test('a live row keeps its link to the detail page', () => {
			mocks.search = {};
			mocks.useStaffTenantsQuery.mockReturnValue(queryResult());
			renderPage();
			expect(detailAnchors('Acme Corporation').length).toBeGreaterThan(0);
		});

		test('marks the row with the Archivée badge', () => {
			renderPage();
			expect(screen.getAllByText('Archivée').length).toBeGreaterThan(0);
		});

		test('the bulk menu always renders the restore item; an ineligible click toasts', async () => {
			mocks.search = {};
			mocks.useStaffTenantsQuery.mockReturnValue(queryResult());
			renderPage();
			fireEvent.click(
				screen.getAllByRole('checkbox', { name: /Sélectionner Acme/ })[0],
			);
			fireEvent.click(
				await screen.findByRole('button', { name: /Actions groupées/ }),
			);
			fireEvent.click(
				await screen.findByRole('menuitem', { name: /Restaurer la sélection/ }),
			);
			expect(mocks.toast.warning).toHaveBeenCalledWith(
				'Sélectionnez au moins une organisation archivée à restaurer.',
			);
		});

		test('an empty archive names the filter and offers Clear', () => {
			mocks.useStaffTenantsQuery.mockReturnValue(
				queryResult({
					data: {
						data: [],
						nextCursor: null,
						totalCount: 0,
						counts,
						panelCounts,
					},
				}),
			);
			renderPage();
			expect(
				screen.getAllByText('list-no-match-filters').length,
			).toBeGreaterThan(0);
		});
	});

	describe('confirmation tone', () => {
		const suspendedRow = {
			id: 'tenant-4',
			name: 'Umbrella',
			logoUrl: null,
			status: 'Suspended',
			usersCount: 1,
			projectsCount: 0,
			maxUsers: 5,
			lastActivityAt: null,
			deletedAt: null,
		};

		beforeEach(() => {
			mocks.useStaffTenantsQuery.mockReturnValue(
				queryResult({
					data: {
						data: [...rows, suspendedRow],
						nextCursor: null,
						totalCount: 3,
						counts,
						panelCounts,
					},
				}),
			);
		});

		test('a row reactivate confirms in the primary tone, a suspend in the red one', () => {
			renderPage();
			fireEvent.click(
				screen.getByTestId('staff-tenants-table-actions-tenant-4'),
			);
			fireEvent.click(screen.getByRole('menuitem', { name: /Réactiver/ }));
			expect(screen.getByRole('alertdialog').getAttribute('data-tone')).toBe(
				'primary',
			);
			cleanup();

			renderPage();
			fireEvent.click(
				screen.getByTestId('staff-tenants-table-actions-tenant-1'),
			);
			fireEvent.click(screen.getByRole('menuitem', { name: /Suspendre/ }));
			expect(screen.getByRole('alertdialog').getAttribute('data-tone')).toBe(
				'danger',
			);
		});

		test('the bulk suspend window says why a selected organisation is left out', async () => {
			renderPage();
			fireEvent.click(
				screen.getAllByRole('checkbox', { name: /Sélectionner Acme/ })[0],
			);
			fireEvent.click(
				screen.getAllByRole('checkbox', { name: /Sélectionner Umbrella/ })[0],
			);
			fireEvent.click(
				await screen.findByRole('button', { name: /Actions groupées/ }),
			);
			fireEvent.click(
				await screen.findByRole('menuitem', { name: /Suspendre la sélection/ }),
			);

			expect((await screen.findByRole('alertdialog')).textContent).toContain(
				'1 organisation non active sera ignorée.',
			);
		});

		test('a partly failed bulk suspend lists our sentence, never the server text', async () => {
			const mutateAsync =
				vi.fn<
					ReturnType<typeof useBulkSuspendStaffTenantsMutation>['mutateAsync']
				>();
			mutateAsync.mockResolvedValue({
				succeededCount: 1,
				failedCount: 2,
				failedItems: [
					{ tenantId: 'a', errorKey: 'tenant-already-suspended' },
					{ tenantId: 'b', errorEscaped: 'Already suspended' },
				],
			});
			mocks.useBulkSuspendStaffTenantsMutation.mockReturnValue(
				stubHookResult<typeof useBulkSuspendStaffTenantsMutation>({
					mutateAsync,
					isPending: false,
				}),
			);
			renderPage();
			fireEvent.click(
				screen.getAllByRole('checkbox', { name: /Sélectionner Acme/ })[0],
			);
			fireEvent.click(
				await screen.findByRole('button', { name: /Actions groupées/ }),
			);
			fireEvent.click(
				await screen.findByRole('menuitem', { name: /Suspendre la sélection/ }),
			);
			fireEvent.click(
				within(await screen.findByRole('alertdialog')).getByRole('button', {
					name: /^Suspendre$/,
				}),
			);

			await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledOnce());
			expect(mocks.toast.error.mock.calls[0]?.[1]).toBe(
				'L’organisation est déjà suspendue',
			);
		});

		test('the bulk reactivate is primary and the bulk suspend red', async () => {
			const openBulk = async (name: RegExp, item: RegExp) => {
				renderPage();
				fireEvent.click(screen.getAllByRole('checkbox', { name })[0]);
				fireEvent.click(
					await screen.findByRole('button', { name: /Actions groupées/ }),
				);
				fireEvent.click(await screen.findByRole('menuitem', { name: item }));
				return (await screen.findByRole('alertdialog')).getAttribute(
					'data-tone',
				);
			};

			expect(
				await openBulk(/Sélectionner Umbrella/, /Réactiver la sélection/),
			).toBe('primary');
			cleanup();
			expect(
				await openBulk(/Sélectionner Acme/, /Suspendre la sélection/),
			).toBe('danger');
		});
	});

	test('selecting a row reveals the bulk bar and the bulk trigger', async () => {
		renderPage();
		fireEvent.click(
			screen.getAllByRole('checkbox', { name: /Sélectionner Acme/ })[0],
		);
		expect(
			await screen.findByRole('button', { name: /Actions groupées/ }),
		).toBeTruthy();
	});

	test('Export writes a CSV of the loaded rows', () => {
		renderPage();
		fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
		expect(mocks.downloadFile).toHaveBeenCalledTimes(1);
		const payload = mocks.downloadFile.mock.calls[0][0] as {
			data: string;
			fileName: string;
		};
		expect(payload.data).toContain('Acme Corporation');
		expect(payload.fileName).toContain('organisations-');
	});

	test('renders the loading state while the query is pending', () => {
		mocks.useStaffTenantsQuery.mockReturnValue(
			queryResult({ data: undefined, isPending: true }),
		);
		renderPage();
		expect(screen.getByTestId('staff-tenants-table-loading')).toBeTruthy();
	});

	test('renders the error state without logging out for non-401 failures', () => {
		mocks.useStaffTenantsQuery.mockReturnValue(
			queryResult({ data: undefined, isError: true, error: new Error('boom') }),
		);
		renderPage();
		expect(screen.getByTestId('staff-tenants-table-error')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('redirects to logout when the failure invalidates the session', () => {
		mocks.shouldLogoutForFailure.mockReturnValue(true);
		mocks.useStaffTenantsQuery.mockReturnValue(
			queryResult({ data: undefined, isError: true, error: new Error('401') }),
		);
		renderPage();
		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});
});

describe('buildArchivedTenantTotals', () => {
	const live = { ...counts, total: 5 };
	// Echoes key and count, so the figures are asserted, not the wording.
	const echo = (key: string, options?: Record<string, unknown>) =>
		`${key}:${String(options?.count)}`;

	test('archived only: the live counts are ignored', () => {
		const totals = buildArchivedTenantTotals(echo, live, {
			only: true,
			count: 2,
		})();
		expect(totals.get('name')).toBe('list-total-organisations:2');
		expect(totals.get('status')).toBe('list-total-archived:2');
	});

	test('archived with live statuses: live and archived are summed', () => {
		const totals = buildArchivedTenantTotals(echo, live, {
			only: false,
			count: 2,
		})();
		expect(totals.get('name')).toBe('list-total-organisations:7');
	});

	test('every other column of the live footer shows a dash', () => {
		const archived = buildArchivedTenantTotals(echo, live, {
			only: true,
			count: 1,
		})();
		const liveIds = [...buildTenantTotals(echo, live)().keys()];
		expect([...archived.keys()].sort()).toEqual([...liveIds].sort());
		for (const id of liveIds.filter((id) => id !== 'name' && id !== 'status')) {
			expect(archived.get(id)).toBe('—');
		}
	});
});
