import { useSyncExternalStore } from 'react';

const subscribeNever = () => () => {};

/**
 * Reads a client-only value (DOM node, storage entry) without an effect:
 * `serverValue` is returned on the server and on the hydration render (so
 * SSR markup and the first hydrated paint match exactly), then React
 * re-renders with `read()` once hydrated. `read` must return a stable value
 * (same reference while nothing changed).
 */
export const useClientSnapshot = <T>(read: () => T, serverValue: T): T =>
	useSyncExternalStore(subscribeNever, read, () => serverValue);

const readTrue = () => true;

/**
 * `false` on the server and on the first client render (so SSR markup and the
 * first hydrated paint match exactly, avoiding a hydration mismatch), then
 * flips to `true` once React has attached event handlers. Gate any
 * SSR-rendered `<form>`'s `<fieldset disabled>` on this — otherwise the
 * native, handler-less markup is submittable (a plain `GET`, credentials in
 * the URL) for the window between paint and hydration.
 */
export const useHydrated = (): boolean => useClientSnapshot(readTrue, false);
