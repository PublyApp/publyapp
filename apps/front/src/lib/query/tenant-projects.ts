import { skipToken } from '@tanstack/react-query';
import { router } from 'react-query-kit';

import type { FindProjectsForTenantResponse } from '@org/client-ts/models/index';

import { tenant } from './kit';

export type TenantProjectListItem = {
	id: string;
	name: string;
};

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return undefined;
};

export const toTenantProjectItems = (
	result: FindProjectsForTenantResponse | null | undefined,
): TenantProjectListItem[] => {
	const items: TenantProjectListItem[] = [];

	for (const item of result?.items ?? []) {
		const id = normalizeString(item.id?.toString());
		const name = normalizeString(item.name);

		if (!id || !name) {
			continue;
		}

		items.push({ id, name });
	}

	return items;
};

/** The `tenant-projects` family (#2766): the tenant's project list, read
 * through the client of the tenant the variables name. */
export const tenantProjectsApi = router(['tenant', 'tenant-projects'], {
	list: tenant.query<FindProjectsForTenantResponse, { tenantId: string }>({
		resource: 'tenant projects',
		fetch: (client) => client.projects.get(),
	}),
});

export const useTenantProjectsQuery = (variables: {
	tenantId: string | null;
}) =>
	tenantProjectsApi.list.useQuery({
		// `skipToken` until the tenant is resolved (no cache entry without one).
		variables:
			variables.tenantId === null
				? skipToken
				: { tenantId: variables.tenantId },
	});
