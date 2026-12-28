import { useMatches } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useEntityCrumbState } from '~/lib/navigation/entity-crumb';
import { composeTitle, derivePageTitle } from '~/lib/navigation/page-title';
import type {
	MatchForTitle,
	PageTitleSource,
} from '~/lib/navigation/page-title';

/** `title` takes one string: React hoists it into <head> and keeps it in step. */
const Title = ({ text }: { text: string }) => <title>{text}</title>;

/** The nearest item's name once loaded; until then, and when the item is
 * refused (403, 404), the page's own title: never the name of another item, and
 * a passing network or server error keeps the name the page still shows. */
const EntityTitle = ({
	source,
}: {
	source: Extract<PageTitleSource, { kind: 'entity' }>;
}) => {
	const { t } = useTranslation('common');
	const { query, unresolvable, refusal } = useEntityCrumbState(
		source.spec,
		source.params,
	);
	if (refusal === 404) {
		return (
			<Title
				text={composeTitle({ kind: 'label', labelKey: 'page-not-found' }, t)}
			/>
		);
	}
	const name =
		!unresolvable && query.data !== undefined
			? source.spec.select(query.data)
			: undefined;

	return <Title text={composeTitle(source, t, name)} />;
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

	return <Title text={composeTitle(source, t)} />;
};
