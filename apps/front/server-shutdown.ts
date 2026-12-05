/**
 * How long in-flight requests may finish before the remaining sockets are
 * force-closed. Docker's default stop timeout is 10 s, so the bound must stay
 * comfortably below it.
 */
export const SHUTDOWN_TIMEOUT_MS = 5_000;

/**
 * How often to re-close connections that became idle while the server drains.
 * Node only closes the sockets that are idle at the instant
 * `closeIdleConnections()` runs; a request that was in flight when shutdown
 * began turns its socket idle when it finishes, and without this sweep that
 * socket (and `server.close()`) would wait for the keep-alive timeout.
 */
const IDLE_SWEEP_INTERVAL_MS = 50;

/**
 * The slice of srvx's server the drain needs. `listening` is shared by both
 * Node server shapes srvx can wrap, which keeps this role type assignable to
 * the library's union; `closeIdleConnections` is optional because the HTTP/2
 * typings do not expose the HTTP/1 idle sweep.
 */
export type ShutdownServer = {
	close(closeActiveConnections?: boolean): Promise<void>;
	node?: {
		server?: {
			listening: boolean;
			closeIdleConnections?(): void;
		};
	};
};

export type DrainServerOptions = {
	timeoutMs?: number;
	log?: (message: string) => void;
};

export type GracefulShutdownOptions = DrainServerOptions & {
	/** Injected so a test can observe the exit instead of ending the process. */
	exit?: (code: number) => void;
};

/** Resolves `true` when the server did not close within the bound. */
const closesWithin = async (
	closed: Promise<void>,
	timeoutMs: number,
): Promise<boolean> => {
	let timer: ReturnType<typeof setTimeout> | undefined;

	try {
		return await Promise.race([
			closed.then(() => false),
			new Promise<boolean>((resolve) => {
				timer = setTimeout(() => resolve(true), timeoutMs);
			}),
		]);
	} finally {
		// `finally`, not after the race: when `closed` rejects the race rejects
		// too, and an uncleared timer keeps the event loop alive until it fires
		// (the 35 s exit `run-e2e-front.signal.test.ts` documents).
		clearTimeout(timer);
	}
};

/**
 * Stops accepting connections, closes idle keep-alive sockets at once, lets
 * in-flight requests finish within `timeoutMs`, then force-closes whatever
 * remains. Resolves when the server is closed.
 */
export const drainServer = async (
	server: ShutdownServer,
	{
		timeoutMs = SHUTDOWN_TIMEOUT_MS,
		log = console.log,
	}: DrainServerOptions = {},
): Promise<void> => {
	const sweepIdleConnections = (): void => {
		server.node?.server?.closeIdleConnections?.();
	};

	// `close()` stops the listener synchronously, before its first await.
	const closed = server.close();
	sweepIdleConnections();
	const sweeper = setInterval(sweepIdleConnections, IDLE_SWEEP_INTERVAL_MS);

	try {
		if (!(await closesWithin(closed, timeoutMs))) {
			return;
		}
		log(
			`front: in-flight requests still running after ${timeoutMs} ms — force-closing the remaining connections`,
		);
		await server.close(true);
	} finally {
		clearInterval(sweeper);
	}
};

/**
 * Reacts to SIGINT/SIGTERM by draining the server and exiting 0. Returns a
 * disposer that removes the listeners (used by tests so they leave the
 * process as they found it).
 */
export const installGracefulShutdown = (
	server: ShutdownServer,
	{
		timeoutMs = SHUTDOWN_TIMEOUT_MS,
		log = console.log,
		exit = (code: number) => process.exit(code),
	}: GracefulShutdownOptions = {},
): (() => void) => {
	const signals = ['SIGINT', 'SIGTERM'] as const;
	let draining: Promise<void> | undefined;
	const handlers = signals.map((signal) => {
		const handler = (): void => {
			log(
				`front: ${signal} received — draining in-flight requests (bound ${timeoutMs} ms)`,
			);
			draining ??= drainServer(server, { timeoutMs, log });
			void draining
				.catch((error: unknown) =>
					log(`front: shutdown failed: ${String(error)}`),
				)
				.finally(() => exit(0));
		};
		process.once(signal, handler);
		return { signal, handler };
	});

	return () => {
		for (const { signal, handler } of handlers) {
			process.off(signal, handler);
		}
	};
};
