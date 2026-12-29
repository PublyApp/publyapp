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
	blockProps: {
		current: undefined as
			| {
					onScheduleEntryChange?: (hasEntry: boolean) => void;
			  }
			| undefined,
	},
}));

vi.mock('~/lib/query/tenant-posts', () => ({
	savePost: mocks.savePost,
	invalidateTenantPosts: mocks.invalidateTenantPosts,
	readCreatedSegments: vi.fn<() => Promise<never[]>>().mockResolvedValue([]),
}));
vi.mock('~/lib/query/tenant-projects', () => ({
	refreshProjectsWhenGone: vi.fn<() => Promise<boolean>>(),
	useTenantProjectsQuery: () => ({ data: undefined, isPending: true }),
	toTenantProjectItems: () => [],
}));
vi.mock('~/lib/query/tenant-post-images', () => ({
	useAttachPostImageMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
	useRemovePostImageMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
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
		clear: vi.fn<() => void>(),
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
	mocks.selection.selectedIds = ['a', 'b'];
	mocks.invalidateTenantPosts.mockResolvedValue(undefined);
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
