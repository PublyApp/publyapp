/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
	Outlet: () => <div data-testid="outlet-stub">outlet</div>,
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './account';

const TenantAccountLayout = routeComponent(Route);

afterEach(cleanup);

// #818 F8: Profile is the only built section, so the layout draws no tab bar
// (a bar of one tab is noise); the hidden sections' routes stay registered.
describe('TenantAccountLayout', () => {
	test('renders the child route through the outlet, with no tab bar', () => {
		render(<TenantAccountLayout />);

		expect(screen.getByTestId('outlet-stub')).toBeTruthy();
		expect(screen.queryByRole('tablist')).toBeNull();
	});
});
