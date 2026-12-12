import { fileURLToPath } from 'node:url';

import { serve } from 'srvx';
import { staticMiddleware as createStaticMiddleware } from 'srvx/static';

// #1758: the built server bundle is imported through the `#server-build`
// package-imports alias so the dedicated tsconfig.server.json can typecheck
// this file without dragging build output into the program. Node resolves the
// alias's `default` condition to `./dist/server/server.js` at runtime; the
// `types` condition (resolved only by tsc) points at types/server-build.d.ts.
import handler, {
	redirectToCanonicalHost,
	secureResponse,
	validateRuntimeEnv,
} from '#server-build';

import { installGracefulShutdown } from './server-shutdown.ts';

validateRuntimeEnv();

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT ?? 3000);

const staticFileHandler = createStaticMiddleware({
	dir: `${__dirname}/dist/client`,
});

const { resolveTrustProxyFromEnv } = await import('./trust-proxy.ts');

const trustProxy = await resolveTrustProxyFromEnv();

const server = serve({
	port,
	hostname: process.env.HOST ?? '0.0.0.0',
	trustProxy,
	// #2580: srvx's built-in drain only calls `close()`, so a keep-alive socket
	// that becomes idle while draining holds the process until its keep-alive
	// timeout. Own the drain instead: sweep idle sockets, then force-close at a
	// 5 s bound and exit 0.
	gracefulShutdown: false,
	middleware: [
		(request, next) =>
			secureResponse(() => redirectToCanonicalHost(request) ?? next()),
		staticFileHandler,
	],
	fetch: (request) => handler.fetch(request),
});

installGracefulShutdown(server);

await server.ready();

console.log(`front standalone server listening on http://localhost:${port}`);
