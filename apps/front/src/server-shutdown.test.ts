import { readFileSync } from 'node:fs';
import { Agent, request as httpRequest } from 'node:http';
import type { Socket } from 'node:net';

import { serve } from 'srvx';
import type { Server } from 'srvx';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
	drainServer,
	installGracefulShutdown,
	SHUTDOWN_TIMEOUT_MS,
} from '../server-shutdown.ts';

/**
 * Real local server, real sockets: a mocked `close()` would not show the bug
 * (#2580) — the hang comes from Node's keep-alive sockets, which only exist
 * when an HTTP client actually opens one.
 */
const SLOW_RESPONSE_MS = 300;

const startedServers: Server[] = [];

const startServer = async (): Promise<{
	server: Server;
	origin: string;
	slowRequestStarted: Promise<void>;
}> => {
	let markSlowRequestStarted: () => void = () => {};
	const slowRequestStarted = new Promise<void>((resolve) => {
		markSlowRequestStarted = resolve;
	});

	const server = serve({
		port: 0,
		hostname: '127.0.0.1',
		silent: true,
		// The production entry owns SIGTERM/SIGINT; keep srvx's own drain out of
		// this test so only the code under test reacts.
		gracefulShutdown: false,
		fetch: async (request) => {
			if (new URL(request.url).pathname === '/slow') {
				markSlowRequestStarted();
				await new Promise((resolve) => setTimeout(resolve, SLOW_RESPONSE_MS));
				return new Response('slow done');
			}
			return new Response('ok');
		},
	});
	startedServers.push(server);
	await server.ready();

	const origin = server.url;
	if (origin === undefined) {
		throw new Error('the test server did not report a listening URL');
	}
	return { server, origin, slowRequestStarted };
};

afterEach(async () => {
	await Promise.all(
		startedServers.splice(0).map((server) => server.close(true)),
	);
});

type RequestResult = {
	body: string;
	status: number;
	socket: Socket;
};

const sendRequest = (
	origin: string,
	path: string,
	agent: Agent,
): Promise<RequestResult> =>
	new Promise((resolve, reject) => {
		const request = httpRequest(
			new URL(path, origin),
			{ agent },
			(response) => {
				// `response.socket` is detached (null) once the response ends, so
				// keep the live socket object from the headers callback.
				const { socket } = response;
				const chunks: Buffer[] = [];
				response.on('data', (chunk: Buffer) => chunks.push(chunk));
				response.on('end', () => {
					resolve({
						body: Buffer.concat(chunks).toString('utf8'),
						status: response.statusCode ?? 0,
						socket,
					});
				});
			},
		);
		request.on('error', reject);
		request.end();
	});

describe('front server shutdown (#2580)', () => {
	it('does not wait on an idle keep-alive connection', async () => {
		const { server, origin } = await startServer();
		const agent = new Agent({ keepAlive: true });

		try {
			const completed = await sendRequest(origin, '/fast', agent);
			expect(completed.status).toBe(200);
			expect(completed.socket.destroyed).toBe(false);

			const startedAt = Date.now();
			await drainServer(server, { log: () => {} });
			const elapsed = Date.now() - startedAt;

			// The bug: Node's server keeps the idle socket until its keep-alive
			// timeout, so shutting down without closing idle connections waits
			// seconds. The test server's timeout is 5 s, well above this bound.
			expect(elapsed).toBeLessThan(3_000);
			expect(elapsed).toBeLessThan(SHUTDOWN_TIMEOUT_MS);
			await vi.waitFor(() => expect(completed.socket.destroyed).toBe(true), {
				timeout: 2_000,
			});
		} finally {
			agent.destroy();
		}
	});

	it('lets an in-flight request finish before closing', async () => {
		const { server, origin, slowRequestStarted } = await startServer();
		const agent = new Agent({ keepAlive: true });

		try {
			const pending = sendRequest(origin, '/slow', agent);
			await slowRequestStarted;

			const startedAt = Date.now();
			const drained = drainServer(server, { log: () => {} });
			const response = await pending;
			await drained;
			const elapsed = Date.now() - startedAt;

			expect(response.status).toBe(200);
			expect(response.body).toBe('slow done');
			// It waited for the response instead of cutting it (the lower bound),
			// then released the now-idle keep-alive socket at once instead of
			// waiting for Node's keep-alive timeout (the upper bound). The
			// keep-alive timeout is 5 s, so a missing idle sweep takes ~5 s.
			expect(elapsed).toBeGreaterThanOrEqual(SLOW_RESPONSE_MS - 50);
			expect(elapsed).toBeLessThan(3_000);
		} finally {
			agent.destroy();
		}
	});

	it('refuses new connections once it starts draining', async () => {
		const { server, origin, slowRequestStarted } = await startServer();
		const agent = new Agent({ keepAlive: false });

		try {
			const pending = sendRequest(origin, '/slow', agent);
			await slowRequestStarted;

			const drained = drainServer(server, { log: () => {} });
			const lateAgent = new Agent({ keepAlive: false });
			await expect(sendRequest(origin, '/fast', lateAgent)).rejects.toThrow(
				'ECONNREFUSED',
			);
			lateAgent.destroy();

			const response = await pending;
			await drained;
			expect(response.body).toBe('slow done');
		} finally {
			agent.destroy();
		}
	});

	it('force-closes a request that outlives the bound', async () => {
		const { server, origin, slowRequestStarted } = await startServer();
		const agent = new Agent({ keepAlive: true });

		try {
			const pending = sendRequest(origin, '/slow', agent);
			await slowRequestStarted;

			const startedAt = Date.now();
			await drainServer(server, { timeoutMs: 100, log: () => {} });

			// Pin the 100 ms bound: a regression that force-closes at the 5 s
			// default still passes against `SHUTDOWN_TIMEOUT_MS`.
			expect(Date.now() - startedAt).toBeLessThan(1_000);
			await expect(pending).rejects.toThrow('socket hang up');
		} finally {
			agent.destroy();
		}
	});

	it('drains and exits 0 when SIGTERM arrives', async () => {
		const { server, origin } = await startServer();
		const agent = new Agent({ keepAlive: true });
		const exit = vi.fn<(code: number) => void>();
		const dispose = installGracefulShutdown(server, { exit, log: () => {} });

		try {
			const completed = await sendRequest(origin, '/fast', agent);
			expect(completed.status).toBe(200);

			expect(process.emit('SIGTERM')).toBe(true);
			await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0), {
				timeout: 2_000,
			});
			expect(server.node?.server?.listening).toBe(false);
		} finally {
			dispose();
			agent.destroy();
		}
	});

	it('wires the drain into the production server entry', () => {
		// srvx's own `gracefulShutdown` only calls `close()`, which waits on
		// keep-alive sockets (#2580); `server.ts` must opt out and install this
		// drain. Without this pin, deleting either line leaves the suite green.
		const source = readFileSync(
			new URL('../server.ts', import.meta.url),
			'utf8',
		);
		expect(source).toMatch(/gracefulShutdown:\s*false/);
		expect(source).toMatch(/installGracefulShutdown\(\s*server\b/);
	});
});
