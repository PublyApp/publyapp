/**
 * @vitest-environment jsdom
 */
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
	useAttachPostImageMutation,
	useInvalidatePostImageCaches,
	useRemovePostImageMutation,
	useReorderPostImagesMutation,
	useUpdatePostImageAltMutation,
} from '~/lib/query/tenant-post-images';
import type {
	invalidateTenantPosts,
	readCreatedSegments,
	savePost,
	TenantPostDetails,
} from '~/lib/query/tenant-posts';
import type { refreshProjectsWhenGone } from '~/lib/query/tenant-projects';
import {
	buildTenantPostDetails,
	buildTenantPostSegment,
} from '~/test-helpers/tenant-post-details';
import {
	useFrenchBrowserI18n,
	useNoBrowserI18n,
} from '~/test-helpers/use-french-browser-i18n';

const mocks = vi.hoisted(() => ({
	/** The props the publish block was last rendered with. */
	publishBlockProps: {
		current: undefined as
			| {
					imageKeys?: string[];
					onBeforePublish?: () => Promise<{
						postId: string;
						assetIdByKey?: ReadonlyMap<string, string>;
					} | null>;
					onPublishInterrupted?: (resume: () => void) => void;
					disabled?: boolean;
			  }
			| undefined,
	},
	attachMutateAsync:
		vi.fn<ReturnType<typeof useAttachPostImageMutation>['mutateAsync']>(),
	removeMutateAsync:
		vi.fn<ReturnType<typeof useRemovePostImageMutation>['mutateAsync']>(),
	reorderMutateAsync:
		vi.fn<ReturnType<typeof useReorderPostImagesMutation>['mutateAsync']>(),
	altMutateAsync:
		vi.fn<ReturnType<typeof useUpdatePostImageAltMutation>['mutateAsync']>(),
	invalidatePostImageCaches:
		vi.fn<ReturnType<typeof useInvalidatePostImageCaches>>(),
	savePost: vi.fn<typeof savePost>(),
	refreshProjectsWhenGone: vi.fn<typeof refreshProjectsWhenGone>(),
	clearSelection: vi.fn<() => void>(),
	readCreatedSegments: vi.fn<typeof readCreatedSegments>(),
	invalidateTenantPosts: vi.fn<typeof invalidateTenantPosts>(),
	projectsState: 'success' as 'success' | 'pending' | 'error' | 'stale-error',
}));

/** Shared react-hook-form state so tests can reset between renders. */
const rhf = vi.hoisted(() => {
	type FieldEntry = {
		value: string;
	};
	const fields = new Map<string, FieldEntry>();
	const errors: Record<string, unknown> = {};
	const get = (name: string): FieldEntry => {
		let entry = fields.get(name);
		if (!entry) {
			entry = { value: '' };
			fields.set(name, entry);
		}
		return entry;
	};
	return {
		fields,
		errors,
		/** The thread follow-ups the form holds (a test sets them before render). */
		segments: [] as { id: string; text: string }[],
		get,
		resetAll: () => {
			fields.clear();
			for (const key of Object.keys(errors)) {
				delete errors[key];
			}
		},
		snapshot: () =>
			Object.fromEntries(
				[...fields.entries()].map(([name, entry]) => [name, entry.value]),
			),
	};
});

vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => ({ invalidateQueries: vi.fn<() => void>() }),
}));

// D2's "Publish on" block joined the drawer footer in the merge with develop.
// These tests cover the deferred image handoff, not publishing, so a static
// stub keeps the suite focused (same pattern as the edit page's suite).
vi.mock('./_publish-on-block', () => ({
	PublishOnBlock: (props: {
		body?: string;
		imageKeys?: string[];
		onBeforePublish?: () => Promise<{
			postId: string;
			assetIdByKey?: ReadonlyMap<string, string>;
		} | null>;
		onPublishInterrupted?: (resume: () => void) => void;
		disabled?: boolean;
	}) => {
		mocks.publishBlockProps.current = props;
		return (
			<span data-testid="stub-publish-on-body-length">
				{props.body?.length ?? 0}
			</span>
		);
	},
}));

// The destination chips and tab pull their own queries; the deferred image
// handoff is what this suite covers.
vi.mock('./_composer-destinations', () => ({
	ComposerDestinations: () => <div data-testid="stub-composer-destinations" />,
}));

vi.mock('./_use-publish-selection', () => ({
	usePublishSelection: () => ({
		targets: [],
		selectedIds: [],
		toggle: () => undefined,
		clear: mocks.clearSelection,
		reset: vi.fn<() => void>(),
		destinations: [],
		imageLimits: null,
	}),
}));

vi.mock('~/lib/query/tenant-post-images', () => ({
	useAttachPostImageMutation: () => ({
		mutateAsync: mocks.attachMutateAsync,
		isPending: false,
	}),
	useRemovePostImageMutation: () => ({
		mutateAsync: mocks.removeMutateAsync,
		isPending: false,
	}),
	useReorderPostImagesMutation: () => ({
		mutateAsync: mocks.reorderMutateAsync,
		isPending: false,
	}),
	useUpdatePostImageAltMutation: () => ({
		mutateAsync: mocks.altMutateAsync,
		isPending: false,
	}),
	useInvalidatePostImageCaches: () => mocks.invalidatePostImageCaches,
}));

vi.mock('~/lib/query/tenant-posts', () => ({
	savePost: mocks.savePost,
	invalidateTenantPosts: mocks.invalidateTenantPosts,
	readCreatedSegments: mocks.readCreatedSegments,
}));

vi.mock('~/lib/query/tenant-projects', () => ({
	refreshProjectsWhenGone: mocks.refreshProjectsWhenGone,
	useTenantProjectsQuery: () =>
		mocks.projectsState === 'stale-error'
			? // A failed *refetch* keeps the last good data (TanStack v5 flips
				// `status: 'error'` without clearing `data`); the field must keep
				// showing the loaded project options in that state.
				{
					data: { items: [{ id: 'p1', name: 'Acme' }], nextCursor: null },
					isPending: false,
					isError: true,
					error: null,
				}
			: { data: undefined },
	toTenantProjectItems: (result: { items?: { id: string; name: string }[] }) =>
		result?.items ?? [],
}));

// The authed route boundary the thrown 401 ends in.
vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: vi.fn<() => void>() }),
	useBlocker: () => ({ status: 'idle' }),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { number?: number }) =>
			options?.number === undefined ? key : `${key} ${options.number}`,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// A tiny react-hook-form double: enough surface (useForm/useController/
// useWatch/useFormState) for the drawer and the field components to run for
// real against a plain object store, without shipping RHF internals here.
vi.mock('react-hook-form', () => {
	const useController = ({ name }: { name: string }) => {
		const entry = rhf.get(name);
		return {
			field: {
				name,
				value: entry.value,
				ref: null,
				onBlur: () => {},
				onChange: (event: { target: { value: string } }) => {
					entry.value = event.target.value;
				},
			},
			fieldState: {},
		};
	};
	return {
		useForm: () => ({
			register: (name: string) => {
				const entry = rhf.get(name);
				return {
					name,
					ref: null,
					onBlur: () => {},
					onChange: (event: { target: { value: string } }) => {
						entry.value = event.target.value;
					},
				};
			},
			getValues: (name?: string) =>
				name === 'segments'
					? rhf.segments
					: { ...rhf.snapshot(), segments: rhf.segments },
			trigger: async () => true,
			handleSubmit:
				(onValid: (values: Record<string, unknown>) => void | Promise<void>) =>
				(event?: Event) => {
					event?.preventDefault();
					void onValid({ ...rhf.snapshot(), segments: rhf.segments });
				},
			formState: {
				errors: rhf.errors,
				isSubmitting: false,
				isValid: true,
				isDirty: false,
			},
			// D2's "Publish on" block receives the selected project through
			// useForm().watch, so the double must expose it even though this
			// suite stubs the block component itself.
			watch: (name: string) => rhf.get(name).value,
			setValue: (
				name: string,
				value: { id: string; text: string }[] | null,
			) => {
				if (name === 'segments') {
					rhf.segments = value ?? [];
				} else if (value === null) {
					rhf.get(name).value = '';
				}
			},
			clearErrors: (name: string) => {
				delete rhf.errors[name];
			},
			setError: (name: string, error: { message?: string }) => {
				rhf.errors[name] = error;
			},
			// Like the real `reset(values)`: the given values become the form state.
			reset: (values?: { body?: string }) => {
				rhf.resetAll();
				if (values?.body !== undefined) {
					rhf.get('body').value = values.body;
				}
			},
			control: undefined,
		}),
		useController,
		// Thread segments are a list in the real form, never a text field.
		useWatch: ({ name }: { name: string }) =>
			name === 'segments' ? rhf.segments : rhf.get(name).value,
		useFormState: () => ({ isSubmitting: false }),
	};
});

vi.mock('~/components/field', async () => {
	const { createElement } = await import('react');
	const { useController } = await import('react-hook-form');
	type TextareaProps = {
		name: string;
		label?: string;
		placeholder?: string;
		rows?: number;
		ariaDescribedBy?: string;
		testIdProp?: string;
	};
	return {
		Field: {
			Textarea: ({
				name,
				label,
				placeholder,
				rows,
				...rest
			}: TextareaProps & Record<string, unknown>) => {
				const { field } = useController({ name });
				// Uncontrolled on purpose: this double has no provider/rerender
				// machinery, and React resets controlled inputs whose value prop
				// never moves. The DOM owns the text; onChange mirrors it into
				// the fake form store that handleSubmit snapshots.
				return createElement('textarea', {
					...rest,
					name,
					placeholder,
					rows,
					defaultValue: '',
					'aria-label': label,
					onChange: (event: { target: { value: string } }) =>
						field.onChange(event),
				});
			},
			Select: ({ name }: { name: string }) => createElement('select', { name }),
		},
	};
});

vi.mock('~/components/ui/button', async () => {
	const { createElement } = await import('react');
	return {
		Button: ({
			children,
			onClick,
			disabled,
			loading,
			type,
			...props
		}: {
			children?: ReactNode;
			onClick?: () => void;
			disabled?: boolean;
			loading?: boolean;
			type?: string;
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
	};
});

vi.mock('~/components/ui/drawer', async () => {
	const { createElement } = await import('react');
	return {
		Drawer: ({ open, children }: { open: boolean; children?: ReactNode }) =>
			open
				? createElement('div', { 'data-testid': 'drawer-root' }, children)
				: null,
		DrawerContent: ({ children, ...props }: { children?: ReactNode }) =>
			createElement('div', props, children),
		DrawerHeader: ({ children }: { children?: ReactNode }) =>
			createElement('div', null, children),
		DrawerTitle: ({ children }: { children?: ReactNode }) =>
			createElement('h2', null, children),
		DrawerBody: ({ children }: { children?: ReactNode }) =>
			createElement('div', null, children),
		DrawerFooter: ({ children }: { children?: ReactNode }) =>
			createElement('div', null, children),
		// Same shape as the real DrawerForm: wraps the form context provider and
		// forwards submit. The form element reaches createElement as its third
		// argument — never as an explicit `children:` prop key.
		DrawerForm: ({
			children,
			onSubmit,
		}: {
			children?: ReactNode;
			onSubmit: (event?: unknown) => void | Promise<void>;
		}) =>
			createElement(
				'form',
				{
					onSubmit: (event: Event) => {
						event.preventDefault();
						void onSubmit(event);
					},
				},
				children,
			),
	};
});

import { ATTEMPT_TIMEOUT_MS } from './_attempt';
// eslint-disable-next-line import/first
import { AuthedRouteBoundary } from './_authed-route-boundary.test-helper';
// eslint-disable-next-line import/first
import { CreatePostDrawer } from './_create-post-drawer';

const PNG_FILE = new File(
	[new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
	'logo.png',
	{ type: 'image/png' },
);

const SECOND_FILE = new File(
	[new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
	'second.png',
	{
		type: 'image/png',
	},
);

const THIRD_FILE = new File([new Uint8Array([0x89, 0x50])], 'third.png', {
	type: 'image/png',
});

const UNSUPPORTED_TYPE_PROBLEM = {
	status: 422,
	body: {
		status: 422,
		title: 'Unsupported image type',
		detail: 'This file is not a supported image.',
		translationKey: 'post-image-unsupported-type',
	},
};

const TOO_LARGE_PROBLEM = {
	status: 413,
	body: {
		status: 413,
		title: 'Image too large',
		detail: 'The image exceeds the 2 MB limit.',
		translationKey: 'post-image-too-large',
	},
};

const ENDED_SESSION = () =>
	Object.assign(new Error('Unauthorized'), { responseStatusCode: 401 });

const renderDrawer = (onOpenChange: (open: boolean) => void) =>
	render(
		<CreatePostDrawer
			open={true}
			onOpenChange={onOpenChange}
			tenantId="tenant-1"
		/>,
	);

/** Sets a field's value with a single change event (like a paste): typing
 * char-by-char into the controlled alt input races the parent's state round
 * trip under jsdom and drops characters. */
const setFieldValue = (testId: string, value: string) => {
	fireEvent.change(screen.getByTestId(testId), { target: { value } });
};

const fillBodyAndPickImage = async (body: string) => {
	setFieldValue('tenant-posts-create-body', body);
	await userEvent.upload(
		screen.getByTestId('tenant-posts-create-image-input'),
		PNG_FILE,
	);
	setFieldValue('tenant-posts-create-image-alt', 'A tiny red square');
};

beforeEach(() => {
	rhf.resetAll();
	rhf.segments = [];
	mocks.projectsState = 'success';
	mocks.savePost.mockResolvedValue(buildTenantPostDetails());
	mocks.attachMutateAsync.mockResolvedValue({ id: 'asset-1' });
	mocks.altMutateAsync.mockResolvedValue(undefined);
	mocks.invalidateTenantPosts.mockResolvedValue(undefined);
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	// clearAllMocks keeps queued once-implementations: drop what a test left.
	mocks.savePost.mockReset();
	mocks.attachMutateAsync.mockReset();
	mocks.altMutateAsync.mockReset();
});

describe('CreatePostDrawer project picker query states (#2341)', () => {
	test('keeps the empty project select and hint while the projects query is pending', () => {
		mocks.projectsState = 'pending';
		renderDrawer(vi.fn());

		expect(document.querySelector('select[name="projectId"]')).toBeTruthy();
		expect(screen.getByText('posts:no-projects-yet')).toBeTruthy();
	});

	test('keeps the empty project select and hint when the projects query fails', () => {
		mocks.projectsState = 'error';
		renderDrawer(vi.fn());

		expect(document.querySelector('select[name="projectId"]')).toBeTruthy();
		expect(screen.getByText('posts:no-projects-yet')).toBeTruthy();
	});

	test('keeps the loaded project options when a background refetch fails', () => {
		mocks.projectsState = 'stale-error';
		renderDrawer(vi.fn());

		// The select stub drops its options, so the data state is pinned by the
		// empty hint disappearing: with options loaded, renderProjectField
		// renders no hint.
		expect(screen.queryByText('posts:no-projects-yet')).toBeNull();
	});
});

describe('CreatePostDrawer provider limit counter (#2169)', () => {
	test('feeds the live body to the publish block and keeps Save draft enabled over a provider limit', async () => {
		// The RHF double is not reactive, so the over-limit body is seeded first.
		rhf.get('body').value = 'a'.repeat(400);
		renderDrawer(vi.fn());

		expect(screen.getByTestId('stub-publish-on-body-length').textContent).toBe(
			'400',
		);
		expect(
			(screen.getByTestId('tenant-posts-create-save') as HTMLButtonElement)
				.disabled,
		).toBe(false);
	});
});

describe('CreatePostDrawer publish preparation (#2172)', () => {
	test('saves the draft, uploads the picked images, and hands back the asset id of each picked image by its local key', async () => {
		renderDrawer(vi.fn());
		await fillBodyAndPickImage('publish body');
		const props = mocks.publishBlockProps.current;
		// Before the post exists an image is named by its local id.
		const [localKey] = props?.imageKeys ?? [];
		expect(localKey).toBeTruthy();

		const prepared = await props?.onBeforePublish?.();

		expect(mocks.savePost).toHaveBeenCalledWith(
			expect.objectContaining({ body: 'publish body', tenantId: 'tenant-1' }),
		);
		expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1);
		expect(prepared).toEqual({
			postId: 'post-1',
			assetIdByKey: new Map([[localKey as string, 'asset-1']]),
			attempt: expect.anything(),
		});
	});

	test('a publish that failed is retried on the SAME post, with the same asset ids and no second upload', async () => {
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body' }),
		);
		renderDrawer(vi.fn());
		await fillBodyAndPickImage('publish body');
		const [localKey] = mocks.publishBlockProps.current?.imageKeys ?? [];
		const first = await mocks.publishBlockProps.current?.onBeforePublish?.();
		expect(first?.postId).toBe('post-1');

		// The publish request failed: the drawer is still open and the picked
		// image is still in the picker, so a customization can still name it.
		await waitFor(() =>
			expect(mocks.publishBlockProps.current?.imageKeys).toEqual([localKey]),
		);
		const second = await mocks.publishBlockProps.current?.onBeforePublish?.();

		expect(mocks.savePost).toHaveBeenCalledTimes(2);
		expect(mocks.savePost.mock.calls[0]?.[0].postId).toBeUndefined();
		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
		// Uploaded once, and the key to asset id mapping survives the retry.
		expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1);
		expect(second).toEqual({
			postId: 'post-1',
			assetIdByKey: new Map([[localKey as string, 'asset-1']]),
			attempt: expect.anything(),
		});
	});

	describe('after a failed publish the post and its images are kept in step with the picker', () => {
		// Inside act: the picker must have committed the "attached" marks before
		// the user's next edit reads its props.
		const prepareAgain = async () => {
			let prepared:
				| { postId: string; assetIdByKey?: ReadonlyMap<string, string> }
				| null
				| undefined;
			await act(async () => {
				prepared = await mocks.publishBlockProps.current?.onBeforePublish?.();
			});
			return prepared;
		};

		beforeEach(() => {
			mocks.savePost.mockResolvedValue(
				buildTenantPostDetails({ body: 'publish body' }),
			);
		});

		test('an alt text edit keeps the post and the upload, and re-sends the alt text', async () => {
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await prepareAgain();
			mocks.altMutateAsync.mockClear();

			setFieldValue('tenant-posts-create-image-alt', 'A bigger red square');
			await waitFor(() =>
				expect(
					(
						screen.getByTestId(
							'tenant-posts-create-image-alt',
						) as HTMLInputElement
					).value,
				).toBe('A bigger red square'),
			);
			await prepareAgain();

			expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1);
			expect(mocks.altMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetId: 'asset-1',
				altText: 'A bigger red square',
			});
		});

		test('a newly picked image is uploaded onto the same post on the retry', async () => {
			mocks.attachMutateAsync
				.mockResolvedValueOnce({ id: 'asset-1' })
				.mockResolvedValueOnce({ id: 'asset-2' });
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await prepareAgain();

			await userEvent.upload(
				screen.getByTestId('tenant-posts-create-image-input'),
				SECOND_FILE,
			);
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys).toHaveLength(2),
			);
			const retried = await prepareAgain();

			expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(2);
			expect(retried?.assetIdByKey?.size).toBe(2);
		});

		test('an attached image the user removed is deleted from the post on the retry', async () => {
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await prepareAgain();

			await userEvent.click(
				screen.getByTestId('tenant-posts-create-image-remove'),
			);
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys).toEqual([]),
			);
			await prepareAgain();

			expect(mocks.removeMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetId: 'asset-1',
			});
			expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1);
		});

		test('clearing the alt text of an attached image clears it on the server too', async () => {
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await prepareAgain();
			mocks.altMutateAsync.mockClear();

			setFieldValue('tenant-posts-create-image-alt', '');
			await waitFor(() =>
				expect(
					(
						screen.getByTestId(
							'tenant-posts-create-image-alt',
						) as HTMLInputElement
					).value,
				).toBe(''),
			);
			await prepareAgain();

			expect(mocks.altMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetId: 'asset-1',
				altText: '',
			});
		});

		test('a delete that failed is retried alone: ids already deleted (or already gone, 404) are not deleted again', async () => {
			mocks.attachMutateAsync
				.mockResolvedValueOnce({ id: 'asset-1' })
				.mockResolvedValueOnce({ id: 'asset-2' });
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await userEvent.upload(
				screen.getByTestId('tenant-posts-create-image-input'),
				SECOND_FILE,
			);
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys).toHaveLength(2),
			);
			await prepareAgain();

			for (const button of screen.getAllByTestId(
				'tenant-posts-create-image-remove',
			)) {
				await userEvent.click(button);
			}
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys).toEqual([]),
			);
			// asset-1 deletes, asset-2 fails with a server error.
			mocks.removeMutateAsync
				.mockResolvedValueOnce(undefined)
				.mockRejectedValueOnce({
					responseStatusCode: 500,
					body: { status: 500 },
				});
			await expect(prepareAgain()).rejects.toBeDefined();
			expect(mocks.removeMutateAsync).toHaveBeenCalledTimes(2);
			// Let the drawer commit the shortened list before the retry.
			await act(async () => undefined);

			// The retry deletes only the one that failed; a 404 counts as done.
			mocks.removeMutateAsync.mockRejectedValueOnce({
				responseStatusCode: 404,
				body: { status: 404 },
			});
			const retried = await prepareAgain();

			expect(mocks.removeMutateAsync).toHaveBeenCalledTimes(3);
			expect(mocks.removeMutateAsync.mock.calls[2]?.[0].assetId).toBe(
				'asset-2',
			);
			expect(retried?.postId).toBe('post-1');
			// Nothing left to delete on the next try.
			await prepareAgain();
			expect(mocks.removeMutateAsync).toHaveBeenCalledTimes(3);
		});

		test('three images, the second upload fails: the retry keeps all three and reorders with every asset id', async () => {
			mocks.attachMutateAsync
				.mockResolvedValueOnce({ id: 'asset-1' })
				.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM)
				.mockResolvedValueOnce({ id: 'asset-2' })
				.mockResolvedValueOnce({ id: 'asset-3' });
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await userEvent.upload(
				screen.getByTestId('tenant-posts-create-image-input'),
				[SECOND_FILE, THIRD_FILE],
			);
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys).toHaveLength(3),
			);

			expect(await prepareAgain()).toBeNull();
			// The attached first image did not leave the list.
			expect(mocks.publishBlockProps.current?.imageKeys).toHaveLength(3);
			expect(mocks.reorderMutateAsync).not.toHaveBeenCalled();

			const retried = await prepareAgain();

			expect(retried?.assetIdByKey?.size).toBe(3);
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(4);
			expect(mocks.reorderMutateAsync).toHaveBeenCalledTimes(1);
			expect(mocks.reorderMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetIds: ['asset-1', 'asset-2', 'asset-3'],
			});
		});

		test('a reorder keeps the post and sends the picker order', async () => {
			mocks.attachMutateAsync
				.mockResolvedValueOnce({ id: 'asset-1' })
				.mockResolvedValueOnce({ id: 'asset-2' });
			renderDrawer(vi.fn());
			await fillBodyAndPickImage('publish body');
			await userEvent.upload(
				screen.getByTestId('tenant-posts-create-image-input'),
				SECOND_FILE,
			);
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys).toHaveLength(2),
			);
			await prepareAgain();
			// The first publish uploads in order: nothing to re-sort yet.
			expect(mocks.reorderMutateAsync).not.toHaveBeenCalled();

			await userEvent.click(
				screen.getAllByTestId(
					'tenant-posts-create-image-move-later',
				)[0] as HTMLElement,
			);
			await waitFor(() =>
				expect(mocks.publishBlockProps.current?.imageKeys?.[0]).not.toBe(
					'deferred-image-1',
				),
			);
			await prepareAgain();

			expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
			expect(mocks.reorderMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetIds: ['asset-2', 'asset-1'],
			});
		});
	});

	test('aborts the publish (null) when an image cannot be attached, leaving the handoff to retry', async () => {
		mocks.attachMutateAsync.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM);
		renderDrawer(vi.fn());
		await fillBodyAndPickImage('publish body');

		const prepared = await mocks.publishBlockProps.current?.onBeforePublish?.();

		expect(prepared).toBeNull();
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-handoff'),
			).toBeTruthy(),
		);
	});

	test('a text-only draft needs no upload and hands back no asset ids', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'text only');

		const prepared = await mocks.publishBlockProps.current?.onBeforePublish?.();

		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
		expect(prepared).toEqual({
			postId: 'post-1',
			assetIdByKey: new Map(),
			attempt: expect.anything(),
		});
	});
});

describe('CreatePostDrawer deferred image handoff', () => {
	test('attaches the picked image after creation and forwards its alt text through the per-image PATCH', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		renderDrawer(onOpenChange);

		await fillBodyAndPickImage('draft body');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(1));
		expect(mocks.savePost).toHaveBeenCalledWith(
			expect.objectContaining({
				body: 'draft body',
				tenantId: 'tenant-1',
			}),
		);

		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1),
		);
		const attachArg = mocks.attachMutateAsync.mock.calls[0][0] as {
			postId: string;
			tenantId: string;
			file: File;
		};
		expect(attachArg.postId).toBe('post-1');
		// Regression (#1444 round 2): the image mutations are tenant-scoped
		// factory hooks — a missing scope threw before any request was sent.
		expect(attachArg.tenantId).toBe('tenant-1');
		expect(attachArg.file).toBeInstanceOf(File);

		// Regression: the deferred alt text used to be dropped silently.
		await waitFor(() =>
			expect(mocks.altMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetId: 'asset-1',
				altText: 'A tiny red square',
			}),
		);
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	test('skips both image mutations when no image was selected', async () => {
		renderDrawer(vi.fn());

		setFieldValue('tenant-posts-create-body', 'text only');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(1));
		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
		expect(mocks.altMutateAsync).not.toHaveBeenCalled();
	});

	test('create succeeds but attach is rejected: drawer stays open, names the cause, post stays consistent', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		mocks.attachMutateAsync.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM);
		renderDrawer(onOpenChange);

		await fillBodyAndPickImage('draft body');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		// The post WAS created...
		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(1));
		// ...the attach attempt happened and failed...
		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1),
		);
		// ...so the drawer must NOT close over the stranded attachment.
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
		expect(screen.getByTestId('tenant-posts-create-drawer')).toBeTruthy();

		// The cause is shown in plain words (the server's problem detail).
		const alert = screen.getByRole('alert');
		expect(alert.textContent).toContain('This file is not a supported image.');

		// The post stays consistent: the alt PATCH never runs without a
		// successful attach, so no half-attached image state exists server-side.
		expect(mocks.altMutateAsync).not.toHaveBeenCalled();

		// The drawer names the situation and offers a way forward.
		expect(
			screen.getByTestId('tenant-posts-create-image-handoff'),
		).toBeTruthy();
		expect(screen.getByTestId('tenant-posts-create-image-retry')).toBeTruthy();
		expect(
			screen.getByTestId('tenant-posts-create-image-discard'),
		).toBeTruthy();
	});

	test('retrying the failed attach attaches the image and closes the drawer', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		mocks.attachMutateAsync
			.mockRejectedValueOnce(TOO_LARGE_PROBLEM)
			.mockResolvedValueOnce({ id: 'asset-1' });
		renderDrawer(onOpenChange);

		await fillBodyAndPickImage('draft body');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1),
		);
		const alert = screen.getByRole('alert');
		expect(alert.textContent).toContain('The image exceeds the 2 MB limit.');

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(2),
		);
		await waitFor(() =>
			expect(mocks.altMutateAsync).toHaveBeenCalledWith({
				postId: 'post-1',
				tenantId: 'tenant-1',
				assetId: 'asset-1',
				altText: 'A tiny red square',
			}),
		);
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	test('retrying after a failed attach that stopped a publish resumes the publish instead of closing (#2179)', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const resume = vi.fn<() => void>();
		mocks.attachMutateAsync
			.mockRejectedValueOnce(TOO_LARGE_PROBLEM)
			.mockResolvedValueOnce({ id: 'asset-1' });
		renderDrawer(onOpenChange);
		await fillBodyAndPickImage('draft body');

		// The Publish click: the draft is saved, the images do not attach, the
		// submit stops, and the block hands the drawer a way to redo it.
		let prepared: unknown;
		await act(async () => {
			prepared = await mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		expect(prepared).toBeNull();
		act(() => {
			mocks.publishBlockProps.current?.onPublishInterrupted?.(resume);
		});
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy(),
		);

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		await waitFor(() => expect(resume).toHaveBeenCalledTimes(1));
		expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(2);
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
		expect(
			screen.queryByTestId('tenant-posts-create-image-handoff'),
		).toBeNull();
	});

	test('cancelling the drawer drops the publish intent: nothing is resumed and no handoff is left (#2179)', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const resume = vi.fn<() => void>();
		mocks.attachMutateAsync.mockRejectedValueOnce(TOO_LARGE_PROBLEM);
		renderDrawer(onOpenChange);
		await fillBodyAndPickImage('draft body');
		await act(async () => {
			await mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		act(() => {
			mocks.publishBlockProps.current?.onPublishInterrupted?.(resume);
		});

		await userEvent.click(screen.getByText('common:cancel'));
		// The picked image never attached and would be lost: Cancel asks first (#3070).
		await userEvent.click(screen.getByText('leave'));

		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(
			screen.queryByTestId('tenant-posts-create-image-handoff'),
		).toBeNull();
		expect(resume).not.toHaveBeenCalled();
	});

	test('a stop that was not caused by the attach does not become a resume (#2179)', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const resume = vi.fn<() => void>();
		mocks.attachMutateAsync
			.mockRejectedValueOnce(TOO_LARGE_PROBLEM)
			.mockResolvedValue({ id: 'asset-1' });
		renderDrawer(onOpenChange);
		await fillBodyAndPickImage('draft body');
		// A save leaves the handoff behind (the attach failed)...
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy(),
		);
		// ...then a Publish with an emptied body: prepare() answers null before
		// any attach, and the block reports the stop like it really does.
		setFieldValue('tenant-posts-create-body', '');
		let prepared: { postId: string } | null | undefined;
		await act(async () => {
			prepared = await mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		expect(prepared).toBeNull();
		act(() => {
			mocks.publishBlockProps.current?.onPublishInterrupted?.(resume);
		});

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(resume).not.toHaveBeenCalled();
	});

	test('a later Publish whose attach works clears the stale handoff, and a later Try again never publishes the old one (#2179)', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const resumeA = vi.fn<() => void>();
		mocks.attachMutateAsync
			.mockRejectedValueOnce(TOO_LARGE_PROBLEM)
			.mockResolvedValue({ id: 'asset-1' });
		mocks.altMutateAsync
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(TOO_LARGE_PROBLEM)
			.mockResolvedValue(undefined);
		renderDrawer(onOpenChange);
		await fillBodyAndPickImage('draft body');
		// Publish A is stopped by the attach and leaves resumeA.
		await act(async () => {
			await mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		act(() => {
			mocks.publishBlockProps.current?.onPublishInterrupted?.(resumeA);
		});
		expect(
			screen.getByTestId('tenant-posts-create-image-handoff'),
		).toBeTruthy();

		// Publish B attaches fine (its send may fail later): the old failure and
		// resumeA are gone.
		await act(async () => {
			await mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		expect(
			screen.queryByTestId('tenant-posts-create-image-handoff'),
		).toBeNull();

		// A Save then fails on the alt text and offers Try again: that retry is a
		// plain save retry, it must not publish A.
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy(),
		);
		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(resumeA).not.toHaveBeenCalled();
	});

	test('Cancel works during preparation and the publish never goes out (#2179)', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		let finishSave: (post: TenantPostDetails) => void = () => undefined;
		mocks.savePost.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishSave = resolve;
				}),
		);
		renderDrawer(onOpenChange);
		await fillBodyAndPickImage('draft body');

		let preparation: Promise<unknown> | undefined;
		act(() => {
			preparation = mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(1));
		// Publish and Save wait while it runs, Cancel does not.
		await waitFor(() =>
			expect(mocks.publishBlockProps.current?.disabled).toBe(true),
		);
		expect(
			(screen.getByTestId('tenant-posts-create-save') as HTMLButtonElement)
				.disabled,
		).toBe(true);
		const cancel = screen.getByText('common:cancel') as HTMLButtonElement;
		expect(cancel.disabled).toBe(false);

		await userEvent.click(cancel);
		expect(onOpenChange).toHaveBeenCalledWith(false);

		let prepared: unknown;
		await act(async () => {
			finishSave(buildTenantPostDetails({ body: 'draft body' }));
			prepared = await preparation;
		});
		expect(prepared).toBeNull();
		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
	});

	test('unmounting during preparation cancels it: nothing is uploaded or published (#2179)', async () => {
		let finishSave: (post: TenantPostDetails) => void = () => undefined;
		mocks.savePost.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishSave = resolve;
				}),
		);
		const view = renderDrawer(vi.fn());
		await fillBodyAndPickImage('draft body');
		let preparation: Promise<unknown> | undefined;
		act(() => {
			preparation = mocks.publishBlockProps.current?.onBeforePublish?.();
		});

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(1));

		view.unmount();
		let prepared: unknown;
		await act(async () => {
			finishSave(buildTenantPostDetails({ body: 'draft body' }));
			prepared = await preparation;
		});

		expect(prepared).toBeNull();
		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
	});

	test('a stalled save ends in a visible error and Cancel still works (#2179)', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			const onOpenChange = vi.fn<(open: boolean) => void>();
			mocks.savePost.mockImplementationOnce(() => new Promise(() => undefined));
			renderDrawer(onOpenChange);
			await fillBodyAndPickImage('draft body');

			let prepared: { postId: string } | null | undefined;
			let settled = false;
			act(() => {
				void mocks.publishBlockProps.current
					?.onBeforePublish?.()
					.then((value) => {
						prepared = value;
						settled = true;
					});
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + 1000);
			});

			expect(settled).toBe(true);
			expect(prepared).toBeNull();
			expect(screen.getByRole('alert').textContent).toContain(
				'posts:attempt-timed-out',
			);
			await userEvent.click(screen.getByText('common:cancel'));
			// The picked image would be lost: Cancel asks first (#3070).
			await userEvent.click(screen.getByText('leave'));
			expect(onOpenChange).toHaveBeenCalledWith(false);
		} finally {
			vi.useRealTimers();
		}
	});

	test('an attach that times out keeps the images that landed, stops the chain, and Try again sends only the missing ones (#2179)', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			let landSecond: (value: { id: string }) => void = () => undefined;
			mocks.attachMutateAsync
				.mockResolvedValueOnce({ id: 'asset-a' })
				.mockImplementationOnce(
					() =>
						new Promise((resolve) => {
							landSecond = resolve;
						}),
				)
				.mockResolvedValueOnce({ id: 'asset-c' });
			const onOpenChange = vi.fn<(open: boolean) => void>();
			renderDrawer(onOpenChange);
			setFieldValue('tenant-posts-create-body', 'three pictures');
			await userEvent.upload(
				screen.getByTestId('tenant-posts-create-image-input'),
				[PNG_FILE, SECOND_FILE, THIRD_FILE],
			);
			await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
			await waitFor(() =>
				expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(2),
			);

			await act(async () => {
				await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + 1000);
			});
			expect(
				screen.getByTestId('tenant-posts-create-image-handoff'),
			).toBeTruthy();
			expect(screen.getByRole('alert').textContent).toContain(
				'posts:image-timed-out',
			);

			// The second upload was already on the wire and lands late: the chain
			// stops there (nothing more is uploaded) and that image counts as attached.
			await act(async () => {
				landSecond({ id: 'asset-b' });
			});
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(2);

			await userEvent.click(
				screen.getByTestId('tenant-posts-create-image-retry'),
			);

			await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
			const names = mocks.attachMutateAsync.mock.calls.map(
				(call) => (call[0] as { file: File }).file.name,
			);
			expect(names).toEqual(['logo.png', 'second.png', 'third.png']);
		} finally {
			vi.useRealTimers();
		}
	});

	test('Try again right after an attach timeout does not re-send the image that had landed (#2179)', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			mocks.attachMutateAsync
				.mockResolvedValueOnce({ id: 'asset-a' })
				.mockImplementationOnce(() => new Promise(() => undefined));
			const onOpenChange = vi.fn<(open: boolean) => void>();
			renderDrawer(onOpenChange);
			setFieldValue('tenant-posts-create-body', 'two pictures');
			await userEvent.upload(
				screen.getByTestId('tenant-posts-create-image-input'),
				[PNG_FILE, SECOND_FILE],
			);
			await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
			await waitFor(() =>
				expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(2),
			);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + 1000);
			});

			await userEvent.click(
				screen.getByTestId('tenant-posts-create-image-retry'),
			);

			await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
			const names = mocks.attachMutateAsync.mock.calls.map(
				(call) => (call[0] as { file: File }).file.name,
			);
			expect(names).toEqual(['logo.png', 'second.png', 'second.png']);
		} finally {
			vi.useRealTimers();
		}
	});

	test('cancelling during a save refreshes the post list: a draft may have been created (#2179)', async () => {
		mocks.savePost.mockImplementationOnce(() => new Promise(() => undefined));
		renderDrawer(vi.fn());
		await fillBodyAndPickImage('draft body');
		act(() => {
			void mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(1));

		await userEvent.click(screen.getByText('common:cancel'));

		expect(mocks.invalidateTenantPosts).toHaveBeenCalled();
	});

	test('discarding the failed image keeps the created post and closes cleanly', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		mocks.attachMutateAsync.mockRejectedValueOnce(TOO_LARGE_PROBLEM);
		renderDrawer(onOpenChange);

		await fillBodyAndPickImage('draft body');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1),
		);

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-discard'),
		);

		// The post itself is kept (it is consistent without an image); only
		// the failed attachment is dropped and the drawer closes.
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(mocks.altMutateAsync).not.toHaveBeenCalled();
	});

	test('attaches several images in the picked order, each followed by its own alt text', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		mocks.attachMutateAsync
			.mockResolvedValueOnce({ id: 'asset-a' })
			.mockResolvedValueOnce({ id: 'asset-b' });
		renderDrawer(onOpenChange);

		setFieldValue('tenant-posts-create-body', 'two pictures');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			[PNG_FILE, SECOND_FILE],
		);
		const alts = screen.getAllByTestId('tenant-posts-create-image-alt');
		fireEvent.change(alts[0], { target: { value: 'first alt' } });
		fireEvent.change(alts[1], { target: { value: 'second alt' } });
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		const attachedNames = mocks.attachMutateAsync.mock.calls.map(
			(call) => (call[0] as { file: File }).file.name,
		);
		expect(attachedNames).toEqual(['logo.png', 'second.png']);
		expect(mocks.altMutateAsync.mock.calls.map((call) => call[0])).toEqual([
			expect.objectContaining({ assetId: 'asset-a', altText: 'first alt' }),
			expect.objectContaining({ assetId: 'asset-b', altText: 'second alt' }),
		]);
	});

	test('a failure on the second image keeps it in the handoff and a retry never re-attaches the first', async () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		mocks.attachMutateAsync
			.mockResolvedValueOnce({ id: 'asset-a' })
			.mockRejectedValueOnce(TOO_LARGE_PROBLEM)
			.mockResolvedValueOnce({ id: 'asset-b' });
		renderDrawer(onOpenChange);

		setFieldValue('tenant-posts-create-body', 'two pictures');
		await userEvent.upload(
			screen.getByTestId('tenant-posts-create-image-input'),
			[PNG_FILE, SECOND_FILE],
		);
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-handoff'),
			).toBeTruthy(),
		);
		expect(onOpenChange).not.toHaveBeenCalledWith(false);

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

		const attachedNames = mocks.attachMutateAsync.mock.calls.map(
			(call) => (call[0] as { file: File }).file.name,
		);
		expect(attachedNames).toEqual(['logo.png', 'second.png', 'second.png']);
	});
});

describe('CreatePostDrawer follow-up segment images (#2181)', () => {
	const FOLLOW_UPS = [
		{ id: 'draft-a', text: 'second' },
		{ id: 'draft-b', text: 'third' },
	];
	const STORED = [
		buildTenantPostSegment('stored-a', 2),
		buildTenantPostSegment('stored-b', 3),
	];

	test('a segment error is cleared when a reorder would move it to another block (round 4)', async () => {
		rhf.errors.segments = [{ text: { message: 'too long' } }];
		renderDrawer(vi.fn());
		expect(screen.getAllByTestId('tenant-posts-segment-error')).toHaveLength(1);

		await userEvent.click(
			screen.getAllByTestId(
				'tenant-posts-segment-move-later',
			)[0] as HTMLElement,
		);

		// The form double does not re-render: the form's error state is the proof.
		expect(rhf.errors.segments).toBeUndefined();
	});

	/** The follow-up's own picker input (the post's own picker shares the test id). */
	const segmentInput = (index: number) =>
		within(
			screen.getAllByTestId('tenant-posts-segment')[index] as HTMLElement,
		).getByTestId('tenant-posts-create-image-input');

	const pickIn = async (index: number, file: File) =>
		userEvent.upload(segmentInput(index), file);

	const prepare = async () => {
		let prepared: { postId: string } | null | undefined;
		await act(async () => {
			prepared = await mocks.publishBlockProps.current?.onBeforePublish?.();
		});
		return prepared;
	};

	beforeEach(() => {
		rhf.segments = FOLLOW_UPS;
		// The real contract: a create answers with the follow-ups it read back,
		// an update (PATCH) answers without any.
		mocks.savePost.mockImplementation(async (input: { postId?: string }) =>
			input.postId === undefined
				? buildTenantPostDetails({ body: 'publish body', segments: STORED })
				: buildTenantPostDetails({ body: 'publish body' }),
		);
		mocks.readCreatedSegments.mockResolvedValue(STORED);
	});

	test('a follow-up gets its own picker with a 0/4 count, apart from the post images', () => {
		renderDrawer(vi.fn());

		expect(
			screen.getAllByTestId('tenant-posts-segment-image-count'),
		).toHaveLength(2);
		// Two follow-ups plus the post's own picker.
		expect(
			screen.getAllByTestId('tenant-posts-create-image-input'),
		).toHaveLength(3);
	});

	test('attaches a follow-up image to its stored segment once the post exists, the post image to the post', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await userEvent.upload(
			screen.getAllByTestId('tenant-posts-create-image-input').at(-1)!,
			PNG_FILE,
		);
		await pickIn(1, SECOND_FILE);

		const prepared = await prepare();

		expect(prepared?.postId).toBe('post-1');
		const sent = mocks.attachMutateAsync.mock.calls.map((call) => ({
			file: (call[0] as { file: File }).file.name,
			segmentId: (call[0] as { segmentId?: string }).segmentId,
		}));
		expect(sent).toHaveLength(2);
		expect(sent).toContainEqual({ file: 'logo.png', segmentId: undefined });
		expect(sent).toContainEqual({ file: 'second.png', segmentId: 'stored-b' });
	});

	test('a follow-up alt text goes to the segment alt route', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		fireEvent.change(
			within(
				screen.getAllByTestId('tenant-posts-segment')[0] as HTMLElement,
			).getByTestId('tenant-posts-create-image-alt'),
			{ target: { value: 'A red square' } },
		);

		await prepare();

		expect(mocks.altMutateAsync).toHaveBeenCalledWith({
			postId: 'post-1',
			tenantId: 'tenant-1',
			assetId: 'asset-1',
			altText: 'A red square',
			segmentId: 'stored-a',
		});
	});

	test('the first save sends no segment ids; the retry names each stored segment so images follow their text', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');

		await prepare();
		await prepare();

		expect(mocks.savePost.mock.calls[0]?.[0].segmentIds).toBeUndefined();
		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
		expect(mocks.savePost.mock.calls[1]?.[0].segmentIds).toEqual([
			'stored-a',
			'stored-b',
		]);
	});

	test('a follow-up removed from the composer takes its images with it: nothing is attached for it', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		// Segment A is removed before the publish.
		rhf.segments = [FOLLOW_UPS[1] as (typeof FOLLOW_UPS)[number]];
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body', segments: [STORED[1]] }),
		);

		const prepared = await prepare();

		expect(prepared?.postId).toBe('post-1');
		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
	});

	test('an attached follow-up image the user removed is deleted from that segment on the retry', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		await prepare();

		await userEvent.click(
			within(
				screen.getAllByTestId('tenant-posts-segment')[0] as HTMLElement,
			).getByTestId('tenant-posts-create-image-remove'),
		);
		await prepare();

		expect(mocks.removeMutateAsync).toHaveBeenCalledWith({
			postId: 'post-1',
			tenantId: 'tenant-1',
			assetId: 'asset-1',
			segmentId: 'stored-a',
		});
		expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1);
	});

	test('after an update (PATCH answers no segments) the ids stay known: a second image still reaches its segment (C1)', async () => {
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		await prepare();
		await pickIn(1, SECOND_FILE);

		await prepare();

		const second = mocks.attachMutateAsync.mock.calls[1]?.[0] as {
			file: File;
			segmentId?: string;
		};
		expect(second.file.name).toBe('second.png');
		expect(second.segmentId).toBe('stored-b');
		expect(mocks.savePost.mock.calls[1]?.[0].segmentIds).toEqual([
			'stored-a',
			'stored-b',
		]);
		expect(mocks.reorderMutateAsync).not.toHaveBeenCalled();
	});

	test('never sends unknown stored ids as nulls: a thread whose ids could not be read is saved positionally (M1)', async () => {
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body' }),
		);
		mocks.readCreatedSegments.mockResolvedValue([]);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');

		await prepare();
		await prepare();

		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
		expect(mocks.savePost.mock.calls[1]?.[0].segmentIds).toBeUndefined();
	});

	test('Try again binds by the order the post was saved in, not the composer order now (M3)', async () => {
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body' }),
		);
		mocks.readCreatedSegments
			.mockResolvedValueOnce([])
			.mockResolvedValue(STORED);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		await prepare();
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy(),
		);
		// The user reorders the follow-ups while the panel is shown.
		rhf.segments = [FOLLOW_UPS[1]!, FOLLOW_UPS[0]!];

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1),
		);
		expect(mocks.attachMutateAsync.mock.calls[0]?.[0]).toMatchObject({
			segmentId: 'stored-a',
		});
	});

	test('Cancel during the id look-up of a retry: nothing is attached afterwards (M2)', async () => {
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body' }),
		);
		// Every read waits until the test settles it.
		const reads: ((value: typeof STORED) => void)[] = [];
		const settleReads = (value: typeof STORED) => {
			for (const resolve of reads.splice(0)) {
				resolve(value);
			}
		};
		mocks.readCreatedSegments.mockImplementation(
			() =>
				new Promise<typeof STORED>((resolve) => {
					reads.push(resolve);
				}),
		);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		void prepare();
		// The read-back after the create comes back empty.
		await waitFor(() => {
			settleReads([]);
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy();
		});

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);
		await userEvent.click(screen.getByText('common:cancel'));
		await act(async () => {
			settleReads(STORED);
		});

		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
	});

	test('while a save is in flight nothing can be picked or typed (M6)', async () => {
		let finish: (value: TenantPostDetails) => void = () => undefined;
		mocks.savePost.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');

		let pending: Promise<unknown> | undefined;
		act(() => {
			pending = mocks.publishBlockProps.current?.onBeforePublish?.();
		});

		await waitFor(() =>
			expect((segmentInput(0) as HTMLInputElement).disabled).toBe(true),
		);
		expect(
			(
				screen
					.getAllByTestId('tenant-posts-create-image-input')
					.at(-1) as HTMLInputElement
			).disabled,
		).toBe(true);
		expect(
			(screen.getByTestId('tenant-posts-create-body') as HTMLTextAreaElement)
				.readOnly,
		).toBe(true);
		expect(
			(
				screen.getAllByTestId(
					'tenant-posts-segment-body',
				)[0] as HTMLTextAreaElement
			).readOnly,
		).toBe(true);
		await act(async () => {
			finish(
				buildTenantPostDetails({ body: 'publish body', segments: STORED }),
			);
			await pending;
		});
	});

	test('a Save that created the post records it: saving again updates that post, no second draft (m1)', async () => {
		mocks.attachMutateAsync.mockRejectedValue(UNSUPPORTED_TYPE_PROBLEM);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);

		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-handoff'),
			).toBeTruthy(),
		);
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() => expect(mocks.savePost).toHaveBeenCalledTimes(2));
		expect(mocks.savePost.mock.calls[0]?.[0].postId).toBeUndefined();
		expect(mocks.savePost.mock.calls[1]?.[0].postId).toBe('post-1');
	});

	test('a follow-up whose stored id could not be read stops the publish with a plain cause, post kept', async () => {
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body' }),
		);
		mocks.readCreatedSegments.mockResolvedValue([]);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);

		const prepared = await prepare();

		expect(prepared).toBeNull();
		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-handoff').textContent,
			).toContain('posts:segment-image-target-missing'),
		);
	});

	test('Try again after a missing follow-up id reads the ids again and attaches to the right segment', async () => {
		mocks.savePost.mockResolvedValue(
			buildTenantPostDetails({ body: 'publish body' }),
		);
		// The read-back after the create fails; the retry's read works.
		mocks.readCreatedSegments
			.mockResolvedValueOnce([])
			.mockResolvedValue(STORED);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(1, SECOND_FILE);
		await prepare();
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy(),
		);
		expect(mocks.attachMutateAsync).not.toHaveBeenCalled();

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		await waitFor(() =>
			expect(mocks.attachMutateAsync).toHaveBeenCalledTimes(1),
		);
		expect(mocks.readCreatedSegments).toHaveBeenCalledWith(
			'tenant-1',
			'post-1',
		);
		expect(mocks.attachMutateAsync.mock.calls[0]?.[0]).toMatchObject({
			postId: 'post-1',
			segmentId: 'stored-b',
		});
	});

	test('an ended session during the image attach goes to the central logout, not to the panel', async () => {
		mocks.attachMutateAsync.mockRejectedValueOnce(ENDED_SESSION());
		const consoleError = vi
			.spyOn(console, 'error')
			.mockImplementation(() => undefined);
		render(
			<AuthedRouteBoundary>
				<CreatePostDrawer
					open
					onOpenChange={vi.fn<(open: boolean) => void>()}
					tenantId="tenant-1"
				/>
			</AuthedRouteBoundary>,
		);
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);

		await act(async () => {
			void mocks.publishBlockProps.current?.onBeforePublish?.();
		});

		expect(await screen.findByTestId('logout-redirect')).toBeTruthy();
		consoleError.mockRestore();
	});

	test('an ended session during a retry of the attach also goes to the central logout', async () => {
		mocks.attachMutateAsync
			.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM)
			.mockRejectedValueOnce(ENDED_SESSION());
		const consoleError = vi
			.spyOn(console, 'error')
			.mockImplementation(() => undefined);
		render(
			<AuthedRouteBoundary>
				<CreatePostDrawer
					open
					onOpenChange={vi.fn<(open: boolean) => void>()}
					tenantId="tenant-1"
				/>
			</AuthedRouteBoundary>,
		);
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		await prepare();
		await waitFor(() =>
			expect(
				screen.getByTestId('tenant-posts-create-image-retry'),
			).toBeTruthy(),
		);

		await userEvent.click(
			screen.getByTestId('tenant-posts-create-image-retry'),
		);

		expect(await screen.findByTestId('logout-redirect')).toBeTruthy();
		consoleError.mockRestore();
	});

	test('while the handoff failure is shown, the follow-up pickers are read-only', async () => {
		mocks.attachMutateAsync.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);

		await prepare();

		await waitFor(() =>
			expect((segmentInput(0) as HTMLInputElement).disabled).toBe(true),
		);
	});

	test('the handoff failure names the follow-up whose image did not attach', async () => {
		mocks.attachMutateAsync.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(1, PNG_FILE);

		await prepare();

		const panel = await screen.findByTestId(
			'tenant-posts-create-image-handoff',
		);
		expect(panel.textContent).toContain('image-handoff-title-segment 3');
	});

	test('the handoff names the follow-up of the step that failed, an alt-text one included', async () => {
		mocks.altMutateAsync.mockRejectedValueOnce(UNSUPPORTED_TYPE_PROBLEM);
		renderDrawer(vi.fn());
		setFieldValue('tenant-posts-create-body', 'publish body');
		await pickIn(0, PNG_FILE);
		fireEvent.change(
			within(
				screen.getAllByTestId('tenant-posts-segment')[0] as HTMLElement,
			).getByTestId('tenant-posts-create-image-alt'),
			{ target: { value: 'Some alt' } },
		);
		await pickIn(1, SECOND_FILE);

		await prepare();

		// Segment 2's image attached but its alt step failed: segment 2, not 3.
		const panel = await screen.findByTestId(
			'tenant-posts-create-image-handoff',
		);
		expect(panel.textContent).toContain('image-handoff-title-segment 2');
	});
});

describe('CreatePostDrawer refusals in French', () => {
	beforeEach(() => {
		useFrenchBrowserI18n();
	});

	afterEach(() => {
		useNoBrowserI18n();
	});

	test('a refused save says the screen sentence, never the API text', async () => {
		mocks.savePost.mockRejectedValueOnce({
			status: 422,
			responseStatusCode: 422,
			title: 'Unprocessable',
			detail: 'The post could not be created upstream.',
		});
		renderDrawer(vi.fn<(open: boolean) => void>());

		setFieldValue('tenant-posts-create-body', 'draft body');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() =>
			expect(rhf.errors.root).toEqual({ message: 'common:an-error-occurred' }),
		);
	});
});

describe('CreatePostDrawer when the chosen project is gone', () => {
	test('says so on the project field, reads the projects again and drops the gone project', async () => {
		mocks.refreshProjectsWhenGone.mockResolvedValueOnce(true);
		rhf.get('projectId').value = 'p-gone';
		mocks.savePost.mockRejectedValueOnce({
			status: 422,
			responseStatusCode: 422,
			title: 'Project does not exist for this tenant',
			translationKey: 'post-project-gone',
			errors: { projectId: ['This project no longer exists.'] },
		});
		renderDrawer(vi.fn<(open: boolean) => void>());

		setFieldValue('tenant-posts-create-body', 'draft body');
		await userEvent.click(screen.getByTestId('tenant-posts-create-save'));

		await waitFor(() =>
			expect(mocks.refreshProjectsWhenGone).toHaveBeenCalledOnce(),
		);
		expect(mocks.refreshProjectsWhenGone.mock.calls[0]?.[0]).toMatchObject({
			translationKey: 'post-project-gone',
		});
		expect(rhf.errors.projectId).toEqual({
			message: 'This project no longer exists.',
		});
		expect(rhf.get('projectId').value).toBe('');
		expect(mocks.clearSelection).toHaveBeenCalledOnce();
	});

	test('Publish now with a gone project drops it too', async () => {
		mocks.refreshProjectsWhenGone.mockResolvedValueOnce(true);
		rhf.get('projectId').value = 'p-gone';
		mocks.savePost.mockRejectedValueOnce({
			status: 422,
			responseStatusCode: 422,
			translationKey: 'post-project-gone',
			errors: { projectId: ['This project no longer exists.'] },
		});
		renderDrawer(vi.fn<(open: boolean) => void>());
		setFieldValue('tenant-posts-create-body', 'draft body');

		await act(async () => {
			await mocks.publishBlockProps.current
				?.onBeforePublish?.()
				.catch(() => undefined);
		});

		expect(mocks.refreshProjectsWhenGone).toHaveBeenCalledOnce();
		expect(rhf.get('projectId').value).toBe('');
		expect(mocks.clearSelection).toHaveBeenCalledOnce();
	});
});
