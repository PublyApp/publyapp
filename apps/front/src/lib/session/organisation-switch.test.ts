/**
 * @vitest-environment jsdom
 */
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
	applyOrganisationSwitch,
	dropOrganisationQueries,
	goToOrganisation,
} from '~/lib/session/organisation-switch';
import {
	readSelectedTenantId,
	forgetSelectedTenantId,
} from '~/lib/session/selected-tenant-storage';

type Options = Parameters<Parameters<typeof goToOrganisation>[0]>[0];
const newNavigate = () =>
	vi.fn<(options: Options) => Promise<void>>(() => Promise.resolve());
const markOf = (navigate: ReturnType<typeof newNavigate>) =>
	navigate.mock.calls.at(-1)?.[0].state.organisationSwitch;

describe('goToOrganisation', () => {
	beforeEach(() => forgetSelectedTenantId());

	test('changes nothing until the navigation loads', () => {
		const navigate = newNavigate();
		void goToOrganisation(navigate, 't-2');

		expect(navigate).toHaveBeenCalledWith(
			expect.objectContaining({ to: '/tenant/account' }),
		);
		expect(readSelectedTenantId()).toBeNull();
	});

	test('applies the choice once, and never for a preload', () => {
		const navigate = newNavigate();
		void goToOrganisation(navigate, 't-2');
		const mark = markOf(navigate);

		applyOrganisationSwitch({
			state: { organisationSwitch: mark },
			preload: true,
		});
		expect(readSelectedTenantId()).toBeNull();

		applyOrganisationSwitch({
			state: { organisationSwitch: mark },
			preload: false,
		});
		expect(readSelectedTenantId()).toBe('t-2');

		forgetSelectedTenantId();
		applyOrganisationSwitch({
			state: { organisationSwitch: mark },
			preload: false,
		});
		expect(readSelectedTenantId()).toBeNull();
	});

	test('a choice that was refused (Stay) never applies later', () => {
		const navigate = newNavigate();
		void goToOrganisation(navigate, 't-2');
		const refused = markOf(navigate);
		void goToOrganisation(navigate, 't-3');

		applyOrganisationSwitch({
			state: { organisationSwitch: refused },
			preload: false,
		});
		applyOrganisationSwitch({ state: {}, preload: false });
		expect(readSelectedTenantId()).toBeNull();
	});
});

describe('dropOrganisationQueries', () => {
	test('removes what was read for that organisation only', () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(
			['tenant', 'posts', 'list', { tenantId: 't-1' }],
			1,
		);
		queryClient.setQueryData(
			['tenant', 'posts', 'list', { tenantId: 't-2' }],
			2,
		);
		queryClient.setQueryData(['tenant', 'tenants-for-picker', 'list'], 3);

		dropOrganisationQueries(queryClient, 't-1');

		const keys = queryClient
			.getQueryCache()
			.getAll()
			.map((query) => JSON.stringify(query.queryKey));
		expect(keys).toHaveLength(2);
		expect(keys.join()).not.toContain('t-1');
	});
});
