/**
 * What a component that listens to router events (`router.subscribe`, for
 * example the delayed search write of a list) needs from a mocked
 * `@tanstack/react-router`: a router that accepts a subscription and never
 * emits. Spread it into the mocked `useRouter`, or return it as is.
 */
export const routerEvents = {
	subscribe: (): (() => void) => () => undefined,
};
