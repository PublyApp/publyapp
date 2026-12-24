import { expect, test, type Page, type TestInfo } from '@playwright/test';

import {
	API_BASE_URL,
	getSessionTokenFromBrowser,
	isApiPath,
} from './helpers/api';
import {
	DRAWER_FORM_CALL_SITES,
	type DrawerFormCallSiteId,
} from './helpers/drawer-form-call-sites';
import {
	loginAsStaffAdmin,
	loginAsTenantUser,
	SINGLE_TENANT_USER_CREDENTIALS,
	TENANT_ADMIN_CREDENTIALS,
} from './helpers/login';
import { waitForBoundingBoxToSettle } from './helpers/settle';

/**
 * #990 / PR #1054 browser-side guard. Earlier source-level checks could prove
 * the authored parent chain and rule order, but not the effective cascade:
 * higher specificity or Tailwind utilities could still turn the real form or
 * body back into an unconstrained block and clip the footer.
 *
 * This spec follows role-icon-picker-pin-geometry.spec.ts's live-route
 * pattern. It opens every inventoried REAL DrawerForm call site against the
 * real docker-compose `front` container at both baseline and short viewports,
 * then measures their actual DOM and computed CSS in the ordinary `chromium`
 * project. It never mirrors the drawer with `page.setContent()` and never
 * reads a possibly stale `dist/` stylesheet. The small mock below is
 * deliberately local: each e2e spec owns the exact network contract needed by
 * its real routes.
 */

const TENANT_ID = '0197b8f0-3333-7ccc-8ccc-cccccccccccc';
const ROLE_ID = '0197b8f0-4444-7ccc-8ccc-cccccccccccc';
const STAFF_USER_ID = '0197b8f0-5555-7ccc-8ccc-cccccccccccc';
const FORCED_CONTENT_HEIGHT = 1_200;
const GEOMETRY_EPSILON = 0.5;
const DRAWER_VIEWPORTS = [
	{ name: 'baseline', width: 900, height: 600 },
	// Keep width fixed to isolate height-dependent cascade defects. 560px is
	// below the review mutation's 599px ceiling while retaining enough room for
	// a meaningful header/body/footer layout instead of a near-degenerate case.
	{ name: 'short', width: 900, height: 560 },
	// A second width closes the width blind spot: all the other samples share
	// one finite width, so a later author rule scoped to a narrow breakpoint
	// could override the form geometry, stay inactive in every measurement,
	// and still escape the CSS source assertion (which only models rule order).
	// 600px sits below the app's `sm` breakpoint (app.css uses
	// `@media (max-width: 639px)`), so any such narrow-breakpoint rule is live
	// here and the computed-style assertions below would see it.
	{ name: 'narrow', width: 600, height: 560 },
	// Round 21's IMPORTANT 3 + round 24's IMPORTANT 4: the source-level CSS
	// guard ranks only the UNCONDITIONAL selectors — which rule a
	// `min-width`-gated rule wins inside its viewport depends on the real
	// viewport, not the source. Round 24 closes the conditional side BY
	// CONSTRUCTION at the source lane (see `findConditionalDrawerFormGeometryRules`
	// in drawer-form-css.test.tsx: a conditional rule that changes the drawer
	// form's geometry is a violation regardless of which widths this lane
	// samples), so this spec verifies the real computed geometry rather than
	// chasing ever-more breakpoints. The 1024px sample sits above every
	// `min-width` app.css currently declares for the drawer, so a wide-
	// breakpoint rule that somehow shipped would be live here too.
	{ name: 'wide', width: 1024, height: 700 },
] as const;

type Rect = {
	bottom: number;
	height: number;
	left: number;
	right: number;
	top: number;
	width: number;
};

type FlexChainItem = {
	element: string;
	minHeight: string;
	parentDisplay: string;
};

type DrawerMeasurements = {
	bodyClientHeight: number;
	bodyOverflowY: string;
	bodyScrollHeight: number;
	bodyScrollTopAfter: number;
	bodyScrollTopBefore: number;
	drawerDisplay: string;
	flexChain: FlexChainItem[];
	footerAfterScroll: Rect;
	footerBeforeScroll: Rect;
	formClientHeight: number;
	formDisplay: string;
	formFlexDirection: string;
	formMinHeight: string;
	viewportHeight: number;
	viewportWidth: number;
};

const mockDrawerDependencies = async (page: Page): Promise<void> => {
	// A trailing single star cannot cross a path separator. `**` is required
	// so this handler owns both the tenant resource and its real sub-paths.
	await page.route('**/staff/tenants/**', async (route) => {
		const request = route.request();
		const url = request.url();

		if (request.method() !== 'GET') {
			await route.fallback();
			return;
		}

		if (isApiPath(url, `/staff/tenants/${TENANT_ID}`)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					tenantId: TENANT_ID,
					name: 'Acme Corporation',
					code: 'ACME',
					status: 'Active',
					usersCount: 12,
					maxUsers: 50,
					ownersCount: 2,
					pendingInvitationsCount: 0,
					expiringSoonInvitationsCount: 0,
					rolesCount: 0,
					logoUrl: null,
					legalName: 'Acme Corporation, Inc.',
					websiteUrl: 'https://www.acme.example/',
					lastActivityAt: '2020-06-01T09:00:00Z',
					createdAt: '2026-07-01T09:00:00Z',
					updatedAt: '2026-07-02T10:00:00Z',
				}),
			});
			return;
		}

		if (isApiPath(url, `/staff/tenants/${TENANT_ID}/roles`)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					data: [
						{
							id: ROLE_ID,
							name: 'Publishing',
							description: 'Can publish tenant content.',
							icon: null,
							tone: null,
							isDefault: false,
							userAccountCount: 3,
							permissionsCount: 4,
						},
					],
					nextCursor: null,
				}),
			});
			return;
		}

		if (isApiPath(url, `/staff/tenants/${TENANT_ID}/users`)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ data: [], nextCursor: null }),
			});
			return;
		}

		await route.fallback();
	});

	await page.route('**/staff/permissions/**', async (route) => {
		const request = route.request();

		if (
			request.method() !== 'GET' ||
			!isApiPath(request.url(), '/staff/permissions/scopes/tenant')
		) {
			await route.fallback();
			return;
		}

		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({}),
		});
	});

	await page.route('**/staff/users/**', async (route) => {
		const request = route.request();
		if (request.method() !== 'GET') {
			await route.fallback();
			return;
		}

		if (isApiPath(request.url(), `/staff/users/${STAFF_USER_ID}`)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					id: STAFF_USER_ID,
					email: 'alex@example.com',
					firstName: 'Alex',
					lastName: 'User',
					avatarUrl: null,
					isFullAccess: true,
					roles: ['Staff Owner'],
					status: 'Active',
					createdAt: '2026-07-01T09:00:00Z',
					updatedAt: '2026-07-02T10:00:00Z',
				}),
			});
			return;
		}

		if (isApiPath(request.url(), `/staff/users/${STAFF_USER_ID}/roles`)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ assignedRoles: [], maxRolesPerUser: 25 }),
			});
			return;
		}

		await route.fallback();
	});

	await page.route('**/staff/roles**', async (route) => {
		const request = route.request();
		if (
			request.method() !== 'GET' ||
			!isApiPath(request.url(), '/staff/roles')
		) {
			await route.fallback();
			return;
		}

		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ data: [], nextCursor: null }),
		});
	});
};

const openRoleCreateDrawer = async (page: Page): Promise<void> => {
	await loginAsStaffAdmin(page);
	await mockDrawerDependencies(page);
	await page.goto(`/staff/tenants/${TENANT_ID}/roles?new=1`);
	await expect(page.getByTestId('role-form-drawer')).toBeVisible({
		timeout: 10_000,
	});
};

const openInviteUserDrawer = async (page: Page): Promise<void> => {
	await loginAsStaffAdmin(page);
	await mockDrawerDependencies(page);
	await page.goto(`/staff/tenants/${TENANT_ID}/users?invite=1`);
	await expect(page.getByTestId('invite-tenant-user-drawer')).toBeVisible({
		timeout: 10_000,
	});
	// PR #979 introduced a Send gate that disables the footer submit until the
	// form holds a valid row, so the geometry assertions' trial click would time
	// out on the freshly opened (empty) invite form. Dirty it with one
	// deterministic valid email (same reason the role-edit drawer fills its
	// name), without touching what the assertions measure. Target the bound
	// field by its react-hook-form name: the role locator
	// `getByRole('textbox', { name: 'Email', exact: true })` resolves to two
	// controls inside this drawer, so `.fill()` can address a control that is
	// not the bound `rows.0.email` field and leave the real row email empty —
	// which keeps the Send gate (correctly) disabled. The name selector
	// addresses the single bound field deterministically.
	await page
		.getByTestId('invite-tenant-user-drawer')
		.locator('input[name="rows.0.email"]')
		.fill('invitee@example.com');
};

const openRoleEditDrawer = async (page: Page): Promise<void> => {
	await loginAsStaffAdmin(page);
	await mockDrawerDependencies(page);
	await page.goto(`/staff/tenants/${TENANT_ID}/roles?edit=${ROLE_ID}`);
	await expect(page.getByTestId('role-edit-details-drawer')).toBeVisible({
		timeout: 10_000,
	});
	// #1342 disables the footer submit while the form is pristine, so the
	// geometry assertions' trial click would time out on an untouched form.
	// Dirty the form with one deterministic edit (same reason link-companies
	// checks a picker row first) without touching what the assertions measure.
	await page
		.getByTestId('role-edit-details-drawer')
		.getByRole('textbox', { name: 'Role name' })
		.fill('Publishing (edited for geometry)');
};

const openChangeEmailDrawer = async (page: Page): Promise<void> => {
	await loginAsStaffAdmin(page);
	await mockDrawerDependencies(page);
	await page.goto(`/staff/staff-users/${STAFF_USER_ID}/edit`);
	await page.getByRole('button', { name: 'Change email' }).click();
	await expect(page.getByTestId('change-staff-user-email-dialog')).toBeVisible({
		timeout: 10_000,
	});
};

/** Throwaway roles created by openStaffRoleEditDrawer, deleted in the
 * suite's afterEach. Real rows beat a mock matrix here: the detail route
 * fans out to several role sub-endpoints and all of them must succeed
 * for the page (and therefore the drawer) to render. */
const createdStaffRoleIds: string[] = [];

const openStaffRoleEditDrawer = async (page: Page): Promise<void> => {
	await loginAsStaffAdmin(page);
	const token = await getSessionTokenFromBrowser(page, 'staff');
	expect(token, 'staff session token for the API').toBeDefined();
	const response = await page.request.post(`${API_BASE_URL}/staff/roles/`, {
		headers: token ? { 'X-Session-Token': token } : undefined,
		data: {
			name: `#990 geometry ${Date.now()}-${Math.random()
				.toString(36)
				.slice(2, 8)}`,
			description: 'Scroll-geometry fixture role',
			// Read-only permission satisfying the at-least-one-key create rule.
			permissions: ['staff.users.list_for_staff'],
		},
	});
	expect(response.status(), 'create throwaway role').toBe(201);
	const payload = (await response.json()) as { roleId?: string };
	expect(payload.roleId, 'created role id').toBeTruthy();
	const roleId = payload.roleId as string;
	createdStaffRoleIds.push(roleId);

	// This call site navigates to a route whose chunks are requested for the
	// FIRST time in the run (every other call site's routes were already pulled
	// in by earlier specs). On a cold stack that first chunk fetch plus the
	// page's four data queries once made this open outlast the shared 10s
	// budget, and the workaround was a blanket 25s visibility wait (#2260
	// FIX-FLAKY: a bigger number is not a fix — it raced the data and hid the
	// race behind a ceiling).
	//
	// The deterministic form is to wait for the PRECONDITION the drawer renders
	// on: the detail route fetches `GET /staff/roles/{id}` and the page
	// returns its skeleton until that resolves, so the drawer cannot be visible
	// before this response lands. A genuinely slow chunk delays that request
	// rather than silently truncating the observation, and the assertion below
	// keeps the same shared budget as every other call site.
	const detailFetched = page.waitForResponse(
		(response) =>
			isApiPath(response.url(), `/staff/roles/${roleId}`) &&
			response.request().method() === 'GET' &&
			response.status() === 200,
	);
	await page.goto(`/staff/roles/${roleId}?edit=1`);
	await detailFetched;
	await expect(page.getByTestId('staff-role-edit-details-drawer')).toBeVisible({
		timeout: 10_000,
	});
	// #1342 disables the footer submit while the form is pristine; dirty the
	// form so the geometry assertions can trial-click the action (see the
	// tenant edit drawer above).
	await page
		.getByTestId('staff-role-edit-details-drawer')
		.getByRole('textbox', { name: 'Role name' })
		.fill('Scroll-geometry fixture role (edited)');
};

const measureDrawer = async (
	page: Page,
	drawerTestId: string,
): Promise<DrawerMeasurements> => {
	const drawer = page.getByTestId(drawerTestId);
	await expect(drawer).toHaveCSS('translate', 'none');
	// Async content (e.g. the create-post limit counter, #2279) can still grow
	// the footer after the drawer is visible, which would make the before/after
	// footer rects differ for a reason unrelated to scrolling. Measure only
	// once the footer and the surface have stopped resizing.
	await waitForBoundingBoxToSettle(drawer);
	await waitForBoundingBoxToSettle(
		drawer.locator('[data-slot="drawer-footer"]'),
	);

	return drawer.evaluate(
		async (surface, forcedContentHeight): Promise<DrawerMeasurements> => {
			const drawerElement = surface as HTMLElement;
			const form = drawerElement.querySelector('form.publy-drawer-form');
			const body = drawerElement.querySelector('[data-slot="drawer-body"]');
			const footer = drawerElement.querySelector('[data-slot="drawer-footer"]');

			if (
				!(form instanceof HTMLFormElement) ||
				!(body instanceof HTMLElement) ||
				!(footer instanceof HTMLElement) ||
				!drawerElement.classList.contains('publy-drawer')
			) {
				throw new Error(
					'Missing the real drawer form, body, footer, or surface',
				);
			}

			const spacer = document.createElement('div');
			spacer.dataset.drawerScrollTestSpacer = '';
			spacer.setAttribute('aria-hidden', 'true');
			spacer.style.flex = `0 0 ${forcedContentHeight}px`;
			spacer.style.height = `${forcedContentHeight}px`;
			spacer.style.minHeight = `${forcedContentHeight}px`;
			body.append(spacer);

			await new Promise<void>((resolve) => {
				requestAnimationFrame(() => resolve());
			});

			const rectOf = (element: Element): Rect => {
				const rect = element.getBoundingClientRect();
				return {
					bottom: rect.bottom,
					height: rect.height,
					left: rect.left,
					right: rect.right,
					top: rect.top,
					width: rect.width,
				};
			};

			const flexChain: FlexChainItem[] = [];
			let current: HTMLElement = body;
			while (current !== drawerElement) {
				// Round 21's IMPORTANT 4: a `display: contents` ancestor generates
				// no principal box of its own, so it never participates as a flex
				// container — skip past it (and any further boxless ancestors) to
				// the nearest ancestor that actually generates one, exactly like
				// the source-level guard treats it as transparent.
				let parent = current.parentElement;
				while (
					parent instanceof HTMLElement &&
					getComputedStyle(parent).display === 'contents'
				) {
					parent = parent.parentElement;
				}
				if (!(parent instanceof HTMLElement)) {
					throw new Error(
						'Drawer body ancestor chain did not reach the surface',
					);
				}

				const style = getComputedStyle(current);
				flexChain.push({
					element:
						current.getAttribute('data-slot') ?? current.tagName.toLowerCase(),
					minHeight: style.minHeight,
					parentDisplay: getComputedStyle(parent).display,
				});
				current = parent;
			}

			const formStyle = getComputedStyle(form);
			const bodyStyle = getComputedStyle(body);
			const footerBeforeScroll = rectOf(footer);
			const bodyScrollTopBefore = body.scrollTop;
			body.scrollTop = body.scrollHeight;

			await new Promise<void>((resolve) => {
				requestAnimationFrame(() => resolve());
			});

			return {
				bodyClientHeight: body.clientHeight,
				bodyOverflowY: bodyStyle.overflowY,
				bodyScrollHeight: body.scrollHeight,
				bodyScrollTopAfter: body.scrollTop,
				bodyScrollTopBefore,
				drawerDisplay: getComputedStyle(drawerElement).display,
				flexChain,
				footerAfterScroll: rectOf(footer),
				footerBeforeScroll,
				formClientHeight: form.clientHeight,
				formDisplay: formStyle.display,
				formFlexDirection: formStyle.flexDirection,
				formMinHeight: formStyle.minHeight,
				viewportHeight: window.innerHeight,
				viewportWidth: window.innerWidth,
			};
		},
		FORCED_CONTENT_HEIGHT,
	);
};

const assertDrawerScrollGeometry = async (
	page: Page,
	testInfo: TestInfo,
	drawerTestId: string,
): Promise<void> => {
	const measurements = await measureDrawer(page, drawerTestId);

	await testInfo.attach(`${drawerTestId}-geometry`, {
		body: JSON.stringify(measurements, null, 2),
		contentType: 'application/json',
	});
	testInfo.annotations.push({
		type: 'drawer-geometry',
		description: JSON.stringify(measurements),
	});

	// 1. The real form is both the shrinking flex item and the column that
	// distributes its body/footer children.
	expect(measurements.formDisplay, 'form computed display').toBe('flex');
	expect(measurements.formFlexDirection, 'form computed flex direction').toBe(
		'column',
	);
	expect(measurements.formMinHeight, 'form computed min-height').toBe('0px');

	// 2. Overflow belongs to the body and the forced content genuinely makes
	// that exact element overflow vertically.
	expect(['auto', 'scroll'], 'body computed overflow-y').toContain(
		measurements.bodyOverflowY,
	);
	expect(
		measurements.bodyScrollHeight,
		'body scrollHeight should exceed clientHeight',
	).toBeGreaterThan(measurements.bodyClientHeight);

	// 3. Chromium accepted the scroll and no edge or dimension of the footer
	// travelled with the body contents.
	expect(
		measurements.bodyScrollTopAfter,
		'body scrollTop should change',
	).toBeGreaterThan(measurements.bodyScrollTopBefore);
	const rectKeys = [
		'bottom',
		'height',
		'left',
		'right',
		'top',
		'width',
	] as const;
	for (const key of rectKeys) {
		expect(
			Math.abs(
				measurements.footerAfterScroll[key] -
					measurements.footerBeforeScroll[key],
			),
			`footer ${key} should stay fixed while the body scrolls`,
		).toBeLessThanOrEqual(GEOMETRY_EPSILON);
	}

	// 4. The whole non-zero footer is inside the viewport on both axes. This is
	// the user-visible regression boundary from #990: the actions must not be
	// clipped below the short viewport or translated beyond a horizontal edge.
	expect(measurements.footerAfterScroll.height).toBeGreaterThan(0);
	expect(measurements.footerAfterScroll.width).toBeGreaterThan(0);
	expect(measurements.footerAfterScroll.top).toBeGreaterThanOrEqual(0);
	expect(measurements.footerAfterScroll.bottom).toBeLessThanOrEqual(
		measurements.viewportHeight,
	);
	expect(measurements.footerAfterScroll.left).toBeGreaterThanOrEqual(0);
	expect(measurements.footerAfterScroll.right).toBeLessThanOrEqual(
		measurements.viewportWidth,
	);

	// A rect can be on-screen while an overlay, disabled state, or pointer-event
	// rule still makes its action unreachable. Trial click runs Playwright's
	// full actionability checks without submitting the form.
	const primaryAction = page
		.getByTestId(drawerTestId)
		.locator('[data-slot="drawer-footer"] button[type="submit"]');
	await expect(primaryAction, 'one primary footer action').toHaveCount(1);
	await expect(
		primaryAction,
		'primary footer action should begin fully inside the viewport',
	).toBeInViewport({ ratio: 1 });
	await primaryAction.click({ trial: true });

	// 5. Starting at the body and stopping at the drawer surface, every node
	// must be a flex item whose automatic minimum cannot own unconstrained
	// height. This catches an intermediate block wrapper through computed
	// geometry rather than direct-parent identity.
	expect(measurements.drawerDisplay, 'drawer surface computed display').toBe(
		'flex',
	);
	expect(measurements.flexChain.length).toBeGreaterThanOrEqual(2);
	for (const item of measurements.flexChain) {
		expect(
			['flex', 'inline-flex'],
			`${item.element} should be a flex item`,
		).toContain(item.parentDisplay);
		expect(item.minHeight, `${item.element} computed min-height`).toBe('0px');
	}
};

const openTenantPostCreateDrawer = async (page: Page): Promise<void> => {
	// The `chromium` project supplies a pre-authenticated staff-admin
	// storageState; a tenant login must start from a clean context or the
	// authed staff surface redirects `/login` away before the form renders
	// (same reason tenant-posts-drafts.spec.ts clears its storageState).
	await page.context().clearCookies();
	await loginAsTenantUser(page, SINGLE_TENANT_USER_CREDENTIALS);
	// The limit counter ("0 / 300 · @account") needs both
	// `GET /publishing/publish-targets` and the tenant permissions (fetched when
	// the drawer mounts) (#2279). Arm the targets wait before navigating so a
	// response that lands early is not missed; bound it so a renamed path fails
	// with a clear wait error instead of the whole test timeout.
	const targetsLoaded = page.waitForResponse(
		(response) =>
			response.request().method() === 'GET' &&
			response.ok() &&
			new URL(response.url()).pathname.endsWith('/publishing/publish-targets'),
		{ timeout: 15_000 },
	);
	await page.goto('/tenant/posts/drafts');
	await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible({
		timeout: 10_000,
	});
	// Settle the targets before opening so the drawer paints with them.
	await targetsLoaded;
	// Below `md` the header action is hidden and the page's actions live in the
	// speed-dial (owner decision 04/11), so open the drawer the way a narrow
	// user does instead of clicking a `display:none` link.
	const headerAction = page.getByTestId('tenant-posts-new-post');
	if (await headerAction.isVisible()) {
		await headerAction.click();
	} else {
		await page.locator('button[data-speed-dial]').click();
	}
	const drawer = page.getByTestId('tenant-posts-create-drawer');
	await expect(drawer).toBeVisible({ timeout: 10_000 });
	// The footer block renders nothing until the tenant permissions resolve
	// (they start when the drawer content mounts), and it hosts the limit
	// counter. It is the readiness signal for the late footer growth.
	await expect(drawer.getByTestId('tenant-posts-publish-on-block')).toBeVisible(
		{ timeout: 10_000 },
	);
};

// The link-companies drawer lives on the GLOBAL tenant-user organizations
// tab; the staff-admin storageState reaches it directly, with the drawer
// opened through its trigger button (no deep-link query param exists).
const openLinkCompaniesDrawer = async (page: Page): Promise<void> => {
	await loginAsStaffAdmin(page);
	await page.route('**/staff/tenant-users/**', async (route) => {
		const request = route.request();
		// The glob also matches the SPA document navigation itself; only the
		// data calls are mocked, so let the real HTML document through or
		// goto() resolves to raw JSON and nothing ever renders.
		if (request.resourceType() === 'document') {
			await route.fallback();
			return;
		}
		const url = request.url();
		if (request.method() !== 'GET') {
			await route.fallback();
			return;
		}

		const json = (body: unknown): Parameters<typeof route.fulfill>[0] => ({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(body),
		});

		if (/\/tenants(?:\?|$)/.test(url)) {
			await route.fulfill(
				json({
					data: [
						{
							id: '11111111-2222-4333-8444-555555555555',
							name: 'Acme Corp',
							logoUrl: null,
							status: 'Active',
						},
					],
				}),
			);
			return;
		}

		if (/\/tenants(?:\?|$)/.test(url)) {
			await route.fulfill(
				json({
					data: [
						{
							id: '11111111-2222-4333-8444-555555555555',
							name: 'Acme Corporation',
							logoUrl: null,
							status: 'Active',
						},
					],
				}),
			);
			return;
		}

		if (/\/companies(?:\?|$)/.test(url)) {
			await route.fulfill(
				json({ data: [], nextCursor: null, hasPreviousPage: false }),
			);
			return;
		}
		if (/\/tenants\?/.test(url) || /\/pickers?/.test(url)) {
			await route.fulfill(json({ data: [] }));
			return;
		}
		await route.fulfill(
			json({
				id: '7f9c24e8-3b12-4c5d-9e8f-1a2b3c4d5e6f',
				email: 'member@acme.example',
				firstName: 'Ada',
				lastName: 'Lovelace',
				status: 'Active',
				avatarUrl: null,
				companyCount: 0,
				createdAt: '2026-07-01T09:00:00Z',
				updatedAt: null,
			}),
		);
	});
	await page.goto(
		'/staff/tenant-users/details/7f9c24e8-3b12-4c5d-9e8f-1a2b3c4d5e6f/organizations',
	);
	await expect(page.getByTestId('link-companies-button')).toBeVisible({
		timeout: 10_000,
	});
	await page.getByTestId('link-companies-button').click();
	await expect(page.getByTestId('link-companies-drawer')).toBeVisible({
		timeout: 10_000,
	});
	// The footer submit is disabled until a picker row is selected; check the
	// first one so the geometry assertions can trial-click the action.
	await page
		.getByTestId('link-companies-options')
		.getByRole('checkbox')
		.first()
		.check();
};

/** The `chromium` project supplies a pre-authenticated staff-admin
 * storageState; a tenant login must start from a clean context or the
 * authed staff surface redirects `/login` away before the form renders
 * (same reason tenant-posts-drafts.spec.ts clears its storageState). */
const openConnectDrawer = async (
	page: Page,
	button: string,
	drawerTestId: string,
): Promise<void> => {
	await page.context().clearCookies();
	// Integrations is manage-gated: the Member seed never sees the Connect
	// trigger, so this opens as the seeded tenant Admin.
	await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
	await page.goto('/tenant/settings/integrations');
	await expect(
		page.getByTestId('tenant-settings-integrations-page'),
	).toBeVisible({ timeout: 10_000 });
	await page.getByRole('button', { name: button }).click();
	await expect(page.getByTestId(drawerTestId)).toBeVisible({
		timeout: 10_000,
	});
};

const openBlueskyConnectDrawer = (page: Page) =>
	openConnectDrawer(page, 'Connect Bluesky', 'bluesky-connect-drawer');
const openMastodonConnectDrawer = (page: Page) =>
	openConnectDrawer(page, 'Connect Mastodon', 'mastodon-connect-drawer');
const openDiscordConnectDrawer = (page: Page) =>
	openConnectDrawer(page, 'Connect Discord', 'discord-connect-drawer');
const openAggregatorKeyDrawer = (page: Page) =>
	openConnectDrawer(page, 'Connect Zernio', 'aggregator-key-drawer');

/** The e2e seed has no Mastodon account, so the integrations list is answered
 * with one: the visibility action only exists on a fediverse row. */
const openVisibilityDrawer = async (page: Page): Promise<void> => {
	await page.context().clearCookies();
	await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
	await page.route(/\/social-accounts\/?(\?.*)?$/, async (route) => {
		if (route.request().method() !== 'GET') {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: [
					{
						id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
						provider: 'mastodon',
						externalAccountId: '1@social.example',
						displayHandle: 'me@social.example',
						status: 'active',
						credentialType: 'oauth',
						lastSuccessAt: null,
						lastError: null,
						projectIds: [],
						defaultVisibility: 'public',
					},
				],
				nextCursor: null,
			}),
		});
	});
	await page.goto('/tenant/settings/integrations');
	await page
		.getByTestId('social-account-actions-0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d')
		.click();
	await page.getByRole('menuitem', { name: 'Default visibility' }).click();
	await expect(
		page.getByTestId('social-account-visibility-drawer'),
	).toBeVisible({ timeout: 10_000 });
};

const openMembersPage = async (page: Page): Promise<void> => {
	await page.context().clearCookies();
	await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
	await page.goto('/tenant/settings/members');
	await expect(page.getByTestId('tenant-settings-members-page')).toBeVisible({
		timeout: 10_000,
	});
};

const openMemberInviteDrawer = async (page: Page): Promise<void> => {
	await openMembersPage(page);
	await page.getByTestId('tenant-invite-member').click();
	await expect(page.getByTestId('invite-member-drawer')).toBeVisible({
		timeout: 10_000,
	});
};

const openMemberChangeRolesDrawer = async (page: Page): Promise<void> => {
	await openMembersPage(page);
	await page.locator('[data-testid^="tenant-member-actions-"]').first().click();
	await page.getByTestId('tenant-member-action-change-roles').click();
	const drawer = page.getByTestId('change-member-roles-drawer');
	await expect(drawer).toBeVisible({ timeout: 10_000 });
	// Save stays disabled until the roles change (as for the role edit drawer
	// below): drop a chip so the geometry check can trial-click the action.
	await drawer
		.getByRole('button', { name: /^Remove / })
		.first()
		.click();
};

const openDrawerByCallSiteId = {
	'tenant-member-invite': openMemberInviteDrawer,
	'tenant-member-change-roles': openMemberChangeRolesDrawer,
	'role-create': openRoleCreateDrawer,
	'role-edit': openRoleEditDrawer,
	'tenant-user-invite': openInviteUserDrawer,
	'staff-user-email-change': openChangeEmailDrawer,
	'tenant-post-create': openTenantPostCreateDrawer,
	'tenant-user-link-companies': openLinkCompaniesDrawer,
	'staff-role-edit': openStaffRoleEditDrawer,
	'bluesky-connect': openBlueskyConnectDrawer,
	'mastodon-connect': openMastodonConnectDrawer,
	'discord-connect': openDiscordConnectDrawer,
	'aggregator-key': openAggregatorKeyDrawer,
	'social-account-visibility': openVisibilityDrawer,
} satisfies Record<DrawerFormCallSiteId, (page: Page) => Promise<void>>;

test.describe(
	'form-bearing drawer scroll geometry (#990 / PR #1054)',
	{ tag: ['@design', '@990'] },
	() => {
		test.afterEach(async ({ page }) => {
			const token = await getSessionTokenFromBrowser(page, 'staff');
			while (createdStaffRoleIds.length > 0) {
				const id = createdStaffRoleIds.pop();
				if (!id || !token) {
					continue;
				}
				// Tolerate 404: a failed test may have left nothing to clean up.
				await page.request.delete(`${API_BASE_URL}/staff/roles/${id}`, {
					headers: { 'X-Session-Token': token },
				});
			}
		});

		for (const viewport of DRAWER_VIEWPORTS) {
			test.describe(`${viewport.name} ${viewport.width}x${viewport.height} viewport`, () => {
				test.beforeEach(async ({ page }) => {
					await page.setViewportSize({
						width: viewport.width,
						height: viewport.height,
					});
				});

				for (const callSite of DRAWER_FORM_CALL_SITES) {
					test(`the real ${callSite.name} drawer scrolls its body and keeps its footer reachable`, async ({
						page,
					}, testInfo) => {
						await openDrawerByCallSiteId[callSite.id](page);
						await assertDrawerScrollGeometry(
							page,
							testInfo,
							callSite.drawerTestId,
						);
					});
				}
			});
		}
	},
);
