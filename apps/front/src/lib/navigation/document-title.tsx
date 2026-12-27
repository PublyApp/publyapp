import { useMatches } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useEntityCrumbState } from '~/lib/navigation/entity-crumb';
import { derivePageTitle } from '~/lib/navigation/page-title';
import type {
	MatchForTitle,
	PageTitleSource,
} from '~/lib/navigation/page-title';

const Title = ({ page }: { page: string }) => {
	const { t } = useTranslation('common');
	const brand = t('seo-default-title');

	// `title` takes one string: React hoists it into <head> and keeps it in step.
	return <title>{page === brand ? brand : `${page} · ${brand}`}</title>;
};

/** The entity's name once loaded; until then, and on any failure (404, 403,
 * offline), the page's own title: never the name of another item. */
const EntityTitle = ({
	source,
}: {
	source: Extract<PageTitleSource, { kind: 'entity' }>;
}) => {
	const { t } = useTranslation('common');
	const { query, unresolvable } = useEntityCrumbState(
		source.spec,
		source.params,
	);
	const name =
		!unresolvable && query.data !== undefined
			? source.spec.select(query.data)
			: undefined;

	return <Title page={name || t(source.fallbackKey)} />;
};

/**
 * The one `<title>` of the document. A route whose own `head` sets a title
 * (the marketing home page) keeps it. `canResolveNames` is false while the
 * session is not proven, so no private request is made for a name.
 */
export const DocumentTitle = ({
	canResolveNames,
}: {
	canResolveNames: boolean;
}) => {
	const { t } = useTranslation('common');
	const matches = useMatches({
		select: (all): MatchForTitle[] =>
			all.map((match) => ({
				pathname: match.pathname,
				params: match.params as Record<string, string>,
				staticData: match.staticData,
				status: match.status,
			})),
	});
	const isNotFound = useMatches({
		select: (all) =>
			all.some((match) => match.status === 'notFound' || match._notFound),
	});
	const hasOwnHeadTitle = useMatches({
		select: (all) =>
			all.some((match) => match.meta?.some((tag) => tag && 'title' in tag)),
	});

	if (hasOwnHeadTitle) {
		return null;
	}

	const source = derivePageTitle(matches, isNotFound);
	if (source.kind === 'entity' && canResolveNames) {
		return <EntityTitle source={source} />;
	}

	return (
		<Title
			page={t(source.kind === 'entity' ? source.fallbackKey : source.labelKey)}
		/>
	);
};
