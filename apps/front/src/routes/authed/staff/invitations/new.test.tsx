import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
/**
 * @vitest-environment jsdom
 */
import {
	createElement,
	type ChangeEvent,
	type SubmitEventHandler,
	type ReactNode,
} from 'react';
import { Controller, FormProvider, useFormContext } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { displayMutationFeedback } from '~/lib/mutation-feedback/mutation-toast';
import type {
	BulkCreateStaffInvitationsInput,
	invalidateStaffInvitations,
} from '~/lib/query/staff-invitations';
import type { StaffRolesQueryVariables } from '~/lib/query/staff-roles';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

type FakeBulkCreateMutation = {
	mutateAsync: (
		input: BulkCreateStaffInvitationsInput,
	) => Promise<{ created: number }>;
	isPending: boolean;
};

const mocks = vi.hoisted(() => ({
	navigate: vi.fn<(options: { to: string }) => void>(),
	useBulkCreateStaffInvitationsMutation: vi.fn<() => FakeBulkCreateMutation>(),
	useStaffRolesQuery:
		vi.fn<
			(
				variables: StaffRolesQueryVariables,
			) => ReturnType<typeof buildRolesQuery>
		>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	invalidateStaffInvitations: vi
		.fn<typeof invalidateStaffInvitations>()
		.mockResolvedValue(undefined),
	queryClient: { fake: 'query-client' },
	displayMutationFeedback: vi
		.fn<typeof displayMutationFeedback>()
		.mockResolvedValue(undefined),
	blockerResolver: {
		status: 'idle' as 'idle' | 'blocked',
		proceed: undefined as (() => void) | undefined,
		reset: undefined as (() => void) | undefined,
	},
	capturedShouldBlockFn: undefined as (() => boolean) | undefined,
	capturedEnableBeforeUnload: undefined as (() => boolean) | undefined,
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => mocks.queryClient,
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
	}),
	Link: ({ children, to, ...props }: { children: ReactNode; to: string }) =>
		createElement('a', { href: to, ...props }, children),
	useBlocker: (opts: {
		shouldBlockFn: () => boolean;
		enableBeforeUnload?: () => boolean;
	}) => {
		mocks.capturedShouldBlockFn = opts.shouldBlockFn;
		mocks.capturedEnableBeforeUnload = opts.enableBeforeUnload;
		return mocks.blockerResolver;
	},
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { count?: number }) => {
			const normalize = (value: string): string =>
				value.startsWith('common:') ? value.replace(/^common:/, '') : value;
			const labels: TestLabelMap = {
				'staff-invitations': 'Staff invitations',
				'invite-users': 'Invite users',
				roles: 'Roles',
				search: 'Search',
				'select-at-least-one-role': 'Select at least one role.',
				'email-address': 'Email address',
				'select-roles': 'Select roles',
				'no-results-found': 'No results found.',
				'send-invitations': 'Send invitations',
				'add-invitation': 'Add invitation',
				invitation: 'Invitation',
				'enter-email-and-select-roles': 'Enter email and select roles.',
				'invitations-sent-successfully': `Sent ${options?.count ?? 0}`,
				'unsaved-changes-dialog-title': 'Leave without saving?',
				'unsaved-changes-dialog-description':
					'You have unsaved changes that will be lost if you leave this page.',
				'leave-page': 'Leave page',
				cancel: 'Cancel',
			};

			return labels[normalize(key)] ?? labels[key] ?? key;
		},
		i18n: {
			language: 'en',
			getFixedT: () => (key: string) => key,
			t: (key: string) => key,
		},
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () =>
		createElement('div', { 'data-testid': 'logout-redirect' }, 'logout'),
}));

vi.mock('~/components/field', () => ({
	Form: ({
		children,
		methods,
		onSubmit,
	}: {
		children: ReactNode;
		methods: import('react-hook-form').UseFormReturn;
		onSubmit?: SubmitEventHandler<HTMLFormElement>;
	}) => (
		<FormProvider {...methods}>
			<form onSubmit={onSubmit}>{children}</form>
		</FormProvider>
	),
	Field: {
		Email: ({
			name,
			label,
			placeholder,
			disabled,
		}: {
			name: string;
			label: string;
			placeholder?: string;
			disabled?: boolean;
		}) => {
			const { register } = useFormContext();

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				createElement('input', {
					'aria-label': label,
					type: 'email',
					placeholder,
					disabled,
					...register(name),
				}),
			);
		},
		CheckboxGroup: ({
			name,
			label,
			options,
			isDisabled,
		}: {
			name: string;
			label: string;
			options: Array<{ value: string; label: string; isDisabled?: boolean }>;
			isDisabled?: boolean;
		}) => {
			const { control } = useFormContext();

			return createElement(Controller, {
				name,
				control,
				render: ({
					field,
				}: {
					field: { value: unknown; onChange: (value: string[]) => void };
				}) => {
					const value = Array.isArray(field.value) ? field.value : [];

					return createElement(
						'fieldset',
						undefined,
						createElement('legend', undefined, label),
						...options.map((option) =>
							createElement(
								'label',
								{ key: option.value },
								createElement('input', {
									type: 'checkbox',
									'aria-label': option.label,
									checked: value.includes(option.value),
									disabled: isDisabled || option.isDisabled,
									onChange: (event: ChangeEvent<HTMLInputElement>) => {
										const nextValue = event.target.checked
											? [...value, option.value]
											: value.filter((item) => item !== option.value);
										field.onChange(nextValue);
									},
								}),
								createElement('span', undefined, option.label),
							),
						),
					);
				},
			});
		},
	},
}));

vi.mock('~/lib/query/staff-invitations', () => ({
	useBulkCreateStaffInvitationsMutation:
		mocks.useBulkCreateStaffInvitationsMutation,
	invalidateStaffInvitations: mocks.invalidateStaffInvitations,
}));

vi.mock('~/lib/query/staff-roles', () => ({
	// The route's query spec reads the declaration; this suite never runs the
	// loader, so the stub is never called.
	staffRolesApi: {
		list: {
			getKey: () => ['staffRolesApi.list'],
			getFetchOptions: () => ({
				queryKey: ['staffRolesApi.list'],
				queryFn: () => Promise.resolve({}),
			}),
		},
	},
	useStaffRolesQuery: mocks.useStaffRolesQuery,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayMutationFeedback: mocks.displayMutationFeedback,
}));

import { buildQueryResult } from '~/test-helpers/build-query-result';
import {
	useFrenchBrowserI18n,
	useNoBrowserI18n,
} from '~/test-helpers/use-french-browser-i18n';

import { buildStaffRoleOptions } from '../_staff-role-options';
import { Route } from './new';

const ADMIN_ROLE_ID = '11111111-1111-1111-8111-111111111111';

const buildRolesQuery = (overrides: Record<string, unknown> = {}) =>
	buildQueryResult({
		data: {
			data: [
				{
					id: ADMIN_ROLE_ID,
					name: 'Admin',
				},
			],
		},
		...overrides,
	});

import { renderRouteComponent } from '~/__tests__/support/render-route';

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

describe('staff invitation create route', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.useRealTimers();
		mocks.blockerResolver.status = 'idle';
		mocks.blockerResolver.proceed = undefined;
		mocks.blockerResolver.reset = undefined;
		mocks.capturedShouldBlockFn = undefined;
		mocks.capturedEnableBeforeUnload = undefined;

		mocks.useStaffRolesQuery.mockReturnValue(buildRolesQuery());
		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync: vi
				.fn<FakeBulkCreateMutation['mutateAsync']>()
				.mockResolvedValue({ created: 1 }),
			isPending: false,
		});
		mocks.invalidateStaffInvitations.mockResolvedValue(undefined);
	});

	afterEach(() => {
		cleanup();
		useNoBrowserI18n();
		vi.useRealTimers();
	});

	test('keeps selected role ids visible when the current search result omits them', () => {
		const options = buildStaffRoleOptions({
			roles: [
				{
					id: 'role-admin',
					name: 'Admin',
					description: 'Full access',
				},
			],
			selectedRoleIds: ['role-admin', 'role-editor'],
			knownRoleNames: new Map([['role-editor', 'Editor']]),
		});

		expect(options).toEqual([
			{ value: 'role-admin', label: 'Admin' },
			{ value: 'role-editor', label: 'Editor' },
		]);
	});

	test('links back to the staff invitations list', () => {
		renderRouteComponent(Route);

		expect(
			screen
				.getByRole('link', { name: 'Staff invitations' })
				.getAttribute('href'),
		).toBe('/staff/invitations');
	});

	test('navigates to the staff invitations list after a successful submit', async () => {
		const mutateAsync = vi
			.fn<FakeBulkCreateMutation['mutateAsync']>()
			.mockResolvedValue({ created: 1 });

		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync,
			isPending: false,
		});

		renderRouteComponent(Route);

		fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
			target: { value: 'new-staff@example.com' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() =>
			expect(mutateAsync).toHaveBeenCalledWith({
				invitations: [
					{
						email: 'new-staff@example.com',
						roleIds: [ADMIN_ROLE_ID],
					},
				],
			}),
		);

		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({
				to: '/staff/invitations',
			}),
		);
		expect(screen.queryByText('Sent 1')).toBeNull();
	});

	test('shows a server refusal in French, never the API English', async () => {
		useFrenchBrowserI18n();
		const mutateAsync = vi
			.fn<FakeBulkCreateMutation['mutateAsync']>()
			.mockRejectedValue({
				status: 422,
				responseStatusCode: 422,
				title: 'Validation failed',
				errors: { roleIds: ['Role is not allowed for this address'] },
			});
		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync,
			isPending: false,
		});
		renderRouteComponent(Route);
		fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
			target: { value: 'new-staff@example.com' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() =>
			expect(screen.getByText("Cette valeur n'est pas valide.")).toBeTruthy(),
		);
		expect(
			screen.queryByText('Role is not allowed for this address'),
		).toBeNull();
	});

	test('keeps server validation inline', async () => {
		const mutateAsync = vi
			.fn<FakeBulkCreateMutation['mutateAsync']>()
			.mockRejectedValue({
				status: 422,
				responseStatusCode: 422,
				title: 'Validation failed',
				errors: { email: ['Pending invitation already exists'] },
			});
		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync,
			isPending: false,
		});
		renderRouteComponent(Route);
		fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
			target: { value: 'new-staff@example.com' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() =>
			expect(
				screen.getByText('Pending invitation already exists'),
			).toBeTruthy(),
		);
	});

	test('names the refused address with the translated cause, not the API text', async () => {
		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync: vi
				.fn<FakeBulkCreateMutation['mutateAsync']>()
				.mockRejectedValue({
					status: 422,
					translationKey: 'too-many-roles-for-invitee',
					errors: { 'new-staff@example.com': ['English API text'] },
				}),
			isPending: false,
		});
		renderRouteComponent(Route);
		fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
			target: { value: 'new-staff@example.com' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() =>
			expect(
				screen.getByText('new-staff@example.com — too-many-roles-for-invitee'),
			).toBeTruthy(),
		);
		expect(screen.queryByText('English API text')).toBeNull();
	});

	test('relies on central feedback for ordinary failures without rendering a general error block', async () => {
		const mutateAsync = vi
			.fn<FakeBulkCreateMutation['mutateAsync']>()
			.mockRejectedValue({
				status: 500,
				responseStatusCode: 500,
				title: 'Server error',
				detail: 'Could not send invitations',
			});
		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync,
			isPending: false,
		});
		renderRouteComponent(Route);
		fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
			target: { value: 'new-staff@example.com' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
		expect(screen.queryByText('Could not send invitations')).toBeNull();
		expect(screen.queryByText('invitations-could-not-be-sent')).toBeNull();
	});

	test('invalidates the staff invitations list query so the sent invitations are not hidden by a fresh cache entry', async () => {
		const mutateAsync = vi
			.fn<FakeBulkCreateMutation['mutateAsync']>()
			.mockResolvedValue({ created: 1 });

		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync,
			isPending: false,
		});

		renderRouteComponent(Route);

		fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
			target: { value: 'new-staff@example.com' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() =>
			expect(mocks.invalidateStaffInvitations).toHaveBeenCalledWith(
				mocks.queryClient,
			),
		);
	});

	// users-auth-r1-F4: this multi-invitation create route had no
	// `useBlocker`, so Back/route navigation discarded a dirty draft with no
	// confirmation.
	// The in-app dialog and the browser's reload prompt answer from one predicate.
	const guardsLeaving = () => {
		const blocks = mocks.capturedShouldBlockFn?.();
		expect(mocks.capturedEnableBeforeUnload?.()).toBe(blocks);
		return blocks;
	};

	test('the leave guard asks for typed text only: not untouched, not erased, a sent form no longer asks', async () => {
		const mutateAsync = vi
			.fn<FakeBulkCreateMutation['mutateAsync']>()
			.mockResolvedValue({ created: 1 });
		mocks.useBulkCreateStaffInvitationsMutation.mockReturnValue({
			mutateAsync,
			isPending: false,
		});
		renderRouteComponent(Route);
		const email = () => screen.getByRole('textbox', { name: 'Email address' });

		expect(guardsLeaving()).toBe(false);

		fireEvent.change(email(), { target: { value: 'new-staff@example.com' } });
		expect(guardsLeaving()).toBe(true);

		fireEvent.change(email(), { target: { value: '' } });
		expect(guardsLeaving()).toBe(false);

		fireEvent.change(email(), { target: { value: 'new-staff@example.com' } });
		fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
		fireEvent.submit(
			screen.getByRole('button', { name: 'Send invitations' }).closest('form')!,
		);

		await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
		// The page leaves for the list right after a send: nothing is typed again.
		await waitFor(() => expect(guardsLeaving()).toBe(false));
	});

	test('shows the unsaved-changes confirm dialog when the router blocks navigation, and Leave page proceeds', () => {
		const proceed = vi.fn<() => void>();
		const reset = vi.fn<() => void>();
		mocks.blockerResolver.status = 'blocked';
		mocks.blockerResolver.proceed = proceed;
		mocks.blockerResolver.reset = reset;

		renderRouteComponent(Route);

		expect(screen.getByText('Leave without saving?')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Leave page' }));
		expect(proceed).toHaveBeenCalled();
		expect(reset).not.toHaveBeenCalled();
	});
});
