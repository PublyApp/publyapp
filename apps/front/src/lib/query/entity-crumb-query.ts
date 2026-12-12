import { useQuery } from '@tanstack/react-query';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';

/** A crumb slot reads the page's own entity entry: the crumb spec carries the
 * key + fetcher of the domain's `*DetailsQueryOptions`, so a page that already
 * cached the entity paints the name instantly (#997). Generic consumer of an
 * externally supplied declaration, hence the one `useQuery` outside a domain
 * module — still inside `lib/query`. */
export const useEntityCrumbQuery = (
	{ queryKey, queryFn }: EntityCrumbQuery,
	options: { enabled: boolean },
) =>
	useQuery({
		queryKey: [...queryKey],
		queryFn,
		staleTime: 30_000,
		enabled: options.enabled,
	});
