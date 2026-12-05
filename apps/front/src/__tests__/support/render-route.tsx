import { render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { createElement } from 'react';
import type { ComponentType } from 'react';

/**
 * Shared access to the REAL options a route declares in its own module.
 *
 * File routes expose their options as a union that does not carry every runtime
 * member (`component`, `loader`, `validateSearch` are typed per route), so the
 * read is the one widening point. Callers name the route they mounted instead
 * of repeating the cast at every test.
 */
type RouteWithOptions = { options: unknown };

/** The real component declared by a route's `options`. */
export const routeComponent = (route: RouteWithOptions): ComponentType => {
	const { component } = route.options as { component: ComponentType };

	return component;
};

/** Render the real route component alone, with nothing around it. */
export const renderRouteComponent = (route: RouteWithOptions): RenderResult =>
	render(createElement(routeComponent(route)));

type SearchParams = Record<string, unknown>;

/** The route's real `validateSearch`, callable with raw URL search params. */
export const routeValidateSearch = <TInput extends SearchParams = SearchParams>(
	route: RouteWithOptions,
): ((search: TInput) => SearchParams) => {
	const { validateSearch } = route.options as {
		validateSearch: (search: TInput) => SearchParams;
	};

	return validateSearch;
};

type RouteLoader<TResult> = (args: {
	location: { searchStr: string };
}) => Promise<TResult>;

/** The route's real `loader`, callable with a location. */
export const routeLoader = <TResult,>(
	route: RouteWithOptions,
): RouteLoader<TResult> => {
	const { loader } = route.options as { loader: RouteLoader<TResult> };

	return loader;
};
