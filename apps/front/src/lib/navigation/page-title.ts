import { deriveTrailCrumbs } from '~/lib/navigation/breadcrumbs';
import type {
	CrumbSpec,
	MatchForBreadcrumbs,
} from '~/lib/navigation/breadcrumbs';

export type MatchForTitle = MatchForBreadcrumbs & { status: string };

/** What names the page in the browser tab: a translation key, or the nearest
 * item of the trail, whose name is added once it has loaded. `labelKey` is the
 * page's own label after the item ("Users" in "Users · Acme"); without it the
 * item itself is the page. `fallbackKey` is the title until the name is known. */
export type PageTitleSource =
	| { kind: 'label'; labelKey: string }
	| {
			kind: 'entity';
			spec: Extract<CrumbSpec, { kind: 'entity' }>;
			params: Record<string, string>;
			labelKey?: string;
			fallbackKey: string;
	  };

type Translate = (key: string) => string;

/** « Page · Item · PublyApp », or « Page · PublyApp » while the name is
 * unknown; the brand alone is never doubled. */
export const composeTitle = (
	source: PageTitleSource,
	t: Translate,
	name?: string,
): string => {
	const brand = t('seo-default-title');
	let page: string;
	if (source.kind === 'label') {
		page = t(source.labelKey);
	} else if (name) {
		page = source.labelKey ? `${t(source.labelKey)} · ${name}` : name;
	} else {
		page = t(source.fallbackKey);
	}

	return page === brand ? brand : `${page} · ${brand}`;
};

/**
 * The tab title comes from the data the shell already has: the trail of the
 * page (so the title and the breadcrumb never disagree), or the route's own
 * `titleKey` on pages without a trail (login, invitation...). Only the deepest
 * route's `titleKey` counts, so a parent's key never names its children.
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

	const titleKey = matches[matches.length - 1]?.staticData.titleKey;
	if (titleKey) {
		return { kind: 'label', labelKey: titleKey };
	}

	if (matches.every((match) => match.staticData.crumbs === 'shell')) {
		return { kind: 'label', labelKey: 'seo-default-title' };
	}

	const { crumbs, params } = deriveTrailCrumbs(matches);
	const last = crumbs[crumbs.length - 1];
	const lastLabel = last?.kind === 'label' ? last.labelKey : undefined;
	const items = crumbs.filter((crumb) => crumb.kind === 'entity');
	const nearest = items[items.length - 1];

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
	if (nearest && lastLabel) {
		return {
			kind: 'entity',
			spec: nearest,
			params,
			labelKey: lastLabel,
			fallbackKey: lastLabel,
		};
	}

	return { kind: 'label', labelKey: lastLabel ?? 'seo-default-title' };
};
