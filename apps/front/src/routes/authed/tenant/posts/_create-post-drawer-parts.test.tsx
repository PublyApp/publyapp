/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

// eslint-disable-next-line import/first
import { CreatePostActions, HandoffPanel } from './_create-post-drawer-parts';

afterEach(cleanup);

describe('CreatePostActions', () => {
	test('Cancel always works, even while a save or publish is in flight (#2179)', () => {
		render(<CreatePostActions isSubmitting onCancel={vi.fn<() => void>()} />);

		expect(
			(screen.getByText('common:cancel') as HTMLButtonElement).disabled,
		).toBe(false);
		expect(
			(screen.getByTestId('tenant-posts-create-save') as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});
});

describe('HandoffPanel', () => {
	test('a busy retry button keeps its label and shows aria-busy (#2634)', () => {
		const props = {
			cause: '',
			onRetry: vi.fn<() => void>(),
			onDiscard: vi.fn<() => void>(),
		};
		const { rerender } = render(<HandoffPanel {...props} busy={false} />);
		expect(
			screen.getByTestId('tenant-posts-create-image-retry').textContent,
		).toBe('posts:image-retry');

		rerender(<HandoffPanel {...props} busy />);
		expect(
			screen.getByTestId('tenant-posts-create-image-retry').textContent,
		).toBe('posts:image-retry');
		expect(
			screen
				.getByTestId('tenant-posts-create-image-retry')
				.getAttribute('aria-busy'),
		).toBe('true');
	});
});
