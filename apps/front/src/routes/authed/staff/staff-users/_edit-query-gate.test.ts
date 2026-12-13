import { describe, expect, it, vi } from 'vitest';

import { resolveStaffUserEditGate } from './_edit-query-gate';

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: (error: unknown) => error === 'expired',
}));

const ok = (error: unknown = null) => ({
	isError: false,
	isPending: false,
	error,
	refetch: vi.fn<() => void>(),
});

const base = () => ({
	details: ok(),
	assignedRoles: ok(),
	roles: ok(),
	hasLoadedRoles: true,
	shouldLogout: false,
});

describe('resolveStaffUserEditGate', () => {
	it('is ready when every query succeeded', () => {
		expect(resolveStaffUserEditGate(base())).toEqual({ kind: 'ready' });
	});

	it('logs out on an expired session error or an explicit logout', () => {
		const args = base();
		args.roles = { ...ok(), isError: true, error: 'expired' };
		expect(resolveStaffUserEditGate(args).kind).toBe('logout');
		expect(
			resolveStaffUserEditGate({ ...base(), shouldLogout: true }).kind,
		).toBe('logout');
	});

	it('loads while details or assigned roles are pending', () => {
		const args = base();
		args.assignedRoles = { ...ok(), isPending: true };
		expect(resolveStaffUserEditGate(args).kind).toBe('loading');
	});

	it('only loads on the first roles load', () => {
		const args = base();
		args.roles = { ...ok(), isPending: true };
		expect(
			resolveStaffUserEditGate({ ...args, hasLoadedRoles: false }).kind,
		).toBe('loading');
		expect(
			resolveStaffUserEditGate({ ...args, hasLoadedRoles: true }).kind,
		).toBe('ready');
	});

	it('reports the first failed query and retries that query', () => {
		const args = base();
		args.assignedRoles = { ...ok(), isError: true, error: 'boom' };
		args.roles = { ...ok(), isError: true, error: 'other' };
		const gate = resolveStaffUserEditGate(args);
		expect(gate).toMatchObject({ kind: 'error', error: 'boom' });
		if (gate.kind === 'error') {
			gate.retry();
		}
		expect(args.assignedRoles.refetch).toHaveBeenCalledOnce();
		expect(args.roles.refetch).not.toHaveBeenCalled();
	});
});
