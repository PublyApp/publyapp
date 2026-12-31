/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { renderRouteComponent } from '~/__tests__/support/render-route';

const mocks = vi.hoisted(() => ({
	detailsQuery: {
		data: {
			id: 'user-1',
			email: 'user@example.test',
			firstName: 'Mara',
			lastName: 'Okonkwo',
		},
		isSuccess: true,
		isPending: false,
		isError: false,
		error: null,
		refetch: () => undefined,
	},
	shouldBlock: undefined as (() => boolean) | undefined,
	beforeUnload: undefined as (() => boolean) | undefined,
	mutateAsync: vi.fn<() => Promise<Record<string, never>>>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useParams: () => ({ userId: 'user-1' }),
	}),
	useBlocker: (opts: {
		shouldBlockFn: () => boolean;
		enableBeforeUnload?: () => boolean;
	}) => {
		mocks.shouldBlock = opts.shouldBlockFn;
		mocks.beforeUnload = opts.enableBeforeUnload;
		return { status: 'idle' };
	},
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('./_details-shell', () => ({
	TenantUserDetailsShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./_preload-spec', () => ({
	globalTenantUserQueries: () => ({ details: { variables: {} } }),
}));
vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS.full),
			isReady: true,
		}),
	};
});
vi.mock('~/lib/query/route-preload', () => ({
	preloadRouteQueries: vi.fn<() => void>(),
}));
vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => void>(),
	toastLocalMutationResult: {
		success: vi.fn<() => void>(),
		error: vi.fn<() => void>(),
	},
}));
vi.mock('~/lib/query/staff-global-tenant-users', () => ({
	invalidateGlobalTenantUsers: vi.fn<() => Promise<void>>(),
	toGlobalTenantUserDetails: (data: unknown) => data,
	useGlobalTenantUserDetailsQuery: () => mocks.detailsQuery,
	useUpdateGlobalTenantUserIdentityMutation: () => ({
		mutateAsync: mocks.mutateAsync,
		isPending: false,
	}),
}));

import { Route } from './$userId-general';

// The page's own guard: the in-app dialog and the browser prompt answer from
// one predicate, and it follows the saved values.
const guards = () => {
	const blocks = mocks.shouldBlock?.();
	expect(mocks.beforeUnload?.()).toBe(blocks);
	return blocks;
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('tenant user identity page leave guard', () => {
	test('asks for typed text only: not untouched, not erased, not saved, asked again when typed after a save', async () => {
		mocks.mutateAsync.mockResolvedValue({});
		renderRouteComponent(Route);
		const first = () => screen.getByLabelText('firstname') as HTMLInputElement;

		await waitFor(() => expect(first().value).toBe('Mara'));
		expect(guards()).toBe(false);

		fireEvent.change(first(), { target: { value: 'Mara Edited' } });
		expect(guards()).toBe(true);

		fireEvent.change(first(), { target: { value: 'Mara' } });
		expect(guards()).toBe(false);

		fireEvent.change(first(), { target: { value: 'Mara Edited' } });
		fireEvent.submit(first().closest('form')!);
		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		await waitFor(() => expect(guards()).toBe(false));

		fireEvent.change(first(), { target: { value: 'Mara Again' } });
		expect(guards()).toBe(true);
	});
});
