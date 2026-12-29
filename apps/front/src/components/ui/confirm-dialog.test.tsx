/**
 * @vitest-environment jsdom
 */
import { IconTrash } from '@tabler/icons-react';
import {
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { ConfirmDialog } from './confirm-dialog';
import { useStickyTone } from './confirm-tone';

const noop = () => undefined;

const baseProps = {
	title: 'Delete user?',
	description: 'This action cannot be undone.',
	confirmLabel: 'Delete',
	onConfirm: noop,
	onOpenChange: noop,
};

afterEach(cleanup);

describe('ConfirmDialog', () => {
	test('focus goes to the element finalFocus names once the window closes', async () => {
		const Host = () => {
			const [open, setOpen] = useState(true);
			return (
				<>
					<button type="button" data-testid="row-menu">
						menu
					</button>
					<ConfirmDialog
						{...baseProps}
						isOpen={open}
						cancelLabel="Keep"
						finalFocus={() =>
							document.querySelector<HTMLElement>('[data-testid="row-menu"]')
						}
						onOpenChange={setOpen}
					/>
				</>
			);
		};
		render(<Host />);

		fireEvent.click(screen.getByRole('button', { name: 'Keep' }));

		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByTestId('row-menu')),
		);
	});

	test('can be mounted closed without requiring a route-level trigger', () => {
		expect(() =>
			render(<ConfirmDialog {...baseProps} isOpen={false} />),
		).not.toThrow();
	});

	test('renders destructive confirmations as an alertdialog', () => {
		render(<ConfirmDialog {...baseProps} isOpen />);

		expect(screen.getByRole('alertdialog')).toBeTruthy();
		expect(screen.getByText('Delete user?')).toBeTruthy();
		expect(screen.getByText('This action cannot be undone.')).toBeTruthy();
	});

	test('marks the popup as the confirmation surface with the destructive tone', () => {
		render(<ConfirmDialog {...baseProps} isOpen />);

		const popup = screen.getByRole('alertdialog');
		expect(popup.getAttribute('data-slot')).toBe('confirm-dialog');
		expect(popup.getAttribute('data-tone')).toBe('danger');
		expect(
			popup.querySelector('[data-slot="confirm-dialog-footer"]'),
		).not.toBeNull();
	});

	// A long label must stay inside the dialog: the footer wraps and each button can wrap
	// its text (a handle in a reconnect prompt overflowed to the left otherwise).
	test('lets long footer labels wrap instead of overflowing the dialog', () => {
		render(
			<ConfirmDialog
				{...baseProps}
				isOpen
				cancelLabel="Leave a-very-long-handle@some-very-long-instance.example as is"
			/>,
		);

		const footer = screen
			.getByRole('alertdialog')
			.querySelector('[data-slot="confirm-dialog-footer"]');
		expect(footer?.className).toContain('flex-wrap');
		for (const button of footer?.querySelectorAll('button') ?? []) {
			expect(button.className).toContain('whitespace-normal');
			expect(button.className).toContain('max-w-full');
		}
	});

	// F1: consumes the shared z-index tokens instead of hardcoded numeric
	// stacking values.
	test('the popup and backdrop use the shared z-index tokens, not hardcoded magic numbers', () => {
		render(<ConfirmDialog {...baseProps} isOpen />);

		const popup = screen.getByRole('alertdialog');
		expect(popup.className).toContain('z-(--publy-z-drawer-surface)');
		expect(popup.className).not.toMatch(/z-\[\d+\]/);

		const backdrop = document.querySelector('.publy-overlay-backdrop');
		expect(backdrop?.className).toContain('z-(--publy-z-overlay)');
		expect(backdrop?.className).not.toMatch(/z-\[\d+\]/);
	});

	test('renders the primary tone when requested', () => {
		render(<ConfirmDialog {...baseProps} isOpen tone="primary" />);

		expect(screen.getByRole('alertdialog').getAttribute('data-tone')).toBe(
			'primary',
		);
	});

	test('keeps the last tone while the dialog closes instead of flashing red', () => {
		const { result, rerender } = renderHook(
			({ isOpen, tone }) => useStickyTone(isOpen, tone),
			{
				initialProps: { isOpen: true, tone: 'primary' as 'danger' | 'primary' },
			},
		);
		expect(result.current).toBe('primary');

		rerender({ isOpen: false, tone: 'danger' });
		expect(result.current).toBe('primary');

		rerender({ isOpen: true, tone: 'danger' });
		expect(result.current).toBe('danger');
	});

	// The hook is tested alone above; this guards the wiring: the tile and the
	// button must keep the tone while the dialog closes, not only data-tone.
	test('keeps the primary look on the component while it closes under a danger tone', () => {
		Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
			configurable: true,
			value: () => [{ finished: new Promise(() => {}) }],
		});
		const { rerender } = render(
			<ConfirmDialog {...baseProps} isOpen tone="primary" />,
		);

		rerender(<ConfirmDialog {...baseProps} isOpen={false} tone="danger" />);

		const popup = screen.getByRole('alertdialog');
		expect(popup.getAttribute('data-tone')).toBe('primary');
		expect(
			screen.getByRole('button', { name: 'Delete' }).className,
		).not.toContain('--publy-destructive-solid');
		expect(
			popup.querySelector('[data-slot="confirm-dialog-icon"]')?.className,
		).not.toContain('--publy-danger-tile-bg');
		Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations');
	});

	test('renders extra confirmation content (inset card, type-to-confirm) between body and footer', () => {
		render(
			<ConfirmDialog {...baseProps} isOpen>
				<div data-testid="type-to-confirm">type “delete” to confirm</div>
			</ConfirmDialog>,
		);

		const popup = screen.getByRole('alertdialog');
		const extra = screen.getByTestId('type-to-confirm');
		expect(popup.contains(extra)).toBe(true);
	});

	test('falls back to the translated cancel label when none is passed', () => {
		render(<ConfirmDialog {...baseProps} isOpen />);

		expect(screen.getByRole('button', { name: 'cancel' })).toBeTruthy();
	});

	test('clicking confirm invokes onConfirm', () => {
		const onConfirm = vi.fn<() => void>();
		render(<ConfirmDialog {...baseProps} isOpen onConfirm={onConfirm} />);

		fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

		expect(onConfirm).toHaveBeenCalledTimes(1);
	});

	test('clicking cancel requests dismissal through onOpenChange', () => {
		const onOpenChange = vi.fn<(isOpen: boolean) => void>();
		render(<ConfirmDialog {...baseProps} isOpen onOpenChange={onOpenChange} />);

		fireEvent.click(screen.getByRole('button', { name: 'cancel' }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	test('isPending disables both the cancel and confirm buttons', () => {
		render(<ConfirmDialog {...baseProps} isOpen isPending />);

		expect(
			screen.getByRole('button', { name: 'cancel' }).hasAttribute('disabled'),
		).toBe(true);
		expect(
			screen.getByRole('button', { name: 'Delete' }).hasAttribute('disabled'),
		).toBe(true);
	});

	test('has no close cross and no footer rule (validated mock-up)', () => {
		render(<ConfirmDialog {...baseProps} isOpen />);

		expect(screen.queryByRole('button', { name: 'close' })).toBeNull();
		const popup = screen.getByRole('alertdialog');
		expect(popup.className).toContain('w-[min(440px');
		const footer = popup.querySelector('[data-slot="confirm-dialog-footer"]');
		expect(footer?.className).not.toContain('border-t');
	});

	test('shows the tone icon tile, or the icon a caller composes in', () => {
		const { rerender } = render(<ConfirmDialog {...baseProps} isOpen />);
		const tile = () =>
			screen
				.getByRole('alertdialog')
				.querySelector('[data-slot="confirm-dialog-icon"]');
		expect(tile()?.className).toContain('--publy-danger-tile-bg');
		expect(tile()?.querySelector('.tabler-icon-alert-triangle')).not.toBeNull();

		rerender(<ConfirmDialog {...baseProps} isOpen tone="primary" />);
		expect(tile()?.querySelector('.tabler-icon-info-circle')).not.toBeNull();

		rerender(<ConfirmDialog {...baseProps} isOpen icon={IconTrash} />);
		expect(tile()?.querySelector('.tabler-icon-trash')).not.toBeNull();
	});

	test('the danger confirm is solid red, the primary confirm is not', () => {
		const { rerender } = render(<ConfirmDialog {...baseProps} isOpen />);
		expect(screen.getByRole('button', { name: 'Delete' }).className).toContain(
			'bg-(--publy-destructive-solid)',
		);

		rerender(<ConfirmDialog {...baseProps} isOpen tone="primary" />);
		expect(
			screen.getByRole('button', { name: 'Delete' }).className,
		).not.toContain('--publy-destructive-solid');
	});

	// F2: Escape must not dismiss a pending confirm dialog — a mutation is in flight.
	test('pressing Escape while isPending does not call onOpenChange', () => {
		const onOpenChange = vi.fn<(isOpen: boolean) => void>();
		render(
			<ConfirmDialog
				{...baseProps}
				isOpen
				isPending
				onOpenChange={onOpenChange}
			/>,
		);

		fireEvent.keyDown(document, { key: 'Escape' });

		expect(onOpenChange).not.toHaveBeenCalled();
	});

	// F2: clicking the backdrop while isPending does not call onOpenChange.
	test('clicking the backdrop while isPending does not call onOpenChange', () => {
		const onOpenChange = vi.fn<(isOpen: boolean) => void>();
		render(
			<ConfirmDialog
				{...baseProps}
				isOpen
				isPending
				onOpenChange={onOpenChange}
			/>,
		);

		const backdrop = document.querySelector('.publy-overlay-backdrop');
		expect(backdrop).not.toBeNull();
		if (backdrop) {
			fireEvent.pointerDown(backdrop);
			fireEvent.pointerUp(backdrop);
			fireEvent.click(backdrop);
		}

		expect(onOpenChange).not.toHaveBeenCalled();
	});

	test('isConfirmDisabled disables only the confirm button', () => {
		render(<ConfirmDialog {...baseProps} isOpen isConfirmDisabled />);

		expect(
			screen.getByRole('button', { name: 'cancel' }).hasAttribute('disabled'),
		).toBe(false);
		expect(
			screen.getByRole('button', { name: 'Delete' }).hasAttribute('disabled'),
		).toBe(true);
	});

	// W5-UI F1 integration case: the destructive confirm button is where the
	// finding's failure scenario actually happens (a keyboard user tabbing to
	// the "Delete" button in a real danger-zone flow). The Button `destructive`
	// variant must not reintroduce a low-opacity `ring-destructive` override
	// that clobbers the compliant base `ring-ring` through the real `cn()`
	// merge this component renders through.
	test('the destructive confirm button does not carry a low-opacity focus-visible ring override', () => {
		render(<ConfirmDialog {...baseProps} isOpen tone="danger" />);

		const confirmButton = screen.getByRole('button', { name: 'Delete' });
		expect(confirmButton.className).toContain('focus-visible:ring-ring');
		expect(confirmButton.className).not.toMatch(
			/focus-visible:ring-destructive/,
		);
	});

	// M4: the popup stays clickable during its exit animation; a late second
	// click must not confirm again (retry then "mark as published").
	test('a confirm click after the dialog started closing is ignored', () => {
		const onConfirm = vi.fn<() => void>();
		const { rerender } = render(
			<ConfirmDialog {...baseProps} isOpen onConfirm={onConfirm} />,
		);
		const button = screen.getByRole('button', { name: 'Delete' });
		// jsdom has no animations: pretend the exit animation never ends so the
		// popup stays mounted and clickable, as it does for 200 ms in a browser.
		Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
			configurable: true,
			value: () => [{ finished: new Promise(() => {}) }],
		});

		rerender(
			<ConfirmDialog {...baseProps} isOpen={false} onConfirm={onConfirm} />,
		);
		fireEvent.click(button);

		expect(onConfirm).not.toHaveBeenCalled();
		Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations');
	});

	test('first focus lands on Cancel, the safe button', async () => {
		render(<ConfirmDialog {...baseProps} isOpen />);

		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole('button', { name: 'cancel' }),
			),
		);
	});
});
