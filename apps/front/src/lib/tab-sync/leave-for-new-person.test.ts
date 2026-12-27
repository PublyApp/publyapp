/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { tabBrowserStorage } from '~/lib/browser-storage/browser-storage-instance';
import { SELECTED_TENANT_STORAGE_KEY } from '~/lib/session/selected-tenant-storage';

import {
	type AskNavigate,
	askToLeaveForNewPerson,
	type LeaveNavigate,
	leaveForNewPerson,
	leavingNow,
	leftForNewPersonRecently,
} from './leave-for-new-person';

const VISITED_KEY = 'publyapp:visited-paths';

describe('leaveForNewPerson', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		window.sessionStorage.clear();
		window.localStorage.clear();
	});
	afterEach(() => {
		vi.useRealTimers();
		document.documentElement.inert = false;
	});

	test('loads /login as a new document with no leave question, and forgets what belongs to this tab only', async () => {
		window.sessionStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'org-1');
		window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'org-2');
		tabBrowserStorage.set(VISITED_KEY, '["/tenant"]');
		const navigate = vi.fn<LeaveNavigate>().mockResolvedValue(undefined);

		void leaveForNewPerson(navigate);

		expect(navigate).toHaveBeenCalledWith({
			to: '/login',
			replace: true,
			reloadDocument: true,
			ignoreBlocker: true,
		});
		expect(
			window.sessionStorage.getItem(SELECTED_TENANT_STORAGE_KEY),
		).toBeNull();
		expect(window.localStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBe(
			'org-2',
		);
		expect(tabBrowserStorage.get(VISITED_KEY)).toBeNull();
		expect(leftForNewPersonRecently()).toBe(true);
	});

	test('the page stays inert after the hold, and only the leave may run again', async () => {
		const navigate = vi.fn<LeaveNavigate>().mockResolvedValue(undefined);

		const done = leaveForNewPerson(navigate);
		expect(document.documentElement.inert).toBe(true);
		expect(leavingNow()).toBe(true);

		await vi.advanceTimersByTimeAsync(10_000);
		await done;
		expect(document.documentElement.inert).toBe(true);
		expect(leavingNow()).toBe(false);

		void leaveForNewPerson(navigate);
		expect(navigate).toHaveBeenCalledTimes(2);
	});

	test('asking to leave lets the page decide: no bypass, nothing forgotten until the page really unloads', () => {
		window.sessionStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'org-1');
		tabBrowserStorage.set(VISITED_KEY, '["/tenant"]');
		const navigate = vi.fn<AskNavigate>().mockResolvedValue(undefined);

		askToLeaveForNewPerson(navigate);

		expect(navigate).toHaveBeenCalledWith({
			to: '/login',
			replace: true,
			reloadDocument: true,
		});
		expect(document.documentElement.inert).toBe(false);
		expect(window.sessionStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBe(
			'org-1',
		);

		window.dispatchEvent(new Event('pagehide'));

		expect(
			window.sessionStorage.getItem(SELECTED_TENANT_STORAGE_KEY),
		).toBeNull();
		expect(tabBrowserStorage.get(VISITED_KEY)).toBeNull();
	});

	test('a tab that never left is not recent', () => {
		expect(leftForNewPersonRecently()).toBe(false);
	});
});
