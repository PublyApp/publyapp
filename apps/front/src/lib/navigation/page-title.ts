import { deriveTrailCrumbs } from '~/lib/navigation/breadcrumbs';
import type {
	CrumbSpec,
	MatchForBreadcrumbs,
} from '~/lib/navigation/breadcrumbs';

export type MatchForTitle = MatchForBreadcrumbs & { status: string };

/** What names the page in the browser tab: a translation key, or an entity
 * whose name replaces `fallbackKey` once it has loaded. */
export type PageTitleSource =
	| { kind: 'label'; labelKey: string }
	| {
			kind: 'entity';
			spec: Extract<CrumbSpec, { kind: 'entity' }>;
			params: Record<string, string>;
			fallbackKey: string;
	  };

/**
 * The tab title comes from the data the shell already has: the last crumb of
 * the page's trail (so the title and the breadcrumb never disagree), or the
 * route's own `titleKey` on pages without a trail (login, invitation...).
 */
export const derivePageTitle = (
	matches: readonly MatchForTitle[],
	isNotFound: boolean,
): PageTitleSource => {
	if (isNotFound) {
		return { kind: 'label', labelKey: 'page-not-found' };
	}
	if (matches.some((match) => match.status === 'error')) {
		return { kind: 'label', labelKey: 'something-went-wrong' };
	}

	const titleKey = [...matches]
		.reverse()
		.find((match) => match.staticData.titleKey)?.staticData.titleKey;
	if (titleKey) {
		return { kind: 'label', labelKey: titleKey };
	}

	if (matches.every((match) => match.staticData.crumbs === 'shell')) {
		return { kind: 'label', labelKey: 'seo-default-title' };
	}

	const { crumbs, params } = deriveTrailCrumbs(matches);
	const last = crumbs[crumbs.length - 1];
	if (last?.kind === 'entity') {
		const before = crumbs
			.slice(0, -1)
			.reverse()
			.find((crumb) => crumb.kind === 'label');

		return {
			kind: 'entity',
			spec: last,
			params,
			fallbackKey:
				before?.kind === 'label' ? before.labelKey : 'seo-default-title',
		};
	}

	return {
		kind: 'label',
		labelKey: last?.kind === 'label' ? last.labelKey : 'seo-default-title',
	};
};
