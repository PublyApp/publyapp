import {
	expect,
	test,
	type APIRequestContext,
	type APIResponse,
	type Browser,
	type BrowserContext,
	type Page,
	type PlaywrightWorkerArgs,
	type Request,
	type TestInfo,
} from '@playwright/test';

import { SESSION_VALIDATION_TIMEOUT_MS } from '@org/shared-ts/lib/session-validation';

import { FRONT_URL } from './helpers/compose-env';
import { loginAsStaffAdmin } from './helpers/login';

const EMPTY_STORAGE_STATE = {
	cookies: [],
	origins: [],
};

const AUTHED_CHROME_MARKERS = [
	'data-mode="authed"',
	'data-testid="app-shell-rail"',
	'data-testid="app-shell-topbar"',
];

const BONE = 'div|aria-hidden,class|aria-hidden=true';
const BOX = 'div|class|';
const RAIL_ENTRY = [BOX, BONE];
// An icon and a text line, each in its box.
const PANEL_ENTRY = [BOX, BONE, BOX, BONE];

// Every element the neutral shell may serve for `/staff/staff-users`, as
// `tag|sorted attribute names|data-*/aria-*/inert values`. Pinning the whole
// inventory (not a count or a byte length) rejects any extra element or
// attribute — an `<iframe>`, a tenant logo in `style`/`title`, a URL-derived
// `data-*` — while staying robust to class-string length: the shared frame's
// skeleton boxes plus 25 aria-hidden bones.
const EXPECTED_NEUTRAL_SHELL_INVENTORY = [
	'div|aria-hidden,class,data-slot,data-testid,inert|aria-hidden=true,data-slot=app-shell,data-testid=neutral-authed-shell,inert=',
	// Rail: the home mark, then one glyph per entry.
	'div|class,data-slot,data-testid|data-slot=app-shell-rail,data-testid=neutral-authed-shell-rail',
	...RAIL_ENTRY,
	...RAIL_ENTRY,
	...RAIL_ENTRY,
	...RAIL_ENTRY,
	...RAIL_ENTRY,
	// Side panel: its group, the title, then an icon and a label per entry.
	'div|class,data-slot,id|data-slot=app-shell-panel',
	BOX,
	BOX,
	BOX,
	BONE,
	...PANEL_ENTRY,
	...PANEL_ENTRY,
	...PANEL_ENTRY,
	...PANEL_ENTRY,
	// The body, then the top bar: its backdrop, phone menu, panel toggle,
	// separator, breadcrumb, then theme, separator and the account chip.
	'div|class,data-slot|data-slot=app-shell-body',
	BONE,
	'header|class,data-testid|data-testid=neutral-authed-shell-topbar',
	BONE,
	BOX,
	BOX,
	BONE,
	BOX,
	BONE,
	BOX,
	BONE,
	BOX,
	BOX,
	BONE,
	BOX,
	BONE,
	BONE,
	'main|class,data-scroll-restoration-id,data-slot|data-scroll-restoration-id=app-shell-main,data-slot=app-shell-main',
	'div|aria-hidden,class,data-testid|aria-hidden=true,data-testid=authed-route-content-skeleton',
	BOX,
	BONE,
	BONE,
	BONE,
	BONE,
	'script|nonce|',
];

type MatrixCase = {
	name: string;
	path: string;
	status: number;
	cookie?: string;
	location?: RegExp;
};

test.use({ storageState: EMPTY_STORAGE_STATE });

const expectNoAuthedChrome = (html: string) => {
	for (const marker of AUTHED_CHROME_MARKERS) {
		expect(html).not.toContain(marker);
	}
};

const isValidationRequest = (request: Request) =>
	request.method() === 'GET' &&
	new URL(request.url()).pathname.endsWith('/auth/redirect-code');

type StaleCookieCase = { cookie?: string; name: string; path: string };

type GeometryCase = { pathname: string; sidebarOpen: boolean; width: number };

type FailureCase =
	| 'aborted'
	| 'server 500'
	| 'malformed response'
	| 'disconnected'
	| 'held past timeout';

type NeutralShellFacts = {
	allHiddenWithFill: boolean;
	count: number;
	forbiddenElements: number;
	inventory: string[];
	text: string | null;
};

// #1641 r4: the `held past timeout` case uses a double bound to prove the
// Retry button appeared because the production timeout fired, not because of
// an immediate rejection. The floor (`SESSION_VALIDATION_FLOOR_MS` = 15s) is
// well below the production timeout (`SESSION_VALIDATION_TIMEOUT_MS` = 20s,
// imported from `@org/shared-ts/lib/session-validation`) but well above any
// immediate rejection (<1s). The ceiling (`SESSION_VALIDATION_CEILING_MS` = 35s)
// handles load variance while still distinguishing 20s from 1s.
const SESSION_VALIDATION_FLOOR_MS = Math.max(
	SESSION_VALIDATION_TIMEOUT_MS - 5_000,
	5_000,
);
const SESSION_VALIDATION_CEILING_MS = SESSION_VALIDATION_TIMEOUT_MS + 15_000;
const HELD_PAST_TIMEOUT_BUDGET_MS = 40_000;

/** The `/staff` prefix matrix: none of these may serve authenticated chrome. */
const runUnvalidatedCookieMatrix = async (request: APIRequestContext) => {
	const cases: readonly MatrixCase[] = [
		{
			name: 'no cookie on a known authed route',
			path: '/staff/staff-users',
			status: 307,
			location: /\/login\?rto=%2Fstaff%2Fstaff-users$/,
		},
		{
			name: 'no cookie on an unknown staff path',
			path: '/staff/users',
			status: 404,
		},
		{
			name: 'no cookie on another unknown staff path',
			path: '/staff/not-a-route',
			status: 404,
		},
		{
			name: 'no cookie on a lookalike public path',
			path: '/staffing',
			status: 404,
		},
		{
			name: 'forged staff token',
			path: '/staff/staff-users',
			cookie: 'publyapp-session_token=s:forged',
			status: 200,
		},
		{
			name: 'validly formatted forged staff and tenant hints',
			path: '/staff/staff-users',
			cookie: 'publyapp-session_token=s:forged-staff+t:forged-tenant',
			status: 200,
		},
		{
			name: 'expired token',
			path: '/staff/staff-users',
			cookie: 'publyapp-session_token=s:expired',
			status: 200,
		},
		{
			name: 'empty scoped token',
			path: '/staff/staff-users',
			cookie: 'publyapp-session_token=s:',
			status: 200,
		},
		{
			name: 'malformed raw legacy token',
			path: '/staff/staff-users',
			cookie: 'publyapp-session_token=forged-legacy',
			status: 200,
		},
	];

	for (const matrixCase of cases) {
		const response = await request.get(matrixCase.path, {
			headers: matrixCase.cookie ? { cookie: matrixCase.cookie } : undefined,
			maxRedirects: 0,
		});
		const html = await response.text();

		expect(response.status(), matrixCase.name).toBe(matrixCase.status);
		if (matrixCase.location) {
			expect(response.headers().location, matrixCase.name).toMatch(
				matrixCase.location,
			);
		}
		expectNoAuthedChrome(html);
	}
};

/** A stale or junk cookie on an unknown authed-prefix path must never start a
 * session validation: the 404 has to stay genuine. */
const runStaleCookieCase = async (
	context: BrowserContext,
	page: Page,
	matrixCase: StaleCookieCase,
) => {
	await context.clearCookies();
	if (matrixCase.cookie) {
		await context.addCookies([
			{
				name: 'publyapp-session_token',
				url: FRONT_URL,
				value: matrixCase.cookie,
			},
		]);
	}

	const validationRequests: string[] = [];
	page.on('request', (request) => {
		if (isValidationRequest(request)) {
			validationRequests.push(request.url());
		}
	});

	const response = await page.goto(matrixCase.path, {
		waitUntil: 'domcontentloaded',
	});
	expect(response?.status(), matrixCase.name).toBe(404);

	await expect(page.getByTestId('view-404'), matrixCase.name).toBeVisible();
	await page.waitForLoadState('networkidle');

	expect(validationRequests, matrixCase.name).toEqual([]);
	expect(new URL(page.url()).pathname, matrixCase.name).toBe(matrixCase.path);
	expectNoAuthedChrome(await page.content());
};

/** A genuine session cold-loads the authenticated shell without a hydration
 * error. */
const runGenuineSession = async (page: Page) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (error) => {
		pageErrors.push(error.message);
	});

	await loginAsStaffAdmin(page);
	await page.goto('/staff/staff-users');

	await expect(page).toHaveURL(/\/staff\/staff-users(?:[?#].*)?$/);
	await expect(page.getByTestId('app-shell-shell')).toHaveAttribute(
		'data-mode',
		'authed',
	);
	await expect(page.getByTestId('app-shell-rail')).toBeVisible();
	await expect(page.getByTestId('app-shell-topbar')).toBeVisible();
	expect(pageErrors).toEqual([]);
};

type ServedPage = { html: string; nonce: string };

const readServedPage = async (response: APIResponse): Promise<ServedPage> => ({
	html: await response.text(),
	nonce:
		/'nonce-([^']+)'/.exec(
			response.headers()['content-security-policy'] ?? '',
		)?.[1] ?? '',
});

/** Serialised inside the browser: no closure over this module. */
const extractNeutralSubtreesInPage = ({
	genuine,
	junk,
}: {
	genuine: ServedPage;
	junk: ServedPage;
}) => {
	const parser = new DOMParser();
	// Every response has its own CSP nonce by design. It is masked only when it
	// is the one that response announces: any other value fails the comparison.
	const extractNeutralShell = ({ html, nonce }: ServedPage) => {
		const shell = parser
			.parseFromString(html, 'text/html')
			.querySelector('[data-testid="neutral-authed-shell"]');
		for (const script of shell?.querySelectorAll('script') ?? []) {
			if (nonce !== '' && script.getAttribute('nonce') === nonce) {
				script.setAttribute('nonce', 'masked');
			}
		}
		return shell?.outerHTML;
	};

	return {
		genuine: extractNeutralShell(genuine),
		junk: extractNeutralShell(junk),
	};
};

/** Serialised inside the browser: no closure over this module. */
const readNeutralShellFactsInPage = (html: string): NeutralShellFacts => {
	const shell = new DOMParser()
		.parseFromString(html, 'text/html')
		.querySelector('[data-testid="neutral-authed-shell"]');
	const elements = shell ? [shell, ...shell.querySelectorAll('*')] : [];
	const describe = (element: Element) => {
		const attributes = Array.from(element.attributes);
		const names = attributes.map((attribute) => attribute.name).sort();
		const pinned = attributes
			.filter(
				(attribute) =>
					attribute.name.startsWith('data-') ||
					attribute.name.startsWith('aria-') ||
					attribute.name === 'inert' ||
					attribute.name === 'hidden',
			)
			.map((attribute) => `${attribute.name}=${attribute.value}`)
			.sort();
		return `${element.tagName.toLowerCase()}|${names.join(',')}|${pinned.join(',')}`;
	};
	const boneElements = Array.from(
		shell?.querySelectorAll('div.animate-pulse') ?? [],
	);
	return {
		inventory: elements.map(describe),
		count: boneElements.length,
		allHiddenWithFill: boneElements.every(
			(bone) =>
				bone.getAttribute('aria-hidden') === 'true' &&
				bone.classList.contains('bg-foreground/10'),
		),
		// The one script is the router's scroll restoration: listed in the
		// inventory, its source is not visible text.
		text: shell
			? elements
					.filter((element) => element.tagName !== 'SCRIPT')
					.flatMap((element) => Array.from(element.childNodes))
					.filter((node) => node.nodeType === Node.TEXT_NODE)
					.map((node) => node.textContent ?? '')
					.join('')
					.trim()
			: null,
		forbiddenElements:
			shell?.querySelectorAll('a,button,img,svg,nav,input,select,textarea')
				.length ?? 0,
	};
};

const expectNeutralShellStructure = (facts: NeutralShellFacts) => {
	expect(facts.inventory).toEqual(EXPECTED_NEUTRAL_SHELL_INVENTORY);
	expect(facts.count).toBe(25);
	expect(facts.allHiddenWithFill).toBe(true);
	expect(facts.text).toBe('');
	expect(facts.forbiddenElements).toBe(0);
};

/** The neutral shell served to a genuine and to a junk cookie is byte-identical
 * and carries no chrome. */
const runNeutralSubtrees = async ({
	context,
	page,
	playwright,
}: {
	context: BrowserContext;
	page: Page;
	playwright: PlaywrightWorkerArgs['playwright'];
}) => {
	await loginAsStaffAdmin(page);
	const genuineResponse = await context.request.get('/staff/staff-users');
	const genuine = await readServedPage(genuineResponse);

	const junkContext = await playwright.request.newContext({
		baseURL: new URL(page.url()).origin,
		extraHTTPHeaders: {
			cookie: 'publyapp-session_token=s:forged',
		},
		ignoreHTTPSErrors: true,
	});
	const junkResponse = await junkContext.get('/staff/staff-users');
	const junk = await readServedPage(junkResponse);
	await junkContext.dispose();

	expect(genuineResponse.status()).toBe(200);
	expect(junkResponse.status()).toBe(200);
	expectNoAuthedChrome(genuine.html);
	expectNoAuthedChrome(junk.html);
	const neutralSubtrees = await page.evaluate(extractNeutralSubtreesInPage, {
		genuine,
		junk,
	});
	expect(neutralSubtrees.genuine).toBeDefined();
	expect(neutralSubtrees.junk).toBe(neutralSubtrees.genuine);
	// The neutral shell is 25 aria-hidden bones: 21 from the shell (rail,
	// secondary panel, top bar) and 4 from the route content skeleton. Pin
	// the structure rather than a byte count, so a bone's markup change does
	// not fail this security spec for the wrong reason.
	const shellFacts = await page.evaluate(
		readNeutralShellFactsInPage,
		neutralSubtrees.genuine ?? '',
	);
	expectNeutralShellStructure(shellFacts);
};

/** A junk cookie redirects from neutral chrome without ever mounting the
 * authenticated shell. */
const runJunkRedirect = async (context: BrowserContext, page: Page) => {
	await context.addCookies([
		{
			name: 'publyapp-session_token',
			value: 's:forged',
			url: FRONT_URL,
		},
	]);
	await page.addInitScript(() => {
		const mountedModes: string[] = [];
		Object.defineProperty(window, '__publyMountedShellModes', {
			configurable: true,
			value: mountedModes,
		});
		const captureShellMode = () => {
			const mode = document
				.querySelector('[data-mode]')
				?.getAttribute('data-mode');
			if (mode) {
				mountedModes.push(mode);
			}
		};
		new MutationObserver(captureShellMode).observe(document, {
			attributes: true,
			childList: true,
			subtree: true,
		});
		document.addEventListener('DOMContentLoaded', captureShellMode, {
			once: true,
		});
	});

	await page.goto('/staff/staff-users');

	await expect(page).toHaveURL(
		(url) =>
			url.pathname === '/login' &&
			url.searchParams.get('rto') === '/staff/staff-users',
	);
	const mountedModes = await page.evaluate(
		() =>
			(
				window as typeof window & {
					__publyMountedShellModes?: string[];
				}
			).__publyMountedShellModes ?? [],
	);
	expect(mountedModes).not.toContain('authed');
};

type FailureDispatch = {
	failureCase: FailureCase;
	firstRequestBlocked: Promise<void>;
	isRecoveryEnabled: () => boolean;
	onFailedAttempt: () => void;
	onSuccessfulAttempt: () => void;
};

/** Deterministic route answers per failure case; recovery lets the real
 * request through once the Retry button was activated. */
const installFailureRoute = async (
	context: BrowserContext,
	dispatch: FailureDispatch,
) => {
	await context.route('**/auth/redirect-code**', async (route) => {
		if (route.request().method() !== 'GET') {
			await route.fallback();
			return;
		}

		if (dispatch.isRecoveryEnabled()) {
			dispatch.onSuccessfulAttempt();
			await route.continue();
			return;
		}

		dispatch.onFailedAttempt();
		if (dispatch.failureCase === 'held past timeout') {
			await dispatch.firstRequestBlocked;
			await route.abort('timedout');
			return;
		}

		if (dispatch.failureCase === 'aborted') {
			await route.abort('aborted');
			return;
		}

		if (dispatch.failureCase === 'server 500') {
			await route.fulfill({
				contentType: 'application/problem+json',
				json: {
					detail: 'Deterministic validation failure',
					status: 500,
					title: 'Internal Server Error',
				},
				status: 500,
			});
			return;
		}

		if (dispatch.failureCase === 'malformed response') {
			await route.fulfill({
				body: '{"redirectCode":',
				contentType: 'application/json',
				status: 200,
			});
			return;
		}

		await route.abort('internetdisconnected');
	});
};

/** One session-validation failure shape: a neutral accessible Retry appears,
 * recovers when the API returns, and never serves authenticated chrome. */
const runFailureCase = async (
	browser: Browser,
	context: BrowserContext,
	page: Page,
	testInfo: TestInfo,
	failureCase: FailureCase,
) => {
	// See the block-level comment above for why this single case gets
	// a budget above the 30s default. The other four cases in this
	// matrix inherit the default and are unchanged.
	if (failureCase === 'held past timeout') {
		testInfo.setTimeout(HELD_PAST_TIMEOUT_BUDGET_MS);
	}
	await loginAsStaffAdmin(page);
	const authenticatedState = await context.storageState();
	const baseURL = testInfo.project.use.baseURL;

	const caseContext = await browser.newContext({
		baseURL,
		ignoreHTTPSErrors: true,
		storageState: authenticatedState,
	});
	let failedAttemptCount = 0;
	let successfulAttemptCount = 0;
	let activeRequestCount = 0;
	let maximumActiveRequestCount = 0;
	let totalRequestCount = 0;
	let isRecoveryEnabled = false;
	let releaseFirstRequest: (() => void) | undefined;
	const firstRequestBlocked = new Promise<void>((resolve) => {
		releaseFirstRequest = resolve;
	});

	await installFailureRoute(caseContext, {
		failureCase,
		firstRequestBlocked,
		isRecoveryEnabled: () => isRecoveryEnabled,
		onFailedAttempt: () => {
			failedAttemptCount += 1;
		},
		onSuccessfulAttempt: () => {
			successfulAttemptCount += 1;
		},
	});
	const casePage = await caseContext.newPage();
	const activeRequests = new Set<Request>();
	casePage.on('request', (request) => {
		if (!isValidationRequest(request)) {
			return;
		}

		totalRequestCount += 1;
		activeRequests.add(request);
		activeRequestCount = activeRequests.size;
		maximumActiveRequestCount = Math.max(
			maximumActiveRequestCount,
			activeRequestCount,
		);
	});
	const markRequestSettled = (request: Request) => {
		if (!isValidationRequest(request)) {
			return;
		}

		activeRequests.delete(request);
		activeRequestCount = activeRequests.size;
	};
	casePage.on('requestfailed', markRequestSettled);
	casePage.on('requestfinished', markRequestSettled);

	await casePage.goto('/staff/staff-users', {
		waitUntil: 'domcontentloaded',
	});
	await expect
		.poll(() => failedAttemptCount, {
			message: `${failureCase}: validation GET started`,
		})
		.toBe(1);

	const retry = casePage.getByRole('button', { name: 'Retry' });

	// #1641 r4: double bound for `held past timeout`. The Retry button
	// must NOT appear before the floor, proving it appeared because the
	// production timeout fired (20s), not because of an immediate
	// rejection (aborted, 500, etc. would appear in <1s). The floor is
	// well below the 20s timeout but well above any immediate rejection,
	// so those would violate it. The ceiling must hold under load while
	// still distinguishing 20s from 1s. For the other four cases, the
	// button appears immediately (no timeout involved), so only the
	// ceiling applies.
	if (failureCase === 'held past timeout') {
		const floorStart = Date.now();
		while (Date.now() - floorStart < SESSION_VALIDATION_FLOOR_MS) {
			await expect(
				retry,
				`${failureCase}: Retry must not appear before floor`,
			).not.toBeVisible();
			await casePage.waitForTimeout(200);
		}
	}

	await expect(
		retry,
		`${failureCase}: Retry must appear after production timeout (${SESSION_VALIDATION_TIMEOUT_MS}ms)`,
	).toBeVisible({
		timeout: SESSION_VALIDATION_CEILING_MS,
	});
	// Release the route handler immediately after the Retry button appears.
	// This proves the 20s production timeout fired (button appears at ~21s),
	// not that the test manually released control early.
	if (releaseFirstRequest) {
		releaseFirstRequest();
	}
	await expect
		.poll(() => activeRequestCount, {
			message: `${failureCase}: failed validation request was cancelled`,
		})
		.toBe(0);
	await expect(casePage.getByTestId('neutral-authed-recovery')).toBeVisible();
	await expect(casePage.getByTestId('neutral-authed-shell')).toHaveCount(0);
	await expect(casePage.getByTestId('app-shell-shell')).toHaveCount(0);
	// The only link on this screen is the always-rendered "Back to home"
	// control (PR #997 finding 3) — it must never be hidden, including
	// during a goto-driven (not reload-driven) recovery flow like this one.
	const homeLink = casePage.getByRole('link', { name: 'Back to home' });
	await expect(casePage.getByRole('link')).toHaveCount(1);
	await expect(homeLink).toBeVisible();
	await expect(homeLink).toHaveAttribute('href', '/');
	expect(
		await retry.locator('xpath=ancestor-or-self::*[@inert]').count(),
		failureCase,
	).toBe(0);
	expect(
		await retry
			.locator('xpath=ancestor-or-self::*[@aria-hidden="true"]')
			.count(),
		failureCase,
	).toBe(0);

	await retry.focus();
	await expect(retry).toBeFocused();

	isRecoveryEnabled = true;
	await casePage.keyboard.press('Enter');

	await expect(casePage.getByTestId('app-shell-shell')).toBeVisible({
		timeout: 15_000,
	});
	expect(failedAttemptCount, failureCase).toBe(1);
	expect(successfulAttemptCount, failureCase).toBe(1);
	expect(totalRequestCount, failureCase).toBe(2);
	expect(maximumActiveRequestCount, failureCase).toBe(1);

	await caseContext.close();
};

/** Serialised inside the browser: no closure over this module. The boxes of
 * the frame: regions, rail entries, the visible side-panel entries, and the top
 * bar's controls (all but the breadcrumb, whose text is the page's own). */
const readFrameGeometryInPage = (shell: Element) => {
	const read = (selector: string) =>
		Array.from(shell.querySelectorAll(selector))
			.filter((element) =>
				element.checkVisibility({ visibilityProperty: true }),
			)
			.map((element) => element.getBoundingClientRect())
			.filter((bounds) => bounds.width > 0)
			.map(({ height, left, top, width }) => ({ height, left, top, width }));

	return {
		body: read(':scope > [data-slot="app-shell-body"]'),
		main: read('main'),
		panel: read(':scope > [data-slot="app-shell-panel"]'),
		panelEntries: read(
			'[data-slot="app-shell-panel"] > div > :not(:first-child), [data-list-panel-group="team"] button',
		),
		rail: read(':scope > [data-slot="app-shell-rail"]'),
		railEntries: read('[data-slot="app-shell-rail"] > *'),
		topbar: read(':scope > [data-slot="app-shell-body"] > header'),
		// The phone menu, the left cluster but its last box (the breadcrumb), the right cluster (a menu trigger sits one level down, in a `contents` wrapper).
		topbarControls: read(
			':scope > [data-slot="app-shell-body"] > header > :first-child, :scope > [data-slot="app-shell-body"] > header > :nth-last-child(2) > :not(:last-child), :scope > [data-slot="app-shell-body"] > header > :last-child > *, :scope > [data-slot="app-shell-body"] > header > :last-child > .contents > *',
		),
	};
};

/** The neutral shell's geometry must match the hydrated shell's at every
 * viewport and sidebar state. */
const runGeometryCase = async (page: Page, matrixCase: GeometryCase) => {
	const sidebarLabel = matrixCase.sidebarOpen ? 'open' : 'closed';
	await loginAsStaffAdmin(page);
	await page.setViewportSize({
		height: 900,
		width: matrixCase.width,
	});
	// The server reads the choice from this cookie, so both frames start in it.
	await page.context().addCookies([
		{
			name: 'publyapp-panel',
			url: FRONT_URL,
			value: matrixCase.sidebarOpen ? 'open' : 'closed',
		},
	]);

	let releaseValidation: (() => void) | undefined;
	const validationBlocked = new Promise<void>((resolve) => {
		releaseValidation = resolve;
	});
	const validationRequest = page.waitForRequest(
		(request) => isValidationRequest(request),
		{
			timeout: 30_000,
		},
	);
	await page.route('**/auth/redirect-code**', async (route) => {
		await validationBlocked;
		await route.continue();
	});

	await page.goto(matrixCase.pathname, {
		waitUntil: 'domcontentloaded',
	});
	await expect(page.getByTestId('neutral-authed-shell')).toBeVisible();
	await expect(
		validationRequest,
		`${matrixCase.pathname} ${matrixCase.width}px did not validate the session`,
	).resolves.toBeTruthy();

	const neutralGeometry = await page
		.getByTestId('neutral-authed-shell')
		.evaluate(readFrameGeometryInPage);

	if (!releaseValidation) {
		throw new Error('the session-validation gate was not initialized');
	}
	releaseValidation();
	await expect(page.getByTestId('app-shell-shell')).toBeVisible();
	// The arrived page, not the links and bones that stand in for it. The panel
	// exists from 768px up, closed or not; the dashboard's has no page group.
	if (matrixCase.width >= 768 && matrixCase.pathname !== '/staff') {
		await expect(page.locator('[data-list-panel-group="team"]')).toBeAttached();
	}
	await expect(
		page.locator('[data-testid="app-shell-user-menu-trigger"]:visible'),
	).toContainText('Staff Admin');
	const hydratedGeometry = await page
		.getByTestId('app-shell-shell')
		.evaluate(readFrameGeometryInPage);

	expect(
		hydratedGeometry,
		`${matrixCase.pathname} at ${matrixCase.width}px with sidebar ${sidebarLabel}`,
	).toEqual(neutralGeometry);
};

test.describe('SSR auth shell', { tag: ['@security', '@997'] }, () => {
	test('SSR never serves authenticated chrome from an unvalidated cookie or a /staff prefix', async ({
		request,
	}) => {
		await runUnvalidatedCookieMatrix(request);
	});

	// #1641: each matrix case owns its own test so a future failure names the
	// culprit. `_authed-layout`'s own `beforeLoad` applies the same
	// `hasExactAuthedRouteMatch` guard the root already applies (PR #997
	// finding 1), so none of these cases may redirect away from an unknown
	// path. The matrix itself is unchanged (8 cookie/path shapes); only the
	// loop that ran them inside one test has been lifted to generate one
	// test() per case.
	const staleCookieCases: readonly StaleCookieCase[] = [
		{
			cookie: undefined,
			name: 'no cookie on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 's:',
			name: 'empty scoped token on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 'forged-legacy',
			name: 'malformed raw legacy token on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 't:forged-tenant',
			name: 'cross-scope tenant-only token on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 's:forged',
			name: 'forged staff token on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 's:expired',
			name: 'expired staff token on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 's:forged-staff+t:forged-tenant',
			name: 'validly formatted forged staff and tenant hints on unknown staff path',
			path: '/staff/not-a-route',
		},
		{
			cookie: 's:forged',
			name: 'forged staff token on a lookalike public path',
			path: '/staffing',
		},
	];

	for (const matrixCase of staleCookieCases) {
		test(`hydration never validates stale cookies on unknown authed-prefix paths, so 404 stays genuine (${matrixCase.name})`, async ({
			context,
			page,
		}) => {
			await runStaleCookieCase(context, page, matrixCase);
		});
	}

	test('a genuine session cold-loads the authenticated shell without a hydration error', async ({
		page,
	}) => {
		await runGenuineSession(page);
	});

	test('genuine and junk cookies receive byte-identical neutral served subtrees', async ({
		context,
		page,
		playwright,
	}) => {
		await runNeutralSubtrees({ context, page, playwright });
	});

	test('a junk session cookie redirects from neutral chrome without mounting the authenticated shell', async ({
		context,
		page,
	}) => {
		await runJunkRedirect(context, page);
	});

	// #1641: each failure shape owns its own test so a future failure names
	// the culprit, and no single test leans on a tripled budget. The matrix is
	// unchanged (5 failure shapes); only the loop that ran them inside one test
	// has been lifted to generate one test() per case. The pre-existing
	// `test.setTimeout(90_000)` is removed: once split, each case keeps the
	// default 30s envelope for a single recovery flow.
	const failureCases: readonly FailureCase[] = [
		'aborted',
		'server 500',
		'malformed response',
		'disconnected',
		'held past timeout',
	];

	for (const failureCase of failureCases) {
		test(`session-validation failures expose an accessible neutral Retry and recover when the API returns (${failureCase})`, async ({
			browser,
			context,
			page,
		}, testInfo) => {
			await runFailureCase(browser, context, page, testInfo, failureCase);
		});
	}

	// #1639: each matrix case owns its own test so a future failure names the
	// culprit, and no single 30s envelope stretches across all twelve page
	// loads. The matrix itself is unchanged (3 widths × 2 paths × 2 sidebar
	// states = 12 cases, plus the redirect-only `/staff`); only the loop that ran them inside one test has been
	// lifted to generate one test() per case.
	const geometryCases: readonly GeometryCase[] = [
		// Where a staff sign-in lands: a redirect to the dashboard.
		{ pathname: '/staff', sidebarOpen: true, width: 1440 },
		{ pathname: '/staff', sidebarOpen: false, width: 1440 },
		{ pathname: '/staff/roles', sidebarOpen: true, width: 390 },
		{ pathname: '/staff/roles', sidebarOpen: false, width: 390 },
		{ pathname: '/staff/staff-users', sidebarOpen: true, width: 390 },
		{ pathname: '/staff/staff-users', sidebarOpen: false, width: 390 },
		{ pathname: '/staff/roles', sidebarOpen: true, width: 800 },
		{ pathname: '/staff/roles', sidebarOpen: false, width: 800 },
		{ pathname: '/staff/staff-users', sidebarOpen: true, width: 800 },
		{ pathname: '/staff/staff-users', sidebarOpen: false, width: 800 },
		{ pathname: '/staff/roles', sidebarOpen: true, width: 1440 },
		{ pathname: '/staff/roles', sidebarOpen: false, width: 1440 },
		{ pathname: '/staff/staff-users', sidebarOpen: true, width: 1440 },
		{ pathname: '/staff/staff-users', sidebarOpen: false, width: 1440 },
	];

	for (const matrixCase of geometryCases) {
		const sidebarLabel = matrixCase.sidebarOpen ? 'open' : 'closed';
		test(`neutral authenticated geometry matches the hydrated shell (${matrixCase.pathname}, ${matrixCase.width}px, sidebar ${sidebarLabel})`, async ({
			page,
		}) => {
			await runGeometryCase(page, matrixCase);
		});
	}
});
