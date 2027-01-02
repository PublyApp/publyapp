/**
 * @vitest-environment jsdom
 */
// #2172 part B2: customizing a destination that is already scheduled. The
// stored overrides load from GET rendition; an explicit Save sends PUT, "Reset
// to shared" sends DELETE (no autosave); a locked/invalid answer (409/422)
// stays inline through getFailureMessage(toApiFailure(error)).
import {
	cleanup,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import resourceEn from '~/i18n/locales/en';
import resourceFr from '~/i18n/locales/fr';
import { registerBrowserI18n } from '~/lib/i18n/browser-i18n';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { translateEnBundles } from '~/lib/testing/translate-en-bundles';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const POST_ID = 'aaaaaaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa';
const ACCOUNT_A = '01890a5d-ac96-774b-bcce-b302099a8057';
const ACCOUNT_B = '01890a5d-ac96-774b-bcce-b302099a8058';

const mocks = vi.hoisted(() => ({
	language: 'en' as 'en' | 'fr',
	rows: [] as unknown[],
	canPublish: true,
	walk: {
		isPending: false,
		error: null as Error | null,
		restart: vi.fn<() => void>(),
	},
	rendition: vi.fn<() => Record<string, unknown>>(),
	save: vi.fn<
		(input: {
			overrides: Record<string, unknown> | null;
			[key: string]: unknown;
		}) => Promise<void>
	>(),
	reset:
		vi.fn<
			(input: { tenantId: string; publicationId: string }) => Promise<void>
		>(),
}));

// The windows are tested with their own files: here only where they are mounted.
vi.mock('./_schedule-actions', () => ({
	useScheduleActions: () => ({
		handlers: { cancel: vi.fn<() => void>(), move: vi.fn<() => void>() },
		windows: <div data-testid="schedule-windows" />,
	}),
}));
vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: vi.fn<() => Promise<void>>() }),
	Link: ({ children }: { children: unknown }) => children,
}));

// The post-scoped query: `data` is the already-mapped rows list here.
vi.mock('~/lib/query/tenant-scheduled-publications', () => ({
	tenantScheduledPublicationsApi: {
		postPublications: {
			useQuery: () => ({
				data: mocks.rows,
				error: mocks.walk.error,
				isPending: mocks.walk.isPending,
				isLoading: mocks.walk.isPending,
				isFetching: false,
				isError: mocks.walk.error !== null,
				refetch: mocks.walk.restart,
			}),
		},
	},
	toScheduledPublicationRows: (data: unknown) => data ?? [],
}));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: 'ready',
		can: (key: string) => mocks.canPublish && key === 'tenant.posts.publish',
	}),
}));

vi.mock('~/lib/query/tenant-publication-renditions', async (importActual) => ({
	...(await importActual<
		typeof import('~/lib/query/tenant-publication-renditions')
	>()),
	tenantPublicationRenditionsApi: {
		rendition: { useQuery: () => mocks.rendition() },
	},
	useSavePublicationRenditionMutation: () => ({
		mutateAsync: mocks.save,
		isPending: false,
	}),
	useResetPublicationRenditionMutation: () => ({
		mutateAsync: mocks.reset,
		isPending: false,
	}),
}));

// The posts/common bundles are the real English ones; `response-message` keys
// resolve against the real bundle of the active language (a missing key falls
// back to its `defaultValue`, as i18next does).
const translate = (
	key: string,
	options?: Record<string, string | number>,
): string => {
	if (options?.ns !== 'response-message') {
		const [namespace = ''] = key.split(':');
		if (mocks.language === 'fr' && ['posts', 'common'].includes(namespace)) {
			const bundle: Record<string, string> =
				namespace === 'posts' ? resourceFr.posts : resourceFr.common;
			const text = bundle[key.slice(namespace.length + 1)] ?? key;
			return text.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
				String(options?.[name] ?? ''),
			);
		}
		return translateEnBundles(key, options);
	}
	const bundle: Record<string, string> = (
		mocks.language === 'fr' ? resourceFr : resourceEn
	)['response-message'];
	return bundle[key] ?? String(options.defaultValue ?? key);
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: translate,
		i18n: { resolvedLanguage: mocks.language, language: mocks.language },
	}),
}));

import type { ComposerImage } from './_destination-media-field';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { ScheduledRenditionsBlock } from './_scheduled-renditions-block';
import { newSegmentDraft } from './_segment-draft';
import type { SegmentDraft } from './_segment-draft';
import type { PublishSelection } from './_use-publish-selection';

const LIMITS = {
	textLimits: [{ unit: 'graphemes', max: 100 }],
	maxImages: 4,
	maxImageBytes: 1_000_000,
	acceptedImageContentTypes: ['image/png'],
};

const SELECTION = {
	targets: [
		{ id: ACCOUNT_A, label: 'Acme main', provider: 'bluesky', limits: LIMITS },
		{
			id: ACCOUNT_B,
			label: 'Second handle',
			provider: 'bluesky',
			limits: LIMITS,
		},
	],
	selectedIds: [],
	toggle: () => undefined,
	reset: () => undefined,
	clear: () => undefined,
	destinations: [],
	imageLimits: null,
} satisfies PublishSelection;

const rowOf = (
	publicationId: string,
	overrides: Partial<ScheduledPublicationRow> = {},
): ScheduledPublicationRow => ({
	id: publicationId,
	publicationId,
	postId: POST_ID,
	postBodyPreview: 'preview',
	socialAccountId: ACCOUNT_A,
	accountDisplayHandle: '@acme.example',
	accountProvider: 'bluesky',
	status: 'scheduled',
	postStatus: 'scheduled',
	publishedCount: 0,
	destinationCount: 2,
	superseded: false,
	customized: false,
	scheduledAtUtc: new Date('2026-11-02T09:30:00.000Z'),
	scheduledAtLocal: '2026-11-02T10:30:00+01:00',
	timeZone: 'Europe/Paris',
	lastError: null,
	failureCategory: null,
	failureReason: null,
	...overrides,
});

const loaded = (rendition: {
	customized: boolean;
	segments: { position: number; text: string }[];
	media: unknown;
}) =>
	mocks.rendition.mockReturnValue({
		data: { publicationId: 'pub-a', ...rendition },
		isPending: false,
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn<() => void>(),
		isFetching: false,
	});

const SEGMENTS = [newSegmentDraft('A follow-up')];

const IMAGES: ComposerImage[] = [
	{ key: 'img-1', url: null, altText: '' },
	{ key: 'img-2', url: null, altText: '' },
];

type BlockProps = {
	isPostDirty?: boolean;
	segments?: SegmentDraft[];
	images?: ComposerImage[];
};

const blockOf = ({
	isPostDirty = false,
	segments = SEGMENTS,
	images = [],
}: BlockProps) => (
	<ScheduledRenditionsBlock
		postId={POST_ID}
		tenantId={TENANT_ID}
		selection={SELECTION}
		body="The shared body"
		segments={segments}
		images={images}
		isPostDirty={isPostDirty}
	/>
);

const renderBlock = (props: BlockProps = {}) => render(blockOf(props));

const openEditor = async (user: ReturnType<typeof userEvent.setup>) => {
	await user.click(screen.getByTestId('tenant-posts-scheduled-customize'));
	return screen.getByTestId('tenant-posts-destination-panel');
};

beforeEach(() => {
	registerBrowserI18n(undefined);
	mocks.language = 'en';
	mocks.canPublish = true;
	mocks.walk.isPending = false;
	mocks.walk.error = null;
	mocks.rows = [rowOf('pub-a')];
	mocks.save.mockResolvedValue(undefined);
	mocks.reset.mockResolvedValue(undefined);
	loaded({ customized: false, segments: [], media: null });
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('ScheduledRenditionsBlock gating and load states', () => {
	test('is hidden without tenant.posts.publish (the PUT/DELETE require it)', () => {
		mocks.canPublish = false;
		const { container } = renderBlock();

		expect(container.innerHTML).toBe('');
	});

	test('a failed load shows its failure with a retry instead of hiding the block', async () => {
		const user = userEvent.setup();
		mocks.rows = [];
		mocks.walk.error = new Error('request failed');
		renderBlock();

		expect(
			screen.getByTestId('tenant-posts-scheduled-destinations-error'),
		).toBeTruthy();
		await user.click(screen.getByRole('button', { name: 'Retry' }));
		expect(mocks.walk.restart).toHaveBeenCalledTimes(1);
	});

	test('a scheduled post shows the two actions above its destinations, a failed one none', () => {
		renderBlock();
		expect(
			screen.getByTestId('tenant-schedule-actions-post-move'),
		).toBeTruthy();
		expect(
			screen.getByTestId('tenant-schedule-actions-post-cancel'),
		).toBeTruthy();
		cleanup();

		mocks.rows = [rowOf('pub-a', { status: 'failed' })];
		renderBlock();
		expect(screen.queryByTestId('tenant-posts-schedule-actions')).toBeNull();
	});

	test('the windows stay mounted when the block itself is gone, so a drawer never vanishes', () => {
		mocks.rows = [rowOf('pub-a', { status: 'in_progress' })];
		renderBlock();

		expect(
			screen.queryByTestId('tenant-posts-scheduled-destinations'),
		).toBeNull();
		expect(screen.getByTestId('schedule-windows')).toBeTruthy();
	});

	test('the title fits failed rows too, and the action never wraps', () => {
		mocks.rows = [rowOf('pub-a', { status: 'failed' })];
		renderBlock();

		expect(
			screen.getByRole('heading', { name: 'Upcoming or failed destinations' }),
		).toBeTruthy();
		expect(
			screen
				.getByTestId('tenant-posts-scheduled-customize')
				.className.includes('whitespace-nowrap'),
		).toBe(true);
		// Very narrow: the action drops under the row instead of overflowing it.
		expect(
			screen
				.getByTestId('tenant-posts-scheduled-customize')
				.className.includes('row-start-3'),
		).toBe(true);
	});

	test('a post that vanished (404) shows the failure card, not a logout and not an empty block', () => {
		mocks.rows = [];
		mocks.walk.error = Object.assign(new Error('Post not found'), {
			status: 404,
		});
		renderBlock();

		expect(
			screen.getByTestId('tenant-posts-scheduled-destinations-error'),
		).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('an expired session logs out instead of rendering', () => {
		mocks.walk.error = Object.assign(new Error('unauthorized'), {
			status: 401,
		});
		renderBlock();

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	test('shows a skeleton while the first rows are still loading', () => {
		mocks.rows = [];
		mocks.walk.isPending = true;
		renderBlock();

		expect(
			screen.getByTestId('tenant-posts-scheduled-destinations-loading'),
		).toBeTruthy();
	});
});

describe('ScheduledRenditionsBlock stored overrides survive a round trip', () => {
	test('a media override that inherits the post images is saved back without an explicit image list', async () => {
		const user = userEvent.setup();
		loaded({
			customized: true,
			segments: [],
			media: {
				assetIds: null,
				altTexts: [{ assetId: 'img-1', altText: 'Described' }],
			},
		});
		renderBlock({ images: IMAGES });
		await openEditor(user);

		await user.click(screen.getByTestId('tenant-posts-rendition-save'));

		await waitFor(() => {
			expect(mocks.save).toHaveBeenCalledTimes(1);
		});
		const overrides = mocks.save.mock.calls[0]?.[0]?.overrides;
		// Later images keep flowing, and a text-only save never rewrites the media.
		expect(overrides).toEqual({
			media: { altTexts: [{ assetId: 'img-1', altText: 'Described' }] },
		});
		expect(overrides?.media).not.toHaveProperty('assetIds');
	});

	// #2209: Kiota deserializes the API's `media: null` into an empty object.
	test.each([
		['a post with images', IMAGES],
		['a post without images (a text-only destination)', []],
	])(
		'an inheriting destination shows the images switch OFF on %s and saves no media override',
		async (_label, images) => {
			const user = userEvent.setup();
			loaded({ customized: false, segments: [], media: {} });
			renderBlock({ images });
			await openEditor(user);

			const toggle = screen.getByTestId(
				'tenant-posts-destination-media-toggle',
			);
			expect(toggle.getAttribute('aria-checked')).toBe('false');
			expect(
				screen.queryByTestId('tenant-posts-destination-media-empty'),
			).toBeNull();

			await user.click(screen.getByTestId('tenant-posts-rendition-save'));

			await waitFor(() => {
				expect(mocks.save).toHaveBeenCalledTimes(1);
			});
			expect(mocks.save.mock.calls[0]?.[0].overrides).toBeNull();
		},
	);

	test('a refetch that re-keys the shared segments keeps the stored follow-up override, and it is still sent', async () => {
		const user = userEvent.setup();
		loaded({
			customized: true,
			segments: [{ position: 1, text: 'Follow-up written for A' }],
			media: null,
		});
		const view = renderBlock();
		await openEditor(user);

		// The shared segments come back with new ids (e.g. after a refetch).
		expect(screen.queryByTestId('tenant-posts-rendition-reloaded')).toBeNull();
		view.rerender(blockOf({ segments: [newSegmentDraft('A follow-up')] }));
		expect(
			screen.getByTestId('tenant-posts-rendition-reloaded').textContent,
		).toContain('reloaded from the saved version');
		await user.click(screen.getByTestId('tenant-posts-rendition-save'));

		await waitFor(() => {
			expect(mocks.save).toHaveBeenCalledTimes(1);
		});
		expect(mocks.save.mock.calls[0]?.[0].overrides).toEqual({
			segments: [{ position: 1, text: 'Follow-up written for A' }],
		});
	});
});

describe('ScheduledRenditionsBlock', () => {
	test('renders nothing when the post has no scheduled destination', () => {
		mocks.rows = [];
		renderBlock();

		expect(
			screen.queryByTestId('tenant-posts-scheduled-destinations'),
		).toBeNull();
	});

	test("lists only this post's live destinations, with the Customized badge on a customized one", () => {
		mocks.rows = [
			rowOf('pub-a', { customized: true }),
			rowOf('pub-b', { accountDisplayHandle: '@second.example' }),
			rowOf('pub-published', { status: 'published' }),
		];
		renderBlock();

		const items = screen.getAllByTestId('tenant-posts-scheduled-destination');
		expect(items).toHaveLength(2);
		expect(items[0]?.textContent).toContain('@acme.example');
		expect(
			within(items[0] as HTMLElement).getByTestId(
				'tenant-posts-customized-badge',
			).textContent,
		).toBe('Customized');
		expect(
			within(items[1] as HTMLElement).queryByTestId(
				'tenant-posts-customized-badge',
			),
		).toBeNull();
	});

	test('Customize opens the tab with the stored overrides, turned on', async () => {
		const user = userEvent.setup();
		loaded({
			customized: true,
			segments: [{ position: 1, text: 'Follow-up written for A' }],
			media: null,
		});
		renderBlock();

		const panel = await openEditor(user);

		const fields = within(panel).getAllByTestId(
			'tenant-posts-destination-text-field',
		);
		// The body inherits; the follow-up carries the stored override.
		expect(fields[0]?.getAttribute('data-customized')).toBeNull();
		expect(fields[1]?.getAttribute('data-customized')).toBe('true');
		expect(
			(
				within(panel).getByTestId(
					'tenant-posts-destination-text',
				) as HTMLTextAreaElement
			).value,
		).toBe('Follow-up written for A');
	});

	test('Save is an explicit PUT of the customized fields only, by position', async () => {
		const user = userEvent.setup();
		renderBlock();
		const panel = await openEditor(user);

		await user.click(
			within(panel).getAllByTestId(
				'tenant-posts-destination-text-toggle',
			)[0] as HTMLElement,
		);
		const field = within(panel).getByTestId('tenant-posts-destination-text');
		await user.clear(field);
		await user.type(field, 'Body for A');
		// Typing alone saves nothing: there is no autosave.
		expect(mocks.save).not.toHaveBeenCalled();

		await user.click(screen.getByTestId('tenant-posts-rendition-save'));

		await waitFor(() => {
			expect(mocks.save).toHaveBeenCalledTimes(1);
		});
		expect(mocks.save).toHaveBeenCalledWith({
			tenantId: TENANT_ID,
			publicationId: 'pub-a',
			overrides: { segments: [{ position: 0, text: 'Body for A' }] },
		});
		expect(
			(await screen.findByTestId('tenant-posts-rendition-saved')).textContent,
		).toBe('Customization saved.');
	});

	test('Reset to shared is a DELETE and puts every field back to inheriting', async () => {
		const user = userEvent.setup();
		loaded({
			customized: true,
			segments: [{ position: 0, text: 'Stored for A' }],
			media: null,
		});
		renderBlock();
		const panel = await openEditor(user);
		expect(
			within(panel).getByTestId('tenant-posts-destination-text'),
		).toBeTruthy();

		await user.click(screen.getByTestId('tenant-posts-destination-reset'));

		await waitFor(() => {
			expect(mocks.reset).toHaveBeenCalledWith({
				tenantId: TENANT_ID,
				publicationId: 'pub-a',
			});
		});
		await waitFor(() => {
			expect(
				within(panel).queryByTestId('tenant-posts-destination-text'),
			).toBeNull();
		});
		expect(mocks.save).not.toHaveBeenCalled();
	});

	const saveFailure = async (
		user: ReturnType<typeof userEvent.setup>,
		error: unknown,
	) => {
		mocks.save.mockRejectedValue(error);
		renderBlock();
		const panel = await openEditor(user);
		await user.click(
			within(panel).getAllByTestId(
				'tenant-posts-destination-text-toggle',
			)[0] as HTMLElement,
		);
		await user.click(screen.getByTestId('tenant-posts-rendition-save'));
		return screen.findByTestId('tenant-posts-rendition-failure');
	};

	// #2209: the API's `detail` is always English; the key is what localizes.
	test.each([
		[
			'publication-rendition-locked',
			'Cette publication est déjà publiée ; son contenu ne peut plus être personnalisé',
		],
		[
			'publication-rendition-superseded',
			'Une publication plus récente a remplacé celle-ci pour ce post et ce compte ; personnalisez la plus récente',
		],
		[
			'publication-rendition-needs-review',
			'Cette publication est peut-être déjà chez le fournisseur ; son contenu ne peut pas changer avant vérification',
		],
		[
			'publication-rendition-conflict',
			'Le contenu de cette publication a été modifié en même temps ; rechargez-la et réessayez',
		],
	])(
		'a 409 %s answer is shown in French in the French UI, not as the English detail',
		async (translationKey, expected) => {
			mocks.language = 'fr';
			const failure = await saveFailure(userEvent.setup(), {
				responseStatusCode: 409,
				body: {
					status: 409,
					translationKey,
					detail: 'The English detail the API always sends',
				},
			});

			expect(failure.textContent).toBe(expected);
			expect(screen.queryByTestId('tenant-posts-rendition-saved')).toBeNull();
		},
	);

	test('a 409 locked answer says our own sentence in the English UI', async () => {
		const failure = await saveFailure(userEvent.setup(), {
			responseStatusCode: 409,
			body: {
				status: 409,
				translationKey: 'publication-rendition-locked',
				detail: 'The English detail the API always sends',
			},
		});

		expect(failure.textContent).toBe(
			'This publication is already published; its content can no longer be customized',
		);
	});

	const overrideProblem = (extra: Record<string, unknown>) => ({
		responseStatusCode: 422,
		body: {
			status: 422,
			translationKey: 'publish-rendition-invalid',
			detail: 'Acme main: Segment 1: the text is longer than 5000 characters.',
			errors: { overrides: ['Acme main: Segment 1: too long'] },
			...extra,
		},
	});
	const OVERRIDE_MEMBERS = {
		additionalData: {
			reason: 'SegmentTextTooLong',
			destination: 'Acme main',
			segmentNumber: 1,
		},
	};

	test('a 422 naming the destination and segment is rebuilt in French from its structured members', async () => {
		mocks.language = 'fr';
		const failure = await saveFailure(
			userEvent.setup(),
			overrideProblem(OVERRIDE_MEMBERS),
		);

		expect(failure.textContent).toBe(
			'Acme main : le texte personnalisé du segment 1 est trop long. Raccourcissez-le, ou revenez au texte partagé pour cette destination.',
		);
	});

	test('a 422 without structured members keeps the specific API detail in French', async () => {
		mocks.language = 'fr';
		const failure = await saveFailure(userEvent.setup(), overrideProblem({}));

		expect(failure.textContent).toBe(
			'Acme main: Segment 1: the text is longer than 5000 characters.',
		);
	});

	test('a 422 keeps the API detail in the English UI', async () => {
		const failure = await saveFailure(
			userEvent.setup(),
			overrideProblem(OVERRIDE_MEMBERS),
		);

		expect(failure.textContent).toBe(
			'Acme main: Segment 1: the text is longer than 5000 characters.',
		);
	});

	test.each([
		['en', 'unprocessable-entity'],
		['en', 'not-found'],
	] as const)(
		'in %s, a generic status key (%s) never replaces a specific detail',
		async (language, translationKey) => {
			mocks.language = language;
			const failure = await saveFailure(userEvent.setup(), {
				responseStatusCode: 422,
				body: {
					status: 422,
					translationKey,
					detail: 'The scheduled time is in the past.',
				},
			});

			expect(failure.textContent).toBe('The scheduled time is in the past.');
		},
	);

	test.each([
		'unprocessable-entity',
		'not-found',
		'a-key-the-bundle-does-not-have',
	])(
		'in French, the key %s says an error occurred, never the API English',
		async (translationKey) => {
			mocks.language = 'fr';
			const french = createInstance();
			void french.init({
				lng: 'fr',
				defaultNS: 'common',
				ns: ['common', 'response-message'],
				resources: {
					fr: {
						common: resourceFr.common,
						'response-message': resourceFr['response-message'],
					},
				},
				initAsync: false,
			});
			registerBrowserI18n(french);
			const failure = await saveFailure(userEvent.setup(), {
				responseStatusCode: 409,
				body: {
					status: 409,
					translationKey,
					detail: 'Plain words from the API',
				},
			});

			expect(failure.textContent).toBe("Une erreur s'est produite");
		},
	);

	test('an answer whose key has no translation keeps the API detail in English', async () => {
		mocks.language = 'en';
		const failure = await saveFailure(userEvent.setup(), {
			responseStatusCode: 409,
			body: {
				status: 409,
				translationKey: 'a-key-the-bundle-does-not-have',
				detail: 'Plain words from the API',
			},
		});

		expect(failure.textContent).toBe('Plain words from the API');
	});

	test("a customized text over this destination's limit blocks Save and names the destination", async () => {
		const user = userEvent.setup();
		renderBlock();
		const panel = await openEditor(user);
		await user.click(
			within(panel).getAllByTestId(
				'tenant-posts-destination-text-toggle',
			)[0] as HTMLElement,
		);

		const field = within(panel).getByTestId('tenant-posts-destination-text');
		await user.clear(field);
		await user.type(field, 'x'.repeat(101));

		expect(
			screen.getByTestId('tenant-posts-override-problem').textContent,
		).toContain('@acme.example');
		expect(
			(screen.getByTestId('tenant-posts-rendition-save') as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});

	test('Save waits for unsaved changes to the shared post', async () => {
		const user = userEvent.setup();
		renderBlock({ isPostDirty: true });
		await openEditor(user);

		expect(
			screen.getByTestId('tenant-posts-rendition-save-post-first'),
		).toBeTruthy();
		expect(
			(screen.getByTestId('tenant-posts-rendition-save') as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});

	test('a rendition that cannot be loaded shows its failure in place of the form', async () => {
		const user = userEvent.setup();
		mocks.rendition.mockReturnValue({
			data: undefined,
			isPending: false,
			isLoading: false,
			isError: true,
			error: {
				responseStatusCode: 404,
				body: { status: 404, detail: 'Publication not found' },
			},
			refetch: vi.fn<() => void>(),
			isFetching: false,
		});
		renderBlock();

		await user.click(screen.getByTestId('tenant-posts-scheduled-customize'));

		expect(
			screen.getByTestId('tenant-posts-rendition-error').textContent,
		).toContain('Publication not found');
		expect(screen.queryByTestId('tenant-posts-destination-panel')).toBeNull();
	});
});
