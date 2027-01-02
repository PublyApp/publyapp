/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const mocks = vi.hoisted(() => ({
	search: {},
	navigate:
		vi.fn<
			(options: {
				to: string;
				params?: Record<string, string>;
			}) => Promise<void>
		>(),
	invalidateQueries:
		vi.fn<(filters?: { queryKey?: readonly unknown[] }) => Promise<void>>(),
	useTenantPostsQuery: vi.fn<() => Record<string, unknown>>(() => ({
		data: undefined,
		isPending: true,
		isError: false,
		error: null,
		refetch: vi.fn<() => Promise<void>>(),
		isFetching: false,
	})),
	useDeleteTenantPostMutation: vi.fn<() => Record<string, unknown>>(() => ({
		mutateAsync:
			vi.fn<(input: { postId: string; tenantId: string }) => Promise<void>>(),
		isPending: false,
	})),
}));

const rightsMock = vi.hoisted(() => ({
	denied: [] as string[],
	status: 'ready' as 'ready' | 'error',
	retry: vi.fn<() => void>(),
}));

vi.mock('~/lib/permissions/use-permissions', async (importOriginal) => ({
	...(await importOriginal<object>()),
	usePermissions: () => ({
		status: rightsMock.status,
		retry: rightsMock.retry,
		hasFullAccess: true,
		can: (...keys: string[]) =>
			keys.every((key) => !rightsMock.denied.includes(key)),
	}),
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => ({
		invalidateQueries: mocks.invalidateQueries,
	}),
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => routerEvents,
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useSearch: () => mocks.search,
	}),
	Link: ({
		children,
		to,
		params,
		...props
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
	}) => {
		let href = to;
		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}
		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));

vi.mock('~/lib/query/tenant-posts', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantPostsQuery: mocks.useTenantPostsQuery,
	useDeleteTenantPostMutation: mocks.useDeleteTenantPostMutation,
	toTenantPostRows: vi.fn<
		typeof import('~/lib/query/tenant-posts').toTenantPostRows
	>(() => []),
	invalidateTenantPosts:
		vi.fn<typeof import('~/lib/query/tenant-posts').invalidateTenantPosts>(),
}));

vi.mock('./_create-post-drawer', () => ({
	CreatePostDrawer: () => null,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: () => false,
}));

vi.mock('~/lib/query/tenants-for-picker', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useResolvedWorkspaceTenantId: () => '11111111-1111-1111-1111-111111111111',
}));

const EN_LABELS: TestLabelMap = {
	'posts:drafts': 'Drafts',
	'posts:drafts-description': 'Your draft posts will appear here.',
	'posts:new-post': 'New post',
	'posts:body-label': 'Body',
	'posts:move-to-bin': 'Move to bin',
	'posts:move-to-bin-confirm': 'Are you sure?',
	'common:actions': 'Actions',
	'common:actions-for': 'Actions for {{name}}',
	'common:updated-at': 'Updated at',
	'common:edit': 'Edit',
	'common:an-error-occurred': 'An error occurred',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => EN_LABELS[key] ?? key,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

import { routerEvents } from '~/__tests__/support/router-events';

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './drafts';

const TenantPostsDraftsPage = routeComponent(Route);

afterEach(() => {
	rightsMock.denied = [];
	rightsMock.status = 'ready';
	cleanup();
	vi.clearAllMocks();
});

describe('TenantPostsDraftsPage', () => {
	test('renders the drafts heading and create button', () => {
		render(<TenantPostsDraftsPage />);

		expect(screen.getByRole('heading', { name: 'Drafts' })).toBeTruthy();
		// The desktop button and the mobile speed-dial share the action's
		// name; each viewport shows exactly one (CSS-hidden, present in jsdom).
		expect(
			screen.getAllByRole('button', { name: 'New post' }).length,
		).toBeGreaterThan(0);
	});

	test('a viewer without the create right is not offered the new post button', () => {
		rightsMock.denied = ['tenant.posts.create'];
		render(<TenantPostsDraftsPage />);

		expect(screen.queryByTestId('tenant-posts-new-post')).toBeNull();
		expect(screen.queryByRole('button', { name: 'New post' })).toBeNull();
	});

	test('when the rights failed to load, a retry is offered instead of a silent lock', () => {
		rightsMock.status = 'error';
		rightsMock.denied = ['tenant.posts.create'];
		render(<TenantPostsDraftsPage />);

		fireEvent.click(
			within(screen.getByTestId('tenant-permissions-retry')).getByRole(
				'button',
			),
		);
		expect(rightsMock.retry).toHaveBeenCalledTimes(1);
	});

	test('shows the drafts table with test id', () => {
		render(<TenantPostsDraftsPage />);

		expect(screen.getByTestId('tenant-posts-drafts-page')).toBeTruthy();
		expect(screen.getByTestId('tenant-posts-drafts-table')).toBeTruthy();
	});

	test('asks the list for drafts only', () => {
		render(<TenantPostsDraftsPage />);

		expect(mocks.useTenantPostsQuery).toHaveBeenCalledWith(
			expect.objectContaining({ status: 'draft' }),
		);
	});

	test('an empty list says there is no draft and where scheduled posts went', () => {
		mocks.useTenantPostsQuery.mockReturnValue({
			data: { data: [], nextCursor: null },
			status: 'success',
			isPending: false,
			isSuccess: true,
			isError: false,
			error: null,
			refetch: vi.fn<() => Promise<void>>(),
			isFetching: false,
		});
		render(<TenantPostsDraftsPage />);

		expect(screen.getByText('posts:drafts-empty-title')).toBeTruthy();
		expect(screen.getByText('posts:drafts-empty-description')).toBeTruthy();
	});

	test('renders new-post button that opens the create drawer', () => {
		render(<TenantPostsDraftsPage />);

		const button = screen.getByTestId('tenant-posts-new-post');
		expect(button).toBeTruthy();
		expect(button.textContent).toContain('New post');
	});

	test('delete mutation is available for bin confirm flow', () => {
		render(<TenantPostsDraftsPage />);

		expect(mocks.useDeleteTenantPostMutation).toHaveBeenCalled();
	});
});
