import { skipToken, type QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';

import type { FindProjectsForTenantResponse } from '@org/client-ts/models/index';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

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
		// No request until the tenant is resolved.
		variables:
			variables.tenantId === null
				? skipToken
				: { tenantId: variables.tenantId },
	});

/** A post refused because its project is gone: the picker reads the list again,
 * so it no longer offers that project. Says whether that was the refusal, so the
 * form can drop the id it still holds. */
export const refreshProjectsWhenGone = async (
	failure: ApiFailure,
	queryClient: QueryClient,
	tenantId: string,
): Promise<boolean> => {
	if (
		failure.kind === 'validation' &&
		failure.translationKey === 'post-project-gone'
	) {
		await queryClient.invalidateQueries({
			queryKey: tenantProjectsApi.list.getKey({ tenantId }),
		});
		return true;
	}
	return false;
};
