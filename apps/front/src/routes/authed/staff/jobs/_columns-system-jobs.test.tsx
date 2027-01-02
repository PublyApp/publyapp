/**
 * @vitest-environment jsdom
 *
 * Brief #1626: the system-job actions (enabled Switch, Edit cron, Trigger now)
 * must never be clickable while the live staff auth-scope permission request
 * is in flight (or once it resolves denied). The controls stay rendered (never
 * hidden) but are disabled-with-explanation.
 *
 * Race-free by construction: the in-flight/denied state is an explicit flag on
 * the column builder / row-action component.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StaffSystemJobDefinitionRow } from '~/lib/query/staff-jobs';
import { getRowMenuTrigger, letMenuClose } from '~/test-helpers/row-menu';

import { systemJobColumns } from './_jobs-list-config';
import { SystemJobRowActions } from './_jobs-row-actions';

const t = (key: string): string => key;

const row: StaffSystemJobDefinitionRow = {
	id: 'sj-1',
	jobKey: 'email.send',
	cronExpression: '0 * * * *',
	isEnabled: true,
	lastEnqueuedAt: null,
	updatedAt: null,
};

const renderActions = async (permissions: {
	permissionsPending?: boolean;
	updateDenied?: boolean;
	triggerDenied?: boolean;
}) => {
	const onToggleEnabled =
		vi.fn<(row: StaffSystemJobDefinitionRow, next: boolean) => void>();
	const onTriggerNow = vi.fn<(row: StaffSystemJobDefinitionRow) => void>();
	const onEditCron = vi.fn<(row: StaffSystemJobDefinitionRow) => void>();
	const permissionsPending = permissions.permissionsPending ?? false;
	const updateDenied = permissions.updateDenied ?? false;
	const triggerDenied = permissions.triggerDenied ?? false;
	const explanation = permissionsPending
		? 'action-permission-checking'
		: 'action-permission-denied';

	const columns = systemJobColumns(t, 'en', {
		permissionsPending,
		updateDenied,
		isTogglePending: false,
		explanation,
		onToggleEnabled,
	});
	const stateCell = columns.find((c) => c.id === 'state');
	expect(stateCell).toBeDefined();

	const { container } = render(
		<div>
			{stateCell?.cell(row)}
			<SystemJobRowActions
				row={row}
				t={t}
				permissionsPending={permissionsPending}
				updateDenied={updateDenied}
				triggerDenied={triggerDenied}
				explanation={explanation}
				onEditCron={onEditCron}
				onTriggerNow={onTriggerNow}
			/>
		</div>,
	);

	const toggle = container.querySelector('[role="switch"]') as HTMLElement;
	// No right to either entry = no menu at all (`null`).
	const hasMenu = !(updateDenied && triggerDenied && !permissionsPending);
	const menuTrigger = hasMenu ? getRowMenuTrigger() : null;
	if (menuTrigger) {
		fireEvent.click(menuTrigger);
		await screen.findByRole('menu');
	}
	// `null` when the entry is hidden (no right).
	const editCron = screen.queryByTestId('system-job-edit-cron-sj-1');
	const trigger = screen.queryByTestId('system-job-trigger-sj-1');

	return {
		onToggleEnabled,
		onTriggerNow,
		onEditCron,
		toggle,
		editCron,
		trigger,
		menuTrigger,
	};
};

afterEach(() => {
	cleanup();
});

describe('system-job actions gating (brief #1626)', () => {
	test('while the permission request is in flight, all actions are disabled-with-explanation', async () => {
		const { toggle, editCron, trigger } = await renderActions({
			permissionsPending: true,
		});

		// A wait is not a lock: the switch keeps its colour but ignores presses.
		expect(toggle.getAttribute('aria-readonly')).toBe('true');
		expect(toggle.getAttribute('title')).toBe('action-permission-checking');
		for (const control of [editCron!, trigger!]) {
			expect(control.getAttribute('aria-disabled')).toBe('true');
			expect(control.textContent).toContain('action-permission-checking');
		}
	});

	test('clicks during flight are swallowed (no handler fires)', async () => {
		const {
			onToggleEnabled,
			onTriggerNow,
			onEditCron,
			toggle,
			editCron,
			trigger,
		} = await renderActions({ permissionsPending: true });

		fireEvent.click(toggle);
		fireEvent.click(editCron!);
		fireEvent.click(trigger!);
		await letMenuClose();

		expect(onToggleEnabled).not.toHaveBeenCalled();
		expect(onEditCron).not.toHaveBeenCalled();
		expect(onTriggerNow).not.toHaveBeenCalled();
	});

	test('once the grant resolves denied for update, the switch is greyed with its explanation and the edit-cron entry is hidden', async () => {
		const { toggle, editCron, trigger } = await renderActions({
			updateDenied: true,
		});

		expect(toggle.getAttribute('data-disabled')).not.toBeNull();
		expect(toggle.getAttribute('title')).toBe('action-permission-denied');
		expect(editCron).toBeNull();
		// trigger is a separate grant and must stay enabled for this user.
		expect(trigger?.getAttribute('aria-disabled')).toBeNull();
		expect(trigger?.textContent).not.toContain('action-permission');
	});

	test('clicks after an update-denied grant: the switch is swallowed, edit-cron has no entry, trigger runs once', async () => {
		const { onToggleEnabled, onTriggerNow, onEditCron, toggle, trigger } =
			await renderActions({ updateDenied: true });

		fireEvent.click(toggle);
		fireEvent.click(trigger!);

		await vi.waitFor(() => expect(onTriggerNow).toHaveBeenCalledTimes(1));
		expect(onToggleEnabled).not.toHaveBeenCalled();
		expect(onEditCron).not.toHaveBeenCalled();
	});

	test('once the grant resolves denied for trigger only, trigger is hidden and edit-cron stays enabled', async () => {
		const { editCron, trigger } = await renderActions({
			triggerDenied: true,
		});

		expect(trigger).toBeNull();
		expect(editCron?.getAttribute('aria-disabled')).toBeNull();
		expect(editCron?.textContent).not.toContain('action-permission');
	});

	test('with no right to either entry there is no menu at all', async () => {
		const { menuTrigger } = await renderActions({
			updateDenied: true,
			triggerDenied: true,
		});

		expect(menuTrigger).toBeNull();
		expect(screen.queryByRole('button', { name: 'email.send' })).toBeNull();
	});

	test('once the permission request resolves granted, all actions are enabled and clickable', async () => {
		const {
			onToggleEnabled,
			onTriggerNow,
			onEditCron,
			toggle,
			editCron,
			trigger,
			menuTrigger,
		} = await renderActions({});

		expect(toggle.getAttribute('data-disabled')).toBeNull();
		expect(toggle.getAttribute('title')).toBeNull();
		for (const control of [editCron!, trigger!]) {
			expect(control.getAttribute('aria-disabled')).toBeNull();
			expect(control.textContent).not.toContain('action-permission');
		}

		fireEvent.click(toggle);
		fireEvent.click(editCron!);
		// Choosing an item closes the menu, then the action runs once.
		await vi.waitFor(() => expect(onEditCron).toHaveBeenCalledTimes(1));
		// Reopen it for the next action.
		fireEvent.click(menuTrigger!);
		fireEvent.click(await screen.findByTestId('system-job-trigger-sj-1'));

		await vi.waitFor(() => expect(onTriggerNow).toHaveBeenCalledTimes(1));
		expect(onToggleEnabled).toHaveBeenCalledTimes(1);
		expect(onEditCron).toHaveBeenCalledTimes(1);
	});
});
