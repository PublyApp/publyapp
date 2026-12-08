/**
 * @vitest-environment jsdom
 */
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import {
	renderRouteComponent,
	routeComponent,
	routeLoader,
	routeValidateSearch,
} from './render-route';

afterEach(cleanup);

const Page = () => <div>page</div>;

describe('renderRouteComponent', () => {
	test('renders the component the route declares, with nothing around it', () => {
		renderRouteComponent({ options: { component: Page } });

		expect(screen.getByText('page')).toBeTruthy();
	});

	test('returns the declared component without re-wrapping it', () => {
		expect(routeComponent({ options: { component: Page } })).toBe(Page);
	});
});

describe('routeValidateSearch', () => {
	const validateSearch = vi.fn<
		(search: Record<string, unknown>) => { q: unknown }
	>((search) => ({
		q: search.q ?? 'default',
	}));

	test('returns the real validator and hands it the raw search params', () => {
		const read = routeValidateSearch({ options: { validateSearch } });

		expect(read).toBe(validateSearch);
		expect(read({ q: 'ada' })).toEqual({ q: 'ada' });
		expect(read({})).toEqual({ q: 'default' });
	});
});

describe('routeLoader', () => {
	test('returns the real loader and resolves its result', async () => {
		const loader = vi.fn<
			(args: {
				location: { searchStr: string };
			}) => Promise<{ searchStr: string }>
		>(async ({ location }) => ({
			searchStr: location.searchStr,
		}));
		const read = routeLoader<{ searchStr: string }>({ options: { loader } });

		await expect(read({ location: { searchStr: '?id=1' } })).resolves.toEqual({
			searchStr: '?id=1',
		});
	});
});
