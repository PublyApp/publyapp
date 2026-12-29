/**
 * @vitest-environment jsdom
 *
 * The create post drawer asks before typed text, a chosen image, a profile
 * choice, a customized text or a picked date is lost, on every way out; it
 * asks nothing for an untouched drawer, after a save, or while a request is in
 * flight. The real router, form, drawer and guard run; the data hooks are
 * stubbed.
 */
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	useRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import type { invalidateTenantPosts, savePost } from '~/lib/query/tenant-posts';
import { buildTenantPostDetails } from '~/test-helpers/tenant-post-details';

const mocks = vi.hoisted(() => ({
	savePost: vi.fn<typeof savePost>(),
	invalidateTenantPosts: vi.fn<typeof invalidateTenantPosts>(),
	selection: {
		targets: [{ id: 'a' }, { id: 'b' }] as { id: string }[],
		selectedIds: ['a', 'b'] as string[],
	},
	attach: vi.fn<() => Promise<{ id: string }>>(),
	remove: vi.fn<() => Promise<void>>(),
	readCreatedSegments: vi.fn<() => Promise<never[]>>(),
	selectionClear: vi.fn<() => void>(),
	projectGone: vi.fn<() => Promise<boolean>>(),
	toastTranslated: vi.fn<(...args: unknown[]) => void>(),
	blockProps: {
		current: undefined as
			| {
					onScheduleEntryChange?: (hasEntry: boolean) => void;
					onSendingChange?: (isSending: boolean) => void;
					onBeforePublish?: () => Promise<{ postId: string } | null>;
			  }
			| undefined,
	},
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastTranslated: mocks.toastTranslated,
}));

vi.mock('~/lib/query/tenant-posts', () => ({
	savePost: mocks.savePost,
	invalidateTenantPosts: mocks.invalidateTenantPosts,
	readCreatedSegments: mocks.readCreatedSegments,
}));
vi.mock('~/lib/query/tenant-projects', () => ({
	refreshProjectsWhenGone: mocks.projectGone,
	useTenantProjectsQuery: () => ({ data: undefined, isPending: true }),
	toTenantProjectItems: () => [],
}));
vi.mock('~/lib/query/tenant-post-images', () => ({
	useAttachPostImageMutation: () => ({
		mutateAsync: mocks.attach,
		isPending: false,
	}),
	useRemovePostImageMutation: () => ({
		mutateAsync: mocks.remove,
		isPending: false,
	}),
	useReorderPostImagesMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
	useUpdatePostImageAltMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
	useInvalidatePostImageCaches: () => vi.fn<() => void>(),
}));
vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => ({ invalidateQueries: vi.fn<() => void>() }),
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));
vi.mock('./_publish-on-block', () => ({
	PublishOnBlock: (props: {
		onScheduleEntryChange?: (hasEntry: boolean) => void;
		onSendingChange?: (isSending: boolean) => void;
		onBeforePublish?: () => Promise<{ postId: string } | null>;
	}) => {
		mocks.blockProps.current = props;
		return null;
	},
}));
vi.mock('./_composer-destinations', () => ({
	ComposerDestinations: () => null,
}));
vi.mock('./_composer-thread-preview', () => ({
	ComposerThreadPreview: () => null,
}));
vi.mock('./_use-publish-selection', () => ({
	usePublishSelection: () => ({
		...mocks.selection,
		toggle: vi.fn<() => void>(),
		clear: mocks.selectionClear,
		reset: vi.fn<() => void>(),
		destinations: [],
		imageLimits: null,
	}),
}));

import { CreatePostDrawer } from './_create-post-drawer';

const PNG = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png', {
	type: 'image/png',
});

const Page = ({ onClosed }: { onClosed: () => void }) => {
	const [open, setOpen] = useState(true);
	const { history } = useRouter();
	return (
		<div>
			<button type="button" onClick={() => setOpen(true)}>
				reopen
			</button>
			<button type="button" onClick={() => history.push('/elsewhere')}>
				menu link
			</button>
			<CreatePostDrawer
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) {
						onClosed();
					}
				}}
				tenantId="tenant-1"
			/>
		</div>
	);
};

const setup = async () => {
	const onClosed = vi.fn<() => void>();
	const root = createRootRoute({
		component: () => <Outlet />,
		staticData: { crumbs: 'shell' },
	});
	const index = createRoute({
		getParentRoute: () => root,
		path: '/',
		staticData: { crumbs: 'shell' },
		component: () => <Page onClosed={onClosed} />,
	});
	const elsewhere = createRoute({
		getParentRoute: () => root,
		path: '/elsewhere',
		staticData: { crumbs: 'shell' },
		component: () => <p>elsewhere page</p>,
	});
	const history = createMemoryHistory({ initialEntries: ['/'] });
	const router = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree: root.addChildren([index, elsewhere]),
			history,
		}),
	);
	render(<RouterProvider router={router} />);
	await screen.findByTestId('tenant-posts-create-body');
	return { onClosed, router };
};

const type = (text: string) =>
	fireEvent.change(screen.getByTestId('tenant-posts-create-body'), {
		target: { value: text },
	});
const question = () => screen.queryByText('unsaved-changes-dialog-title');
const body = () =>
	(screen.getByTestId('tenant-posts-create-body') as HTMLTextAreaElement).value;

beforeEach(() => {
	mocks.attach.mockResolvedValue({ id: 'asset-1' });
	mocks.selection.selectedIds = ['a', 'b'];
	mocks.invalidateTenantPosts.mockResolvedValue(undefined);
	mocks.remove.mockResolvedValue(undefined);
	mocks.readCreatedSegments.mockResolvedValue([]);
	mocks.projectGone.mockResolvedValue(false);
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	mocks.savePost.mockReset();
});

describe('closing the create post drawer', () => {
	test.each([
		['Cancel', () => userEvent.click(screen.getByText('common:cancel'))],
		['the cross', () => userEvent.click(screen.getByLabelText('close'))],
		['Escape', () => userEvent.keyboard('{Escape}')],
	])(
		'%s asks when text was typed; Stay keeps it, Leave drops it',
		async (_, close) => {
			const { onClosed } = await setup();
			type('hello');

			await close();

			expect(
				await screen.findByText('unsaved-changes-dialog-title'),
			).toBeTruthy();
			expect(onClosed).not.toHaveBeenCalled();
			await userEvent.click(screen.getByText('stay'));
			await waitFor(() => expect(question()).toBeNull());
			expect(body()).toBe('hello');

			await close();
			await userEvent.click(await screen.findByText('leave'));
			await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
			await userEvent.click(screen.getByText('reopen'));
			expect(body()).toBe('');
		},
	);

	test('Cancel on an untouched drawer, or one put back as it was, asks nothing', async () => {
		const { onClosed } = await setup();
		type('hello');
		type('');

		await userEvent.click(screen.getByText('common:cancel'));

		expect(question()).toBeNull();
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
	});

	test('a chosen image alone is a change', async () => {
		await setup();
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);

		await userEvent.click(screen.getByText('common:cancel'));

		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
	});

	test('a profile choice that differs from the default is a change', async () => {
		mocks.selection.selectedIds = ['a'];
		await setup();

		await userEvent.click(screen.getByText('common:cancel'));

		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
	});

	test('a picked date is a change, and clearing it puts things back', async () => {
		await setup();
		act(() => mocks.blockProps.current?.onScheduleEntryChange?.(true));
		await userEvent.click(screen.getByText('common:cancel'));
		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
		await userEvent.click(screen.getByText('stay'));

		act(() => mocks.blockProps.current?.onScheduleEntryChange?.(false));
		await userEvent.click(screen.getByText('common:cancel'));

		await waitFor(() => expect(question()).toBeNull());
	});

	test('a save that went through closes without a question', async () => {
		mocks.savePost.mockResolvedValue(buildTenantPostDetails());
		const { onClosed } = await setup();
		type('hello');

		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
		expect(question()).toBeNull();
	});

	test('closing while a save is in flight asks nothing', async () => {
		mocks.savePost.mockImplementation(() => new Promise(() => undefined));
		const { onClosed } = await setup();
		type('hello');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() =>
			expect(
				(screen.getByTestId('tenant-posts-create-save') as HTMLButtonElement)
					.disabled,
			).toBe(true),
		);

		await userEvent.click(screen.getByText('common:cancel'));

		expect(question()).toBeNull();
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
	});
});

describe('leaving the page with the create post drawer open', () => {
	test('a menu link asks; Stay keeps the text, Leave goes there in one step', async () => {
		const { router } = await setup();
		type('hello');

		await userEvent.click(screen.getByText('menu link'));
		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
		await userEvent.click(screen.getByText('stay'));
		await waitFor(() => expect(question()).toBeNull());
		expect(body()).toBe('hello');
		expect(router.state.location.pathname).toBe('/');

		await userEvent.click(screen.getByText('menu link'));
		await userEvent.click(await screen.findByText('leave-page'));
		await waitFor(() =>
			expect(router.state.location.pathname).toBe('/elsewhere'),
		);
	});

	test('an untouched drawer lets a menu link through', async () => {
		const { router } = await setup();

		await userEvent.click(screen.getByText('menu link'));

		await waitFor(() =>
			expect(router.state.location.pathname).toBe('/elsewhere'),
		);
		expect(question()).toBeNull();
	});
});

const cancelAndLeave = async () => {
	await userEvent.click(screen.getByText('common:cancel'));
	await userEvent.click(await screen.findByText('leave'));
};

/** Runs the publish preparation. The form reports its validity only once it
 * is read (the first read subscribes), so the first call may answer null. */
const prepareOnce = async () => {
	for (let attempt = 0; attempt < 2; attempt += 1) {
		let prepared: { postId: string } | null | undefined;
		// eslint-disable-next-line no-await-in-loop -- the second call needs the first one's render
		await act(async () => {
			prepared = await mocks.blockProps.current?.onBeforePublish?.();
		});
		if (prepared) {
			return;
		}
	}
};

const savedDraft = (body: string, id = 'post-1') =>
	buildTenantPostDetails({ id, body });

describe('what the guard reads and what Leave drops', () => {
	test('a publish or schedule being sent asks nothing, even with a profile unchecked', async () => {
		mocks.selection.selectedIds = ['a'];
		const { onClosed } = await setup();
		type('hello');
		act(() => mocks.blockProps.current?.onSendingChange?.(true));

		await userEvent.click(screen.getByText('common:cancel'));

		expect(question()).toBeNull();
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
	});

	test('Leave after a publish that failed drops the saved text too, and the next save is a new draft', async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		await setup();
		type('hello');
		await prepareOnce();
		type('hello again');

		await cancelAndLeave();
		await userEvent.click(screen.getByText('reopen'));

		expect(body()).toBe('');
		type('another post');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(2));
		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBeUndefined();
	});

	test('closing during a save drops the date flag: the reopened empty drawer asks nothing', async () => {
		mocks.savePost.mockImplementation(() => new Promise(() => undefined));
		const { onClosed } = await setup();
		type('hello');
		act(() => mocks.blockProps.current?.onScheduleEntryChange?.(true));
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
		await userEvent.click(screen.getByText('reopen'));
		expect(body()).toBe('');

		await userEvent.click(screen.getByText('common:cancel'));

		expect(question()).toBeNull();
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(2));
	});

	test('an alt text edited after the images went across is a change', async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		await setup();
		type('hello');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);
		await prepareOnce();
		fireEvent.change(screen.getByTestId('tenant-posts-create-image-alt'), {
			target: { value: 'A new description' },
		});

		await userEvent.click(screen.getByText('common:cancel'));

		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
	});

	test('once the images went across and nothing changed, closing asks nothing', async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		await setup();
		type('hello');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);
		await prepareOnce();

		await userEvent.click(screen.getByText('common:cancel'));

		expect(question()).toBeNull();
	});
});

describe('a request the person left behind', () => {
	test('a save that fails after the close says so once, and a save that fails while open does not toast', async () => {
		let fail: (error: unknown) => void = () => undefined;
		mocks.savePost.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				}),
		);
		await setup();
		type('hello');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			fail(new Error('boom'));
		});

		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
		expect(mocks.toastTranslated).toHaveBeenCalledWith(
			'error',
			'posts:post-not-saved-after-leaving',
			'posts',
			{},
		);
	});

	test('a save that fails with the drawer still open is shown in the drawer, not as a toast', async () => {
		mocks.savePost.mockRejectedValueOnce(new Error('boom'));
		await setup();
		type('hello');

		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() =>
			expect(screen.getAllByRole('alert').length).toBeGreaterThan(0),
		);
		expect(mocks.toastTranslated).not.toHaveBeenCalled();
	});

	test('a draft that lands after the close is not the one the next post is saved onto', async () => {
		let land: (post: ReturnType<typeof savedDraft>) => void = () => undefined;
		mocks.savePost.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					land = resolve;
				}),
		);
		mocks.savePost.mockResolvedValue(savedDraft('second', 'post-2'));
		await setup();
		type('first');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		await act(async () => {
			land(savedDraft('first', 'post-1'));
		});
		await userEvent.click(screen.getByText('reopen'));
		type('second');

		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(2));
		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBeUndefined();
	});
});

describe('Discard in the image failure panel', () => {
	const failTheImage = async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		mocks.attach.mockRejectedValue({
			status: 413,
			body: {
				status: 413,
				title: 'Image too large',
				detail: 'The image exceeds the 2 MB limit.',
				translationKey: 'post-image-too-large',
			},
		});
		const { onClosed } = await setup();
		type('hello');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await screen.findByTestId('tenant-posts-create-image-handoff');
		return onClosed;
	};

	test('closes at once when nothing changed since the draft was saved', async () => {
		const onClosed = await failTheImage();

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-discard'),
		);

		expect(question()).toBeNull();
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
	});

	test('asks when the text was edited since, and Stay keeps the edit', async () => {
		const onClosed = await failTheImage();
		type('hello and more');

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-discard'),
		);

		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
		expect(onClosed).not.toHaveBeenCalled();
		await userEvent.click(screen.getByText('stay'));
		expect(body()).toBe('hello and more');
	});
});

/** A save that stays on the wire until the test answers it. */
const slowSave = () => {
	const answer = {
		land: (_post: ReturnType<typeof savedDraft>) => undefined as void,
		fail: (_error: unknown) => undefined as void,
	};
	mocks.savePost.mockImplementationOnce(
		() =>
			new Promise((resolve, reject) => {
				answer.land = resolve;
				answer.fail = reject;
			}),
	);
	return answer;
};

describe('a late answer of a closed session never reaches the next post', () => {
	/** Post A is saved and left at once; post B is typed in the reopened drawer. */
	const startTwoPosts = async () => {
		const first = slowSave();
		const page = await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		await waitFor(() => expect(page.onClosed).toHaveBeenCalledTimes(1));
		await userEvent.click(screen.getByText('reopen'));
		type('post B');
		return { first, ...page };
	};

	test.each([
		[
			'saved',
			(first: ReturnType<typeof slowSave>) =>
				first.land(savedDraft('post A', 'post-a')),
		],
		[
			'refused',
			(first: ReturnType<typeof slowSave>) => first.fail(new Error('boom')),
		],
		[
			'refused because the project is gone',
			(first: ReturnType<typeof slowSave>) => {
				mocks.projectGone.mockResolvedValue(true);
				first.fail(new Error('project gone'));
			},
		],
	])(
		'A %s after the close: B is intact and still asks before it is lost',
		async (_, answerA) => {
			const { first, onClosed } = await startTwoPosts();

			await act(async () => {
				answerA(first);
			});

			expect(body()).toBe('post B');
			expect(onClosed).toHaveBeenCalledTimes(1);
			expect(mocks.selectionClear).not.toHaveBeenCalled();
			await userEvent.click(screen.getByText('common:cancel'));
			expect(
				await screen.findByText('unsaved-changes-dialog-title'),
			).toBeTruthy();
		},
	);

	test('A saved after the close: B is saved as its own draft', async () => {
		const { first } = await startTwoPosts();
		mocks.savePost.mockResolvedValue(savedDraft('post B', 'post-b'));
		await act(async () => {
			first.land(savedDraft('post A', 'post-a'));
		});

		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(2));
		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBeUndefined();
	});

	test('the list refresh of A ending late does not close B', async () => {
		let refreshed: () => void = () => undefined;
		mocks.invalidateTenantPosts.mockImplementation(
			() =>
				new Promise<undefined>((resolve) => {
					refreshed = () => resolve(undefined);
				}),
		);
		mocks.savePost.mockResolvedValueOnce(savedDraft('post A', 'post-a'));
		const { onClosed } = await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
		await userEvent.click(screen.getByText('reopen'));
		type('post B');

		await act(async () => {
			refreshed();
		});

		expect(onClosed).toHaveBeenCalledTimes(1);
		expect(body()).toBe('post B');
	});
});

describe('the drawer closes as soon as the save landed', () => {
	test('without waiting for the list to refresh', async () => {
		mocks.invalidateTenantPosts.mockImplementation(
			() => new Promise(() => undefined),
		);
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		const { onClosed } = await setup();
		type('hello');

		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
	});
});

describe('a first save that fails after the close', () => {
	test('the text comes back when the drawer is reopened, and counts as a change', async () => {
		const first = slowSave();
		const { onClosed } = await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
		await act(async () => {
			first.fail(new Error('boom'));
		});

		await userEvent.click(screen.getByText('reopen'));

		expect(body()).toBe('post A');
		await userEvent.click(screen.getByText('common:cancel'));
		expect(
			await screen.findByText('unsaved-changes-dialog-title'),
		).toBeTruthy();
	});

	test('what was typed since is kept instead', async () => {
		const first = slowSave();
		const { onClosed } = await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
		await userEvent.click(screen.getByText('reopen'));
		type('post B');

		await act(async () => {
			first.fail(new Error('boom'));
		});

		expect(body()).toBe('post B');
	});
});

describe('images that did not go across because the person left', () => {
	const IMAGES_KEY = 'posts:post-saved-without-images-after-leaving';
	const uploadAndSave = async () => {
		await setup();
		type('hello');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
	};

	test('a save that lands after the close, with images still to send, says the draft has none', async () => {
		const first = slowSave();
		await uploadAndSave();
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			first.land(savedDraft('hello'));
		});

		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
		expect(mocks.toastTranslated).toHaveBeenCalledWith(
			'error',
			IMAGES_KEY,
			'posts',
			{},
		);
		expect(mocks.attach).not.toHaveBeenCalled();
	});

	test('an upload that fails after the close says the same, once', async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		let fail: (error: unknown) => void = () => undefined;
		mocks.attach.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				}),
		);
		await uploadAndSave();
		await waitFor(() => expect(mocks.attach).toHaveBeenCalledTimes(1));
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			fail(new Error('too big'));
		});

		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
		expect(mocks.toastTranslated).toHaveBeenCalledWith(
			'error',
			IMAGES_KEY,
			'posts',
			{},
		);
	});

	test('a save that fails after the close says the post is not saved, not that images are missing', async () => {
		const first = slowSave();
		await uploadAndSave();
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			first.fail(new Error('boom'));
		});

		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
		expect(mocks.toastTranslated).toHaveBeenCalledWith(
			'error',
			'posts:post-not-saved-after-leaving',
			'posts',
			{},
		);
	});
});

describe('"not saved" only when the save failed', () => {
	test('a draft that landed, whose follow-up ids could not be read, says nothing after the close', async () => {
		let failRead: (error: unknown) => void = () => undefined;
		mocks.readCreatedSegments.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					failRead = reject;
				}),
		);
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		await setup();
		type('hello');
		await userEvent.click(screen.getByTestId('tenant-posts-segment-add'));
		fireEvent.change(screen.getByTestId('tenant-posts-segment-body'), {
			target: { value: 'and a follow-up' },
		});
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() => expect(mocks.readCreatedSegments).toHaveBeenCalled());
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			failRead(new Error('read'));
		});

		expect(mocks.toastTranslated).not.toHaveBeenCalled();
	});
});

describe('retry after an image failure', () => {
	test('Try again, Stay, then Save uploads the image once', async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		mocks.attach
			.mockRejectedValueOnce(new Error('network'))
			.mockResolvedValue({ id: 'asset-1' });
		await setup();
		type('hello');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await screen.findByTestId('tenant-posts-create-image-handoff');
		type('hello and more');

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);
		await userEvent.click(await screen.findByText('stay'));
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(2));
		expect(mocks.attach).toHaveBeenCalledTimes(2);
	});
});

describe('images sent and then taken out', () => {
	test('once the removal went across, closing asks nothing', async () => {
		mocks.savePost.mockResolvedValue(savedDraft('hello'));
		await setup();
		type('hello');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			PNG,
		);
		await prepareOnce();
		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-remove'),
		);
		await prepareOnce();
		await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1));

		await userEvent.click(screen.getByText('common:cancel'));

		expect(question()).toBeNull();
	});
});

describe('a late answer: record its own id, refresh the lists, say one thing, refill a closed empty drawer', () => {
	const IMAGES_KEY = 'posts:post-saved-without-images-after-leaving';

	test('A fails while B is open with only a follow-up: B keeps its follow-up and nothing of A is put back', async () => {
		const first = slowSave();
		await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		await userEvent.click(screen.getByText('reopen'));
		await userEvent.click(screen.getByTestId('tenant-posts-segment-add'));
		fireEvent.change(screen.getByTestId('tenant-posts-segment-body'), {
			target: { value: 'B follow-up' },
		});

		await act(async () => {
			first.fail(new Error('boom'));
		});

		expect(body()).toBe('');
		expect(
			(screen.getByTestId('tenant-posts-segment-body') as HTMLTextAreaElement)
				.value,
		).toBe('B follow-up');
		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
	});

	test('a gone project, closed during the re-read of the projects: A is told and put back, B is not touched', async () => {
		let answerProjects: (gone: boolean) => void = () => undefined;
		mocks.projectGone.mockImplementation(
			() =>
				new Promise<boolean>((resolve) => {
					answerProjects = resolve;
				}),
		);
		mocks.savePost.mockRejectedValueOnce(new Error('project gone'));
		const { onClosed } = await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() => expect(mocks.projectGone).toHaveBeenCalledTimes(1));
		await userEvent.click(screen.getByText('common:cancel'));
		await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));

		await act(async () => {
			answerProjects(true);
		});

		expect(mocks.selectionClear).not.toHaveBeenCalled();
		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
		await userEvent.click(screen.getByText('reopen'));
		expect(body()).toBe('post A');
	});

	test('a save that timed out and then lands while the drawer is still open is the draft the next save updates', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			const first = slowSave();
			mocks.savePost.mockResolvedValue(savedDraft('post A', 'post-a'));
			await setup();
			type('post A');
			await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
			await act(async () => {
				vi.advanceTimersByTime(46_000);
			});
			await waitFor(() =>
				expect(screen.getAllByRole('alert').length).toBeGreaterThan(0),
			);
			await act(async () => {
				first.land(savedDraft('post A', 'post-a'));
			});

			await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

			await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(2));
			expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-a');
		} finally {
			vi.useRealTimers();
		}
	});

	test('a draft that lands after the close refreshes the lists, since it is "in your drafts"', async () => {
		const first = slowSave();
		await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));
		mocks.invalidateTenantPosts.mockClear();

		await act(async () => {
			first.land(savedDraft('post A', 'post-a'));
		});

		expect(mocks.invalidateTenantPosts).toHaveBeenCalledTimes(1);
	});

	test('the image of a follow-up that was removed does not make the draft "without its images"', async () => {
		const first = slowSave();
		await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-segment-add'));
		await userEvent.upload(
			screen.getAllByTestId(
				'tenant-posts-create-image-input',
			)[0] as HTMLElement,
			PNG,
		);
		await userEvent.click(screen.getByTestId('tenant-posts-segment-remove'));
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			first.land(savedDraft('post A', 'post-a'));
		});

		expect(mocks.toastTranslated).not.toHaveBeenCalledWith(
			'error',
			IMAGES_KEY,
			'posts',
			{},
		);
	});

	test('a close during the read of the follow-up ids, with an image still to send, says so once', async () => {
		let read: (ids: never[]) => void = () => undefined;
		mocks.readCreatedSegments.mockImplementationOnce(
			() =>
				new Promise<never[]>((resolve) => {
					read = resolve;
				}),
		);
		mocks.savePost.mockResolvedValue(savedDraft('post A', 'post-a'));
		await setup();
		type('post A');
		await userEvent.click(screen.getByTestId('tenant-posts-segment-add'));
		fireEvent.change(screen.getByTestId('tenant-posts-segment-body'), {
			target: { value: 'follow-up' },
		});
		await userEvent.upload(
			screen.getAllByTestId(
				'tenant-posts-create-image-input',
			)[0] as HTMLElement,
			PNG,
		);
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() => expect(mocks.readCreatedSegments).toHaveBeenCalled());
		await userEvent.click(screen.getByText('common:cancel'));

		await act(async () => {
			read([]);
		});

		expect(mocks.toastTranslated).toHaveBeenCalledTimes(1);
		expect(mocks.toastTranslated).toHaveBeenCalledWith(
			'error',
			IMAGES_KEY,
			'posts',
			{},
		);
	});
});
