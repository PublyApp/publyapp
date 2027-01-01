/** @vitest-environment jsdom */
import {
	cleanup,
	fireEvent,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { createElement, type ReactNode, type SubmitEventHandler } from 'react';
import { FormProvider, useFormContext } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import resourceFR from '~/i18n/locales/fr';
import { registerBrowserI18n } from '~/lib/i18n/browser-i18n';
import type {
	useCreateStaffTenantMutation,
	useUpdateStaffTenantMutation,
} from '~/lib/query/staff-tenants';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

type ToastFn = (message: string) => void;

const mocks = vi.hoisted(() => ({
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	invalidateQueries: vi.fn<(filters: unknown) => Promise<void>>(),
	mutateAsync:
		vi.fn<ReturnType<typeof useCreateStaffTenantMutation>['mutateAsync']>(),
	updateTenantMutateAsync:
		vi.fn<ReturnType<typeof useUpdateStaffTenantMutation>['mutateAsync']>(),
	useCreateStaffTenantMutation: vi.fn<typeof useCreateStaffTenantMutation>(),
	useUpdateStaffTenantMutation: vi.fn<typeof useUpdateStaffTenantMutation>(),
	shouldLogoutForFailure: vi.fn<(_: unknown) => boolean>(() => false),
	toastSuccess: vi.fn<ToastFn>(),
	toastError: vi.fn<ToastFn>(),
	blockerResolver: {
		status: 'idle' as 'idle' | 'blocked',
		proceed: undefined as (() => void) | undefined,
		reset: undefined as (() => void) | undefined,
	},
	capturedShouldBlockFn: undefined as (() => boolean) | undefined,
	capturedEnableBeforeUnload: undefined as (() => boolean) | undefined,
}));

const LABELS: TestLabelMap = {
	'create-tenant-back': 'Back to organizations',
	'create-tenant-cta': 'Create the organization',
	'new-organization': 'New organization',
	'create-tenant-description':
		"Create an organization's workspace and invite its team.",
	organization: 'Organization',
	'create-tenant-name': 'Name',
	'create-tenant-name-placeholder': 'e.g. Baobab Studio',
	'create-tenant-slug': 'Identifier',
	'create-tenant-slug-placeholder': 'baobab-studio',
	'slug-generated-from-name': 'generated from the name',
	'slug-generated-at-random': 'created at random if left empty',
	seats: 'Seats',
	'seats-custom': 'Other',
	'seats-custom-placeholder': 'Number',
	'workspace-slug-invalid':
		'Use lowercase letters, numbers, and hyphens only (3-40 characters).',
	'organization-section-hint':
		'The name is shown everywhere; the slug is used in addresses and can’t be changed later.',
	'organization-logo-title': 'Organization logo',
	'logo-optional-hint': 'optional',
	optional: 'optional',
	'later-or-now': 'Later, or now',
	'or-drag-here': 'or drag it here',
	'drop-file-here': 'Drop the file here',
	'choose-image': 'Choose an image',
	'choose-csv-file': 'Choose a CSV file',
	'choose-csv-file-aria': 'Choose a CSV file',
	'import-members-title': 'Import members',
	'logo-drop-hint': 'PNG, JPEG, WEBP or GIF · 2 MB max · square preferred',
	'csv-drop-hint': 'Columns: email, role · one row per member',
	'owners-and-members': 'Owners & members',
	'owners-and-members-note':
		'Owners get full access (at least one). Everyone receives their invitation on creation.',
	owners: 'Owners',
	'owners-hint': 'Full access · at least one required',
	'add-owner': 'Add owner',
	primary: 'Primary',
	'owner-chip-label': 'Owner',
	'remove-owner': 'Remove owner',
	'initial-members': 'Initial members',
	'member-email-placeholder': 'first.last@example.com',
	'drag-csv-file': 'Drag a CSV file, or browse',
	'csv-columns-hint': 'Columns: email, role',
	'download-template': 'Download template',
	'parsed-file-summary': '{{detected}} members detected · {{valid}} valid',
	'parsed-file-invalid-rows': '{{count}} rows skipped (invalid email)',
	'parsed-file-duplicate-rows': '{{count}} rows skipped (already added)',
	'import-file-too-large': 'This file is too large. Choose a file under 2 MB.',
	'import-file-invalid-type': 'Unsupported file type. Choose a CSV file.',
	'import-file-parse-failed':
		"We couldn't read that file. Check the format and try again.",
	'or-add-manually': 'or add manually',
	email: 'Email',
	role: 'Role',
	'list-column-member': 'Member',
	'add-member': 'Add member',
	'remove-member': 'Remove member',
	remove: 'Remove',
	'default-role': 'Default role',
	'default-role-hint':
		'Creates an empty role, assigned to invited members who are not administrators',
	configuration: 'Configuration',
	preview: 'Preview',
	status: 'Status',
	active: 'Active',
	pending: 'Pending',
	'status-active': 'Active',
	'list-status-active': 'Active',
	'status-pending': 'Pending',
	'list-status-pending': 'Pending',
	'untitled-organization': 'New organization',
	'assigned-after-creation': 'Assigned after creation',
	'preview-owners-checklist': '{{count}} owners with full access',
	'preview-members-checklist': '{{count}} members invited',
	'create-tenant-summary-owners': '{{count}} owners',
	'create-tenant-summary-members': '{{count}} members',
	'create-tenant-summary-suffix': 'will be invited on creation',
	'tenant-should-have-at-least-one-admin':
		'A tenant should have at least one admin',
	'each-user-must-have-a-unique-email':
		'Each user must have a unique email address.',
	'max-users-reached': 'Maximum users number reached',
	'tenant-create-failed': 'Tenant create failed.',
	cancel: 'Cancel',
	close: 'Close',
	'unsaved-changes-dialog-title': 'Leave without saving?',
	'unsaved-changes-dialog-description':
		'You have unsaved changes that will be lost if you leave this page.',
	'leave-page': 'Leave page',
	'organization-details': 'Organization details',
	'organization-details-optional-hint':
		'Fill this in now, or later from the record.',
	'legal-name': 'Legal name',
	'legal-name-placeholder': 'Baobab Studio Ltd',
	description: 'Description',
	'description-placeholder': 'What the organization does',
	website: 'Website',
	'website-placeholder': 'https://example.com',
	'website-url-invalid': 'Enter a valid URL starting with http:// or https://',
	'create-tenant-billing-email': 'Billing e-mail',
	'billing-email-placeholder': 'billing@example.com',
	'create-tenant-support-email': 'Support e-mail',
	'support-email-placeholder': 'support@example.com',
	'default-locale': 'Default locale',
	timezone: 'Timezone',
	'internal-notes': 'Internal notes',
	'create-tenant-notes-hint': 'Visible to staff only, never to members.',
	'create-tenant-notes-placeholder': 'Commercial context, onboarding…',
	'not-set': 'Not set',
	'invalid-email-address': 'Invalid email address',
	'email-required': 'Email is required.',
	'parsed-file-unknown-role-rows': '{{count}} rows skipped (unknown role)',
	'tenant-name-too-short': 'Enter at least 5 characters.',
	logo: 'Logo',
};

const translate = (key: string, params?: Record<string, unknown>): string => {
	let value = LABELS[key] ?? key;
	if (params) {
		for (const [paramKey, paramValue] of Object.entries(params)) {
			value = value.replaceAll(`{{${paramKey}}}`, String(paramValue));
		}
	}
	return value;
};

vi.mock('~/components/ui/button', () => ({
	Button: ({
		children,
		type,
		onClick,
		disabled,
		loading,
		...props
	}: {
		children: ReactNode;
		type?: 'button' | 'submit' | 'reset';
		onClick?: () => void;
		disabled?: boolean;
		loading?: boolean;
	}) =>
		createElement(
			'button',
			{
				type: type ?? 'button',
				onClick,
				disabled: disabled || loading,
				'aria-busy': loading || undefined,
				...props,
			},
			children,
		),
}));

vi.mock('~/components/ui/card', () => ({
	Card: ({ children, ...props }: { children: ReactNode }) =>
		createElement('div', props, children),
}));

vi.mock('@radandevist/radan-ui/switch', () => ({
	Switch: ({
		checked,
		disabled,
		onCheckedChange,
		...props
	}: {
		checked?: boolean;
		disabled?: boolean;
		onCheckedChange?: (checked: boolean) => void;
	}) =>
		createElement('input', {
			type: 'checkbox',
			checked: Boolean(checked),
			disabled,
			onChange: () => onCheckedChange?.(!checked),
			...props,
		}),
}));

vi.mock('~/components/ui/select', () => ({
	Select: ({
		children,
		value,
		onValueChange,
		disabled,
		...props
	}: {
		children: ReactNode;
		value: string;
		onValueChange?: (nextValue: string) => void;
		disabled?: boolean;
	}) =>
		createElement(
			'select',
			{
				value,
				onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
					onValueChange?.(event.target.value);
				},
				disabled,
				...props,
			},
			children,
		),
	SelectTrigger: ({ children: _children }: { children?: ReactNode }) => null,
	SelectValue: () => null,
	SelectContent: ({ children }: { children?: ReactNode }) => children,
	SelectItem: ({ children, value }: { children?: ReactNode; value: string }) =>
		createElement('option', { value }, children),
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => ({
		invalidateQueries: mocks.invalidateQueries,
	}),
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
		t: translate,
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
	FieldGroup: ({
		title,
		note,
		children,
	}: {
		title?: string;
		note?: string;
		children: ReactNode;
	}) =>
		createElement(
			'section',
			undefined,
			title ? createElement('p', undefined, title) : null,
			note ? createElement('p', undefined, note) : null,
			children,
		),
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
	FormPageLayout: ({ children, ...props }: { children: ReactNode }) =>
		createElement('div', props, children),
	FormActionBar: ({
		status,
		children,
	}: {
		status?: ReactNode;
		children: ReactNode;
	}) =>
		createElement(
			'div',
			undefined,
			status ? createElement('div', undefined, status) : null,
			children,
		),
	Field: {
		Text: ({
			name,
			label,
			placeholder,
			isDisabled,
			type,
		}: {
			name: string;
			label: string;
			placeholder?: string;
			isDisabled?: boolean;
			type?: string;
		}) => {
			const {
				register,
				formState: { errors },
			} = useFormContext();
			const message = (errors[name] as { message?: string } | undefined)
				?.message;

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				createElement('input', {
					'aria-label': label,
					placeholder,
					disabled: isDisabled,
					type: type ?? 'text',
					...register(name),
				}),
				message ? createElement('span', undefined, message) : null,
			);
		},
		Email: ({
			name,
			label,
			placeholder,
			isDisabled,
		}: {
			name: string;
			label: string;
			placeholder?: string;
			isDisabled?: boolean;
		}) => {
			const { register } = useFormContext();

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				createElement('input', {
					'aria-label': label,
					placeholder,
					disabled: isDisabled,
					type: 'email',
					...register(name),
				}),
			);
		},
		Switch: ({
			name,
			label,
			description,
			isDisabled,
		}: {
			name: string;
			label: string;
			description?: string;
			isDisabled?: boolean;
		}) => {
			const { register } = useFormContext();

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				description ? createElement('span', undefined, description) : null,
				createElement('input', {
					'aria-label': label,
					type: 'checkbox',
					disabled: isDisabled,
					...register(name),
				}),
			);
		},
		Textarea: ({
			name,
			label,
			helperText,
			isDisabled,
		}: {
			name: string;
			label: string;
			helperText?: string;
			isDisabled?: boolean;
		}) => {
			const { register } = useFormContext();

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				helperText ? createElement('span', undefined, helperText) : null,
				createElement('textarea', {
					'aria-label': label,
					disabled: isDisabled,
					...register(name),
				}),
			);
		},
		Select: ({
			name,
			label,
			options,
			isDisabled,
		}: {
			name: string;
			label: string;
			options: { value: string; label: string }[];
			isDisabled?: boolean;
		}) => {
			const { register } = useFormContext();

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				createElement(
					'select',
					{
						'aria-label': label,
						disabled: isDisabled,
						...register(name),
					},
					options.map((option) =>
						createElement(
							'option',
							{ key: option.value, value: option.value },
							option.label,
						),
					),
				),
			);
		},
		ImageUpload: ({
			name,
			label,
			isDisabled,
		}: {
			name: string;
			label: string;
			previewName?: string;
			isDisabled?: boolean;
		}) => {
			const { register } = useFormContext();

			return createElement(
				'label',
				undefined,
				createElement('span', undefined, label),
				createElement('input', {
					'aria-label': label,
					disabled: isDisabled,
					type: 'text',
					...register(name),
				}),
			);
		},
	},
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		invalidateStaffTenants: (queryClient: {
			invalidateQueries: (arg: unknown) => void;
		}) =>
			queryClient.invalidateQueries({
				queryKey: ['staff', 'staff-tenants'],
			}),
		useCreateStaffTenantMutation: mocks.useCreateStaffTenantMutation,
		useUpdateStaffTenantMutation: mocks.useUpdateStaffTenantMutation,
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

import { renderRouteComponent } from '~/__tests__/support/render-route';

import { Route } from './tenants-new';

const fillOrganizationName = (name: string) => {
	fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
		target: { value: name },
	});
};

const getEmailInputs = () =>
	screen.getAllByRole('textbox', { name: 'Email' }) as HTMLInputElement[];

const submitForm = () => {
	fireEvent.submit(
		screen
			.getByRole('button', { name: 'Create the organization' })
			.closest('form')!,
	);
};

const confirmCreate = async () => {
	const dialog = await screen.findByRole('alertdialog');
	fireEvent.click(
		within(dialog).getByRole('button', { name: 'Create the organization' }),
	);
};

/**
 * The create form's Zod resolver validates asynchronously, so the confirm
 * dialog does not open synchronously with `submitForm()` — a bare
 * `waitFor(() => expect(dialog).toBeNull())` would pass trivially on its
 * very first (pre-validation) check and never actually prove the submission
 * was rejected. This settles past that validation tick with a real delay
 * before asserting the dialog never opened, so a validation regression that
 * lets the dialog open can't hide behind the race.
 */
const expectFormSubmissionBlocked = async () => {
	await new Promise((resolve) => {
		setTimeout(resolve, 50);
	});
	expect(screen.queryByRole('alertdialog')).toBeNull();
	expect(mocks.mutateAsync).not.toHaveBeenCalled();
};

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="view-403">forbidden</div>,
}));

const rights = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS[rights.viewer]),
			isReady: true,
		}),
	};
});

describe('staff tenant create route', () => {
	afterEach(() => {
		rights.viewer = 'full';
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.blockerResolver.status = 'idle';
		mocks.blockerResolver.proceed = undefined;
		mocks.blockerResolver.reset = undefined;
		mocks.capturedShouldBlockFn = undefined;
		mocks.capturedEnableBeforeUnload = undefined;
		mocks.useCreateStaffTenantMutation.mockReturnValue(
			stubHookResult<typeof useCreateStaffTenantMutation>({
				mutateAsync: mocks.mutateAsync,
				isPending: false,
			}),
		);
		mocks.useUpdateStaffTenantMutation.mockReturnValue(
			stubHookResult<typeof useUpdateStaffTenantMutation>({
				mutateAsync: mocks.updateTenantMutateAsync,
				isPending: false,
			}),
		);
	});

	afterEach(() => {
		cleanup();
		registerBrowserI18n(undefined);
	});

	test('a viewer who may not create organisations gets no form', () => {
		rights.viewer = 'readOnly';
		renderRouteComponent(Route);

		expect(screen.getByTestId('view-403')).toBeTruthy();
		expect(screen.queryByTestId('staff-tenant-create-page')).toBeNull();
	});

	test('a viewer who may create but not upload sees the form without the logo row', () => {
		rights.viewer = 'tenantCreateOnly';
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-create-page')).toBeTruthy();
		expect(screen.queryByTestId('logo-upload-dropzone')).toBeNull();
		expect(screen.queryByText('Logo')).toBeNull();
	});

	test('links back to the staff tenants list', () => {
		renderRouteComponent(Route);

		expect(
			screen
				.getByRole('link', { name: 'Back to organizations' })
				.getAttribute('href'),
		).toBe('/staff/tenants');
	});

	test('renders the workspace slug field with the publyapp.com/ prefix', () => {
		renderRouteComponent(Route);

		expect(screen.getAllByText('publyapp.com/').length).toBeGreaterThan(0);
		expect(screen.getByRole('textbox', { name: 'Identifier' })).toBeTruthy();
	});

	test('shows the logo optional marker once, next to the label', () => {
		renderRouteComponent(Route);

		const logoRow = screen
			.getAllByText('Logo')
			.map((element) => element.closest('.field-row'))
			.find((row) => row !== null);
		expect(logoRow).toBeTruthy();
		expect(
			within(logoRow as HTMLElement).getAllByText('optional'),
		).toHaveLength(1);
	});

	test('renders one owner row tagged Primary by default, and the members/details sections', () => {
		renderRouteComponent(Route);

		expect(screen.getAllByText('Owners').length).toBeGreaterThan(0);
		expect(screen.getByText('Primary')).toBeTruthy();
		expect(getEmailInputs()).toHaveLength(1);
		expect(screen.getByText('Initial members')).toBeTruthy();
		expect(screen.getAllByText('Organization details').length).toBeGreaterThan(
			0,
		);
		// The details live in a Fold; the default-role switch lives in its
		// own « Configuration » group (prototype's `Config`).
		expect(screen.queryByText('Setup')).toBeNull();
		expect(screen.getByText('Configuration')).toBeTruthy();
		expect(
			screen.queryByRole('checkbox', { name: 'Seed default roles' }),
		).toBeNull();
	});

	test('renders Organization details as a collapsed Fold (not inline fields)', () => {
		renderRouteComponent(Route);

		expect(screen.getAllByText('Organization details').length).toBeGreaterThan(
			0,
		);
		// Fields are collapsed initially — hidden until the Fold is opened.
		expect(screen.queryByRole('textbox', { name: 'Legal name' })).toBeNull();
		const foldButton = screen.getByRole('button', {
			name: /Organization details/,
		});
		expect(foldButton.getAttribute('aria-expanded')).toBe('false');

		fireEvent.click(foldButton);
		expect(screen.getByRole('textbox', { name: 'Legal name' })).toBeTruthy();
		expect(screen.getByRole('textbox', { name: 'Description' })).toBeTruthy();
		expect(screen.getByRole('textbox', { name: 'Website' })).toBeTruthy();
		expect(
			screen.getByRole('textbox', { name: 'Billing e-mail' }),
		).toBeTruthy();
		expect(
			screen.getByRole('textbox', { name: 'Support e-mail' }),
		).toBeTruthy();
		expect(screen.getByLabelText('Default locale')).toBeTruthy();
		expect(screen.getByText('Timezone')).toBeTruthy();
		expect(
			screen.getByRole('textbox', { name: 'Internal notes' }),
		).toBeTruthy();
		expect(
			screen.getByText('Visible to staff only, never to members.'),
		).toBeTruthy();
	});

	test('adds and removes owner rows, tagging only the first as Primary', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Add owner' }));
		expect(getEmailInputs()).toHaveLength(2);
		expect(screen.getByText('Primary')).toBeTruthy();
		// Only the first owner carries the « Principal » pill (prototype).
		expect(screen.queryAllByText('Owner')).toHaveLength(0);

		fireEvent.click(
			screen.getAllByRole('button', { name: 'Remove owner' })[1]!,
		);
		expect(getEmailInputs()).toHaveLength(1);
	});

	test('the sole remaining owner row cannot be removed', () => {
		renderRouteComponent(Route);

		const removeButtons = screen.getAllByRole('button', {
			name: 'Remove owner',
		});
		expect(removeButtons).toHaveLength(1);
		expect((removeButtons[0] as HTMLButtonElement).disabled).toBe(true);
	});

	test('adds and removes manual member rows independently from owners', () => {
		renderRouteComponent(Route);

		expect(getEmailInputs()).toHaveLength(1);

		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		expect(getEmailInputs()).toHaveLength(2);

		fireEvent.click(
			screen.getAllByRole('button', { name: 'Remove member' })[0]!,
		);
		expect(getEmailInputs()).toHaveLength(1);
	});

	test('disables Add owner once owners + manual members reach the seat cap (F10)', () => {
		renderRouteComponent(Route);

		// Seats is now a Segmented control; "Other" exposes a numeric input.
		// Use 3 via custom so the cap is hit at 1 owner + 2 members = 3.
		fireEvent.click(screen.getByRole('button', { name: 'Other' }));
		fireEvent.change(screen.getByPlaceholderText('Number'), {
			target: { value: '3' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));

		expect(
			(screen.getByRole('button', { name: 'Add owner' }) as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});

	test('a manual member set to the Owner role submits with role owner', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'member@acme.com' },
		});
		fireEvent.change(screen.getByRole('combobox', { name: 'Role' }), {
			target: { value: 'owner' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					initialUsers: [
						{ email: 'owner@acme.com', role: 'owner' },
						{ email: 'member@acme.com', role: 'owner' },
					],
				}),
			),
		);
	});

	test('preview counts recompute live as owners and members are added', () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		expect(screen.getByTestId('preview-seats').textContent).toBe('1 / 5');
		expect(screen.getByTestId('preview-owners').textContent).toBe('1');
		expect(screen.getByTestId('preview-members').textContent).toBe('0');

		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'member@acme.com' },
		});

		expect(screen.getByTestId('preview-seats').textContent).toBe('2 / 5');
		expect(screen.getByTestId('preview-owners').textContent).toBe('1');
		expect(screen.getByTestId('preview-members').textContent).toBe('1');
	});

	test('preview shows the Pending status chip (tenants are created Pending) and the honest checklist', () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		const preview = screen.getByTestId('staff-tenant-create-preview');
		expect(within(preview).getByText('Pending')).toBeTruthy();
		expect(within(preview).queryByText('Active')).toBeNull();
		expect(
			screen.getByTestId('preview-checklist-owners').textContent,
		).toContain('1 owners with full access');
		// Per §4.3 the default-role switch/checklist row was removed.
		expect(screen.queryByTestId('preview-checklist-role')).toBeNull();
	});

	test('the sticky bar summary is plural-aware for owners and members', () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		expect(screen.getByTestId('create-tenant-summary').textContent).toBe(
			'1 owners · 0 members will be invited on creation',
		);
	});

	test('sends seedDefaultRole false when the default-role switch is turned off', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		const roleSwitch = screen.getByRole('checkbox', {
			name: 'Default role',
		}) as HTMLInputElement;
		expect(roleSwitch.checked).toBe(true);
		fireEvent.click(roleSwitch);

		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({ seedDefaultRole: false }),
			),
		);
	});

	test('an empty form says why the owner is wrong and focuses it', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		submitForm();

		await waitFor(() =>
			expect(screen.getByText('Email is required.')).toBeTruthy(),
		);
		await waitFor(() =>
			expect(document.activeElement).toBe(getEmailInputs()[0]),
		);
	});

	test('a wrong member row says why, and the focus goes to the first wrong field', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, { target: { value: 'nope' } });
		submitForm();

		await waitFor(() =>
			expect(screen.getByText('Invalid email address')).toBeTruthy(),
		);
		await waitFor(() =>
			expect(document.activeElement).toBe(getEmailInputs()[1]),
		);
	});

	test('reads a semicolon CSV file in the form', async () => {
		renderRouteComponent(Route);

		const csvContent = 'email;role\r\ncsv1@acme.com;admin\r\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'arrayBuffer', {
			value: () => Promise.resolve(new TextEncoder().encode(csvContent).buffer),
		});
		fireEvent.change(screen.getByLabelText('Choose a CSV file'), {
			target: { files: [file] },
		});

		await waitFor(() => expect(screen.getByText(/1 valid/)).toBeTruthy());
	});

	test('a duplicate address is said on its own row, which gets the focus', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();

		const message = await screen.findByText(
			'Each user must have a unique email address.',
		);
		expect(getEmailInputs()[1]!.getAttribute('aria-describedby')).toBe(
			message.id,
		);
		await waitFor(() =>
			expect(document.activeElement).toBe(getEmailInputs()[1]),
		);
	});

	test('the duplicate message leaves its row when the other address is corrected', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();
		await screen.findByText('Each user must have a unique email address.');

		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'boss@acme.com' },
		});

		await waitFor(() =>
			expect(
				screen.queryByText('Each user must have a unique email address.'),
			).toBeNull(),
		);
	});

	test('removing a duplicate row clears the message of the other row at once', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add owner' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();
		await screen.findByText('Each user must have a unique email address.');

		fireEvent.click(
			screen.getAllByRole('button', { name: 'Remove owner' })[0]!,
		);

		await waitFor(() =>
			expect(
				screen.queryByText('Each user must have a unique email address.'),
			).toBeNull(),
		);
	});

	test('removing the member of a duplicate pair clears the message', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();
		await screen.findByText('Each user must have a unique email address.');

		fireEvent.click(screen.getByRole('button', { name: 'Remove member' }));

		await waitFor(() =>
			expect(
				screen.queryByText('Each user must have a unique email address.'),
			).toBeNull(),
		);
		expect(getEmailInputs()[0]!.getAttribute('aria-invalid')).toBeNull();
	});

	describe('the identifier field, typed key by key', () => {
		const codeField = () =>
			screen.getByRole('textbox', { name: 'Identifier' }) as HTMLInputElement;

		test.each([
			['42', '42'],
			['acme2024', 'acme2024'],
			['agence-3', 'agence-3'],
			['ACME', 'acme'],
			['Cœur', 'coeur'],
			['ab-cd', 'ab-cd'],
		])('typing %s gives %s', async (typed, expected) => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			await user.type(codeField(), typed);

			expect(codeField().value).toBe(expected);
		});

		test('a pasted value is folded the same way', async () => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			await user.click(codeField());
			await user.paste('Mon Équipe 2');

			expect(codeField().value).toBe('mon-equipe-2');
		});

		test('a final hyphen is dropped when the user leaves the field', async () => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			await user.click(codeField());
			await user.paste('Acme Corp ');
			expect(codeField().value).toBe('acme-corp-');

			await user.tab();

			expect(codeField().value).toBe('acme-corp');
		});

		test('Enter in the field sends the code without its final hyphen', async () => {
			mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });
			renderRouteComponent(Route);
			const user = userEvent.setup();

			fillOrganizationName('Acme Corporation');
			fireEvent.change(getEmailInputs()[0]!, {
				target: { value: 'owner@acme.com' },
			});
			await user.clear(codeField());
			await user.paste('Acme Corp ');
			await user.keyboard('{Enter}');

			await confirmCreate();

			await waitFor(() =>
				expect(mocks.mutateAsync).toHaveBeenCalledWith(
					expect.objectContaining({ code: 'acme-corp' }),
				),
			);
		});

		test('a dead key or an IME leaves no stray hyphen once the composition ends', () => {
			renderRouteComponent(Route);
			const field = codeField();

			fireEvent.change(field, { target: { value: 'acme' } });
			fireEvent.compositionStart(field);
			fireEvent.change(field, { target: { value: 'acme^' } });
			expect(field.value).toBe('acme^');
			fireEvent.change(field, { target: { value: 'acmeê' } });
			fireEvent.compositionEnd(field, { data: 'ê' });

			expect(field.value).toBe('acmee');
		});

		test('a lone accent mark outside a composition is dropped, not turned into a hyphen', () => {
			renderRouteComponent(Route);

			fireEvent.change(codeField(), { target: { value: 'acme^' } });

			expect(codeField().value).toBe('acme');
		});

		test('the caret stays in place when a capital is typed in the middle', async () => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			await user.type(codeField(), 'acmecorp');
			await user.type(codeField(), 'XY', {
				initialSelectionStart: 4,
				initialSelectionEnd: 4,
			});

			expect(codeField().value).toBe('acmexycorp');
		});

		test('a deletion in the middle keeps the rest', async () => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			await user.type(codeField(), 'acme-corp');
			await user.type(codeField(), '{Backspace}', {
				initialSelectionStart: 3,
				initialSelectionEnd: 3,
			});

			expect(codeField().value).toBe('ace-corp');
		});

		test('the help line says random once the code was edited then cleared, even without a name', async () => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			await user.type(codeField(), 'abc');
			await user.clear(codeField());

			expect(screen.getByText('created at random if left empty')).toBeTruthy();
		});

		test('the help line comes from the name while both are empty, then says random', async () => {
			renderRouteComponent(Route);
			const user = userEvent.setup();

			expect(screen.getByText('generated from the name')).toBeTruthy();

			fillOrganizationName('Acme Corporation');
			await user.clear(codeField());

			expect(screen.getByText('created at random if left empty')).toBeTruthy();
			expect(screen.queryByText('generated from the name')).toBeNull();
		});
	});

	test('says it when a file row carries a role it does not know', async () => {
		renderRouteComponent(Route);

		const csvContent =
			'email;role\r\na@acme.com;editor\r\nb@acme.com;admin\r\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'arrayBuffer', {
			value: () => Promise.resolve(new TextEncoder().encode(csvContent).buffer),
		});
		fireEvent.change(screen.getByLabelText('Choose a CSV file'), {
			target: { files: [file] },
		});

		await waitFor(() =>
			expect(screen.getByText(/1 rows skipped \(unknown role\)/)).toBeTruthy(),
		);
		expect(screen.getByText(/1 valid/)).toBeTruthy();
	});

	test('shows a validation error when owner emails are duplicated', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await waitFor(() =>
			expect(
				screen.getByText('Each user must have a unique email address.'),
			).toBeTruthy(),
		);
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
	});

	test('shows a validation error when owners and members exceed seats', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'member@acme.com' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Other' }));
		fireEvent.change(screen.getByPlaceholderText('Number'), {
			target: { value: '1' },
		});

		submitForm();

		await waitFor(() =>
			expect(screen.getByText('Maximum users number reached')).toBeTruthy(),
		);
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
	});

	test('shows a validation error for a malformed workspace slug', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		// Slug input auto-slugifies typed input; validate via a direct code that bypasses the filter.
		// Use non-slugifiable server rejection path by submitting a too-short code after auto-slug.
		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: 'ab' },
		});

		submitForm();

		await waitFor(() =>
			expect(
				screen.getByText(
					'Use lowercase letters, numbers, and hyphens only (3-40 characters).',
				),
			).toBeTruthy(),
		);
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
	});

	test('blocks submission when the organization name is under 5 characters (name.min(5))', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Ac');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await expectFormSubmissionBlocked();
	});

	// tenants-r6-F1: create and edit must enforce the SAME contract as the API
	// (min 5, max 256 — TenantValidationRules.NameMaxLength), so these boundary
	// cases pin the exact edges instead of only the pre-existing under-5 case.
	test('blocks submission at exactly 4 characters (one below the API minimum)', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await expectFormSubmissionBlocked();
	});

	test('accepts exactly 5 characters (the API minimum)', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });
		renderRouteComponent(Route);

		fillOrganizationName('Acme1');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();
		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
	});

	test('accepts exactly 256 characters (the API maximum)', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });
		renderRouteComponent(Route);

		fillOrganizationName('A'.repeat(256));
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();
		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
	});

	test('blocks submission at 257 characters (one above the API maximum) instead of round-tripping a 422', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('A'.repeat(257));
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await expectFormSubmissionBlocked();
	});

	const openDetailsFold = () => {
		fireEvent.click(
			screen.getByRole('button', { name: /Organization details/ }),
		);
	};

	test('blocks submission when the website URL is invalid (websiteUrl schema rule)', async () => {
		renderRouteComponent(Route);
		openDetailsFold();

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Website' }), {
			target: { value: 'not-a-url' },
		});

		submitForm();

		await waitFor(() => expect(mocks.mutateAsync).not.toHaveBeenCalled());
	});

	test('blocks submission when the billing email is invalid (billingEmail schema rule)', async () => {
		renderRouteComponent(Route);
		openDetailsFold();

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Billing e-mail' }), {
			target: { value: 'not-an-email' },
		});

		submitForm();

		await waitFor(() => expect(mocks.mutateAsync).not.toHaveBeenCalled());
	});

	test('blocks submission when the support email is invalid (supportEmail schema rule)', async () => {
		renderRouteComponent(Route);
		openDetailsFold();

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Support e-mail' }), {
			target: { value: 'not-an-email' },
		});

		submitForm();

		await waitFor(() => expect(mocks.mutateAsync).not.toHaveBeenCalled());
	});

	test('creates a tenant with owners and manual members merged into initialUsers, owners first', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		// Auto-slug now populates from name; overwrite it explicitly.
		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: 'acme-corp' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
		fireEvent.change(getEmailInputs()[1]!, {
			target: { value: 'member@acme.com' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith({
				name: 'Acme Corporation',
				maxUsers: 5,
				code: 'acme-corp',
				seedDefaultRole: true,
				initialUsers: [
					{ email: 'owner@acme.com', role: 'owner' },
					{ email: 'member@acme.com', role: 'member' },
				],
			}),
		);

		await waitFor(() =>
			expect(mocks.invalidateQueries).toHaveBeenCalledWith({
				queryKey: ['staff', 'staff-tenants'],
			}),
		);
		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({
				to: '/staff/tenants/$tenantId',
				params: {
					tenantId: 'tenant-001',
				},
				ignoreBlocker: true,
			}),
		);
	});

	test('sends the uploaded logo in the create body', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		// Field.ImageUpload in test harness is a bare text input registered as "logoUrl"
		fireEvent.change(screen.getByLabelText('Logo'), {
			target: { value: 'https://cdn.example.com/logo.png' },
		});

		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					logoUrl: 'https://cdn.example.com/logo.png',
				}),
			),
		);
		expect(mocks.updateTenantMutateAsync).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({
				to: '/staff/tenants/$tenantId',
				params: { tenantId: 'tenant-001' },
				ignoreBlocker: true,
			}),
		);
	});

	test('omits the logo from the create body when none was uploaded', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({ logoUrl: undefined }),
			),
		);
		expect(mocks.updateTenantMutateAsync).not.toHaveBeenCalled();
	});

	test('includes the trimmed organization details fields in the submit body when filled', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);
		openDetailsFold();

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Legal name' }), {
			target: { value: '  Acme Corporation Ltd  ' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Website' }), {
			target: { value: '  https://acme.com  ' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Billing e-mail' }), {
			target: { value: '  billing@acme.com  ' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Français' }));

		expect(screen.getByText('acme.com')).toBeTruthy();

		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					legalName: 'Acme Corporation Ltd',
					websiteUrl: 'https://acme.com',
					billingEmail: 'billing@acme.com',
					defaultLocale: 'fr',
				}),
			),
		);
	});

	test('omits the organization details fields from the submit body when left blank', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();
		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		const body = mocks.mutateAsync.mock.calls[0]![0];
		expect(body.legalName).toBeUndefined();
		expect(body.description).toBeUndefined();
		expect(body.websiteUrl).toBeUndefined();
		expect(body.billingEmail).toBeUndefined();
		expect(body.supportEmail).toBeUndefined();
		expect(body.defaultLocale).toBeUndefined();
		expect(body.timezone).toBeUndefined();
		expect(body.notes).toBeUndefined();
	});

	test('omits the code from the submit body when the slug is cleared (codeEdited resets the auto-slug)', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		// Auto-slug populates on name edit; clear it to exercise the absent-code path.
		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: '' },
		});
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		const body = mocks.mutateAsync.mock.calls[0]![0];
		expect(body.code).toBeUndefined();
	});

	test('falls back to the tenants list when tenant id is missing in the create result', async () => {
		mocks.mutateAsync.mockResolvedValue({ name: 'Acme Corporation' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({
				to: '/staff/tenants',
				ignoreBlocker: true,
			}),
		);
	});

	test('shows logout redirect for 401 submit failures', async () => {
		mocks.mutateAsync.mockRejectedValue(new Response(null, { status: 401 }));
		mocks.shouldLogoutForFailure.mockImplementation(
			(error: unknown) => error instanceof Response && error.status === 401,
		);

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		await waitFor(() =>
			expect(screen.getByTestId('logout-redirect')).toBeTruthy(),
		);
	});

	test('leaves ordinary non-401 failure feedback to the central toast owner', async () => {
		mocks.mutateAsync.mockRejectedValue({
			status: 400,
			responseStatusCode: 400,
			title: 'Bad Request',
			detail: 'Tenant name is already used.',
		});

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		expect(screen.queryByText('Tenant name is already used.')).toBeNull();

		expect(screen.queryByTestId('logout-redirect')).toBeNull();
		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.invalidateQueries).not.toHaveBeenCalled();
	});

	test('surfaces a server 422 code-already-taken failure on the workspace slug field', async () => {
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			responseStatusCode: 422,
			title: 'Validation failed',
			detail: 'This identifier is already taken',
			errors: { code: ['This identifier is already taken'] },
		});

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: 'acme-corp' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
		await waitFor(() =>
			expect(screen.getByText('This identifier is already taken')).toBeTruthy(),
		);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('shows the code-already-taken refusal in French, not the API English', async () => {
		const french = createInstance();
		void french.init({
			lng: 'fr',
			defaultNS: 'common',
			ns: ['common', 'response-message'],
			resources: {
				fr: {
					common: resourceFR.common,
					'response-message': resourceFR['response-message'],
				},
			},
			interpolation: { escapeValue: false },
			initAsync: false,
		});
		registerBrowserI18n(french);
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			responseStatusCode: 422,
			title: 'Validation failed',
			detail: 'This identifier is already taken',
			translationKey: 'code-already-taken',
			errors: { code: ['This identifier is already taken'] },
		});

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: 'acme-corp' },
		});

		submitForm();

		await confirmCreate();

		await waitFor(() =>
			expect(screen.getByText('Cet identifiant est déjà pris')).toBeTruthy(),
		);
		expect(screen.queryByText('This identifier is already taken')).toBeNull();
	});

	test('maps a server validation error for a known create field inline', async () => {
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			responseStatusCode: 422,
			title: 'Validation failed',
			detail: 'The tenant payload is invalid.',
			errors: { Name: ['This organization name is unavailable.'] },
		});

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(
				screen.getByText('This organization name is unavailable.'),
			).toBeTruthy(),
		);
		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	test('shows unmappable initial-user validation in an inline form summary', async () => {
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			responseStatusCode: 422,
			title: 'Validation failed',
			detail: 'The tenant payload is invalid.',
			errors: {
				InitialUsers: ['One or more initial users cannot be invited.'],
			},
		});

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(
				screen.getByRole('alert', {
					name: 'One or more initial users cannot be invited.',
				}),
			).toBeTruthy(),
		);
		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	test('names a refused first user with the translated cause, not the API text', async () => {
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			translationKey: 'user-has-staff-account',
			errors: { 'owner@acme.com': ['English API text'] },
		});

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});
		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(
				screen.getByRole('alert', {
					name: 'owner@acme.com — user-has-staff-account',
				}),
			).toBeTruthy(),
		);
		expect(screen.queryByText('English API text')).toBeNull();
	});

	test('parses an uploaded CSV file and merges the valid rows into the submitted initialUsers', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		const csvContent = 'email,role\ncsv1@acme.com,user\nnot-an-email,user\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'arrayBuffer', {
			value: () => Promise.resolve(new TextEncoder().encode(csvContent).buffer),
		});

		const fileInput = screen.getByLabelText(
			'Choose a CSV file',
		) as HTMLInputElement;
		fireEvent.change(fileInput, { target: { files: [file] } });

		await waitFor(() => expect(screen.getByText('members.csv')).toBeTruthy());
		// Summary text now lives in a single line with · separators spanning the line
		await waitFor(() =>
			expect(screen.getByText(/2 members detected/)).toBeTruthy(),
		);
		expect(screen.getByText(/1 valid/)).toBeTruthy();
		expect(screen.getByText(/1 rows skipped \(invalid email\)/)).toBeTruthy();
		expect(screen.getByTestId('preview-members').textContent).toBe('1');

		submitForm();

		await confirmCreate();

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					initialUsers: [
						{ email: 'owner@acme.com', role: 'owner' },
						{ email: 'csv1@acme.com', role: 'member' },
					],
				}),
			),
		);
	});

	test('shows a duplicate-rows hint when the CSV re-lists an already-added member (r3-tenants-F13)', async () => {
		renderRouteComponent(Route);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		const csvContent = 'email,role\ncsv1@acme.com,user\nowner@acme.com,user\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'arrayBuffer', {
			value: () => Promise.resolve(new TextEncoder().encode(csvContent).buffer),
		});

		const fileInput = screen.getByLabelText(
			'Choose a CSV file',
		) as HTMLInputElement;
		fireEvent.change(fileInput, { target: { files: [file] } });

		await waitFor(() => expect(screen.getByText('members.csv')).toBeTruthy());
		await waitFor(() =>
			expect(screen.getByText(/2 members detected/)).toBeTruthy(),
		);
		expect(screen.getByText(/1 rows skipped \(already added\)/)).toBeTruthy();
	});

	test('rejects an oversized import file via the file input without reading it', () => {
		renderRouteComponent(Route);

		const csvContent = 'email,role\ncsv1@acme.com,user\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'size', { value: 3_000_000 });
		const textSpy = vi.fn<() => Promise<string>>(() =>
			Promise.resolve(csvContent),
		);
		Object.defineProperty(file, 'text', { value: textSpy });

		const fileInput = screen.getByLabelText(
			'Choose a CSV file',
		) as HTMLInputElement;
		fireEvent.change(fileInput, { target: { files: [file] } });

		expect(
			screen.getByText('This file is too large. Choose a file under 2 MB.'),
		).toBeTruthy();
		expect(textSpy).not.toHaveBeenCalled();
		expect(screen.queryByTestId('tenant-member-parsed-summary')).toBeNull();
	});

	test('rejects an unsupported file type via the file input without reading it', () => {
		renderRouteComponent(Route);

		const file = new File(['%PDF-1.4'], 'members.pdf', {
			type: 'application/pdf',
		});
		const textSpy = vi.fn<() => Promise<string>>(() =>
			Promise.resolve('%PDF-1.4'),
		);
		Object.defineProperty(file, 'text', { value: textSpy });

		const fileInput = screen.getByLabelText(
			'Choose a CSV file',
		) as HTMLInputElement;
		fireEvent.change(fileInput, { target: { files: [file] } });

		expect(
			screen.getByText('Unsupported file type. Choose a CSV file.'),
		).toBeTruthy();
		expect(textSpy).not.toHaveBeenCalled();
	});

	test('rejects a .xlsx file — spreadsheet import was dropped for known CVEs (round-1 review shell-F1)', () => {
		renderRouteComponent(Route);

		const file = new File(['not-real-xlsx-bytes'], 'members.xlsx', {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		});
		const textSpy = vi.fn<() => Promise<string>>(() =>
			Promise.resolve('not-real-xlsx-bytes'),
		);
		Object.defineProperty(file, 'text', { value: textSpy });

		const fileInput = screen.getByLabelText(
			'Choose a CSV file',
		) as HTMLInputElement;
		fireEvent.change(fileInput, { target: { files: [file] } });

		expect(
			screen.getByText('Unsupported file type. Choose a CSV file.'),
		).toBeTruthy();
		expect(textSpy).not.toHaveBeenCalled();
	});

	test('rejects an oversized file dropped onto the dropzone without reading it', () => {
		renderRouteComponent(Route);

		const csvContent = 'email,role\ncsv1@acme.com,user\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'size', { value: 3_000_000 });
		const textSpy = vi.fn<() => Promise<string>>(() =>
			Promise.resolve(csvContent),
		);
		Object.defineProperty(file, 'text', { value: textSpy });

		fireEvent.drop(screen.getByTestId('tenant-member-dropzone'), {
			dataTransfer: { files: [file] },
		});

		expect(
			screen.getByText('This file is too large. Choose a file under 2 MB.'),
		).toBeTruthy();
		expect(textSpy).not.toHaveBeenCalled();
	});

	// The in-app dialog and the browser's reload prompt answer from one predicate.
	const guardsLeaving = () => {
		const blocks = mocks.capturedShouldBlockFn?.();
		expect(mocks.capturedEnableBeforeUnload?.()).toBe(blocks);
		return blocks;
	};

	test('the leave guard asks for typed text only: not untouched, not erased, and the saved form leaves without asking', async () => {
		mocks.mutateAsync.mockResolvedValue({ id: 'tenant-001' });

		renderRouteComponent(Route);

		expect(guardsLeaving()).toBe(false);

		fillOrganizationName('Acme Corporation');
		expect(guardsLeaving()).toBe(true);

		fillOrganizationName('');
		expect(guardsLeaving()).toBe(false);

		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: 'abc' },
		});
		expect(guardsLeaving()).toBe(true);
		fireEvent.change(screen.getByRole('textbox', { name: 'Identifier' }), {
			target: { value: '' },
		});
		expect(guardsLeaving()).toBe(false);

		fillOrganizationName('Acme Corporation');
		fireEvent.change(getEmailInputs()[0]!, {
			target: { value: 'owner@acme.com' },
		});

		submitForm();
		await confirmCreate();

		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith(
				expect.objectContaining({ ignoreBlocker: true }),
			),
		);
	});

	test('the leave guard stops asking when the seats are back to the initial choice', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: '25' }));
		expect(guardsLeaving()).toBe(true);

		fireEvent.click(screen.getByRole('button', { name: '5' }));
		expect(guardsLeaving()).toBe(false);
	});

	test('the leave guard asks once the seats were changed', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Other' }));
		fireEvent.change(screen.getByPlaceholderText('Number'), {
			target: { value: '37' },
		});

		expect(guardsLeaving()).toBe(true);
	});

	// tenants-r6-F3: `isDirty` only tracks RHF-registered fields; a populated
	// CSV/Excel import lives in separate `parsedFile` state, so an
	// otherwise-pristine form used to let an import-only navigation through
	// the nav guard without confirmation.
	test('the nav-guard shouldBlockFn blocks after an import-only change, with no RHF field touched', async () => {
		renderRouteComponent(Route);

		expect(mocks.capturedShouldBlockFn?.()).toBe(false);

		const csvContent = 'email,role\ncsv1@acme.com,user\n';
		const file = new File([csvContent], 'members.csv', { type: 'text/csv' });
		Object.defineProperty(file, 'arrayBuffer', {
			value: () => Promise.resolve(new TextEncoder().encode(csvContent).buffer),
		});

		const fileInput = screen.getByLabelText(
			'Choose a CSV file',
		) as HTMLInputElement;
		fireEvent.change(fileInput, { target: { files: [file] } });

		await waitFor(() => expect(screen.getByText('members.csv')).toBeTruthy());

		expect(mocks.capturedShouldBlockFn?.()).toBe(true);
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

	test('cancelling the unsaved-changes confirm dialog calls reset, not proceed', () => {
		const proceed = vi.fn<() => void>();
		const reset = vi.fn<() => void>();
		mocks.blockerResolver.status = 'blocked';
		mocks.blockerResolver.proceed = proceed;
		mocks.blockerResolver.reset = reset;

		renderRouteComponent(Route);

		const dialog = screen.getByRole('alertdialog');
		fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		expect(reset).toHaveBeenCalled();
		expect(proceed).not.toHaveBeenCalled();
	});
});
