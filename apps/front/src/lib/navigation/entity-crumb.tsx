import { Bone } from '@radandevist/radan-ui/bone';
import QueryDisplay from '~/components/query-display';
import {
	isProblemStatus,
	MALFORMED_ID_TRANSLATION_KEY,
} from '~/lib/api-failure/problem-status';
import { useSelectedTenantId } from '~/lib/hooks/use-selected-tenant-id';
import type { CrumbSpec } from '~/lib/navigation/breadcrumbs';
import { useEntityCrumbQuery } from '~/lib/query/entity-crumb-query';
import {
	resolveWorkspaceTenant,
	useTenantsForPickerQuery,
} from '~/lib/query/tenants-for-picker';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

type EntityCrumbSpec = Extract<CrumbSpec, { kind: 'entity' }>;

const EntityCrumbFallback = () => (
	<span
		className="app-shell-breadcrumb-muted"
		data-testid="app-shell-breadcrumb-entity-fallback"
	>
		—
	</span>
);

const refusalOf = (failure: ApiFailure): 403 | 404 | undefined => {
	if (isProblemStatus(failure, 403)) {
		return 403;
	}
	if (
		isProblemStatus(failure, 404) ||
		isProblemStatus(failure, 400, MALFORMED_ID_TRANSLATION_KEY)
	) {
		return 404;
	}

	return undefined;
};

/**
 * The query behind one entity crumb, shared by the crumb and the tab title so
 * both read the same cache entry (one request). `unresolvable` is true when
 * the workspace tenant the entity lives in cannot be found.
 */
export const useEntityCrumbState = (
	spec: EntityCrumbSpec,
	params: Record<string, string>,
) => {
	// The picker is read through its own query, the one the page and its loader
	// share, so a cold cache (direct link, reload) fetches it once. Only a
	// workspace-tenant entity reads it: staff surfaces must not.
	const needsTenant = spec.workspaceTenant === true;
	// preload-exempt: the picker is the authed shell's own query, warmed before any tenant page renders
	const picker = useTenantsForPickerQuery({ enabled: needsTenant });
	const [selectedTenantId] = useSelectedTenantId();
	const tenantId =
		needsTenant && picker.data !== undefined
			? (resolveWorkspaceTenant(picker.data, selectedTenantId)?.id ?? null)
			: null;
	const { queryKey, queryFn } = spec.query(params, { tenantId });
	// preload-exempt: the key is the page's own details key, warmed by that page's loader
	const query = useEntityCrumbQuery(
		{ queryKey, queryFn },
		{ enabled: !needsTenant || tenantId !== null },
	);

	// A refusal (403, 404) drops the name TanStack Query keeps beside the error:
	// the page says « not found » or « access denied », so must the crumb and the
	// tab. A passing network or server error keeps the name the page still shows.
	const failure = query.isError ? toApiFailure(query.error) : undefined;
	const refusal = failure ? refusalOf(failure) : undefined;
	const unresolvable =
		refusal !== undefined ||
		(needsTenant &&
			((picker.isError && picker.data === undefined) ||
				(picker.data !== undefined && !tenantId)));

	return { query, unresolvable, refusal };
};

/**
 * Renders one `entity` crumb slot. The crumb COUNT is already final on the
 * first frame (it comes from the route declaration, i.e. the URL, not from
 * data) — this component only ever swaps what fills ONE already-reserved
 * slot: a fixed-height skeleton while the name loads, the resolved name on
 * success, or a muted dash on error/404. It never adds or removes a crumb,
 * so the shell's row never changes height or crumb count (#997 invariant).
 *
 * The query key is built from the SAME `xxxApi.details` declaration the
 * page itself queries (see the `*CrumbQuery` helpers next to each domain's
 * query module), so TanStack Query dedupes the request — a page the user
 * navigated from already cached the entity, and the name paints instantly.
 */
export const EntityCrumb = ({
	spec,
	params,
}: {
	spec: EntityCrumbSpec;
	params: Record<string, string>;
}) => {
	const { query, unresolvable } = useEntityCrumbState(spec, params);

	if (unresolvable) {
		return <EntityCrumbFallback />;
	}

	return (
		<QueryDisplay
			query={query}
			variant="discreet"
			LoadingSlot={
				<span
					className="contents"
					data-testid="app-shell-breadcrumb-entity-skeleton"
				>
					<Bone className="inline-block h-3 w-20 align-middle rounded-large" />
				</span>
			}
			ErrorSlot={<EntityCrumbFallback />}
			EmptySlot={<EntityCrumbFallback />}
		>
			{({ data }) => {
				const name = spec.select(data);

				if (!name) {
					return <EntityCrumbFallback />;
				}

				// Entity names are user-supplied and arbitrarily long (a tenant, role,
				// or user's real display name — see #973). Unlike the label crumbs
				// (short, developer-controlled i18n strings), this is the one breadcrumb
				// segment that must defend its own layout: `block truncate` + `title`
				// mirrors the repo's established "long user-supplied string in
				// constrained space" pattern (list-row cells: `_staff-user-name-cell.tsx`,
				// `staff-users.tsx`'s email column, `docs/guides/front/conventions.md`'s
				// "Long descriptions… truncate" rule) rather than inventing a new one.
				// `title` is the conventional minimum for exposing the full value on
				// hover and to assistive technology; the repo has no tooltip primitive in
				// use for this pattern (`components/ui/tooltip.tsx` backs icon-only
				// affordances like `copy-button.tsx`, not inline text overflow) — a
				// second on-canvas tooltip would be the inconsistency, not this one.
				// `block` (not `inline-block`) matches every existing "block truncate"
				// call site and, combined with the `min-w-0` now on the ancestor
				// `.app-shell-breadcrumb-link`/`-current`/`-muted` flex item (see
				// `app.css`), lets this span shrink to whatever width the breadcrumb row
				// actually has left and ellipsize instead of overflowing it.
				return (
					<span
						className="block truncate"
						title={name}
						data-testid="app-shell-breadcrumb-entity-name"
					>
						{name}
					</span>
				);
			}}
		</QueryDisplay>
	);
};
