import { expect, type Locator, type Page, test } from '@playwright/test';

import { COLOR_SCHEME_STORAGE_KEY } from '../src/lib/store/ui-store';
import { loginAsStaffAdmin } from './helpers/login';
import { waitForBoundingBoxToSettle } from './helpers/settle';

// #2292: an outline button's edge is the 1px `--effect-raised-control` ring
// (`0 0 0 1px var(--border)`) on a transparent border — light --publy-border
// #e3e3e3, dark #323234. The primary fill is #FECD00 in both themes.
const LIGHT_RAISED_RING = 'rgb(227, 227, 227) 0px 0px 0px 1px';
const DARK_RAISED_RING = 'rgb(50, 50, 52) 0px 0px 0px 1px';
const DARK_ACCENT_AMBER = 'rgb(254, 205, 0)';

/**
 * Splits a computed `box-shadow` into its painted layers and drops the
 * `rgba(0, 0, 0, 0)` slots Tailwind emits for its ring variables. A substring
 * match on one colour cannot catch the exact "double line" regression this
 * spec guards (an extra layer keeps the original match), so assert the full
 * single-layer value instead.
 */
const visibleShadowLayers = (boxShadow: string): string[] => {
	const layers: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < boxShadow.length; index += 1) {
		const char = boxShadow[index];
		if (char === '(') {
			depth += 1;
		} else if (char === ')') {
			depth -= 1;
		} else if (char === ',' && depth === 0) {
			layers.push(boxShadow.slice(start, index).trim());
			start = index + 1;
		}
	}
	layers.push(boxShadow.slice(start).trim());

	return layers.filter(
		(layer) => layer !== '' && !/^rgba?\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(layer),
	);
};

const expectSingleVisibleShadow = async (
	locator: Locator,
	expected: string,
): Promise<void> => {
	await expect
		.poll(async () =>
			visibleShadowLayers(
				await locator.evaluate(
					(element) => getComputedStyle(element).boxShadow,
				),
			),
		)
		.toEqual([expected]);
};

// DESIGN.md "Hover states": a menu item highlights with a 5% foreground mix
// over the popover base. The item is compared against a probe carrying that
// recipe instead of an rgb() literal: the redesign paints this with
// `color-mix(in oklch, …)`, whose computed value Chromium serialises as
// `oklch()`, so an rgb() string can never match it. The probe also proves the
// highlight is distinguishable from the popover base, which `bg-muted` is not
// (in dark it equals the popover).
const MENU_ITEM_HIGHLIGHT =
	'color-mix(in oklch, var(--popover-surface), var(--foreground) 5%)';

const seedDarkTheme = async (page: Page): Promise<void> => {
	await page.evaluate((key) => {
		window.localStorage.setItem(
			key,
			JSON.stringify({
				state: { colorScheme: 'dark', sidebarOpen: true },
				version: 0,
			}),
		);
	}, COLOR_SCHEME_STORAGE_KEY);
	await page.reload();
	await expect
		.poll(() =>
			page.evaluate(() => document.documentElement.classList.contains('dark')),
		)
		.toBe(true);
};

// Filters the staff tenants list down to Acme, waits for the table to settle
// on that single row, then resolves the tenant detail path from the link's
// href. The tests below are about filter menus, not list navigation, so they
// go to the detail page by URL instead of clicking a link that a re-render
// could detach.
const findAcmeTenantPathname = async (page: Page): Promise<string> => {
	const rows = page.getByTestId('staff-tenants-table-rows');
	await expect(rows).toBeVisible();
	await page.getByTestId('staff-tenants-table-search').fill('Acme Corporation');
	await expect(rows.locator('[data-slot="table-row"]')).toHaveCount(1);
	const href = await rows
		.getByRole('link', { name: 'Acme Corporation' })
		.getAttribute('href');
	expect(href).toMatch(/\/staff\/tenants\/[0-9a-f-]{36}$/);
	return new URL(href ?? '', page.url()).pathname;
};

test.describe(
	'FIX-3: design-system chrome rulings',
	{ tag: ['@design', '@806'] },
	() => {
		test('outline button border is legible in both light and dark themes (#3)', async ({
			page,
		}) => {
			// Not the theme-toggle: that button carries `.app-shell-topbar-action-btn`,
			// which deliberately forces `border-color: var(--publy-border) !important`
			// for the 36px circular topbar icon buttons (a different, intentional
			// rule). Use a genuine toolbar `variant="outline"` filter button instead.
			await loginAsStaffAdmin(page);
			await page.goto('/staff/invitations');
			// The generic filter menu's outline trigger replaces the old
			// per-filter "All statuses" button; its aria-label starts with
			// "Filters" and appends the active count.
			const filterTrigger = page.getByRole('button', { name: /^Filters/ });
			await expect(filterTrigger).toBeVisible();

			// The ring is the edge (no visible border): transparent 1px border
			// plus a 1px outset shadow in the theme's border colour.
			await expect(filterTrigger).toHaveCSS(
				'border-top-color',
				'rgba(0, 0, 0, 0)',
			);
			await expectSingleVisibleShadow(filterTrigger, LIGHT_RAISED_RING);

			await seedDarkTheme(page);
			const darkTrigger = page.getByRole('button', { name: /^Filters/ });
			await expect(darkTrigger).toHaveCSS(
				'border-top-color',
				'rgba(0, 0, 0, 0)',
			);
			await expectSingleVisibleShadow(darkTrigger, DARK_RAISED_RING);
		});

		test('multi-select filter menu items are 9px-radius with muted (never amber) hover, and carry a visible end-aligned checkbox (#5, #7)', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await page.goto('/staff/tenants');
			await seedDarkTheme(page);

			const tenantPathname = await findAcmeTenantPathname(page);
			await page.goto(`${tenantPathname}/users`);
			await expect(
				page.getByTestId('staff-tenant-users-table-rows'),
			).toBeVisible({
				timeout: 15_000,
			});

			const roleFilterTrigger = page.getByRole('button', {
				name: 'All roles',
			});
			await roleFilterTrigger.click();

			// 3 rows: the exclusive "All roles" clear entry + the two role toggles.
			const checkboxItems = page.locator(
				'[data-slot="dropdown-menu-checkbox-item"]',
			);
			await expect(checkboxItems).toHaveCount(3);

			// Only the multi-select role toggles carry a visible checkbox box —
			// the exclusive "All roles" entry must NOT (the box is a multi-select
			// affordance).
			const boxes = page.locator(
				'[data-slot="dropdown-menu-checkbox-item-box"]',
			);
			await expect(boxes).toHaveCount(2);
			await expect(
				page
					.getByTestId('staff-tenant-users-role-filter-all')
					.locator('[data-slot="dropdown-menu-checkbox-item-box"]'),
			).toHaveCount(0);
			await expect(boxes.first()).toHaveCSS('border-radius', '5px');
			await expect(boxes.first()).not.toHaveCSS(
				'background-color',
				DARK_ACCENT_AMBER,
			);

			// Radius + hover: highlight (not click, to avoid mutating filter state)
			// the first row via keyboard and assert the muted, non-amber hover.
			await page.keyboard.press('ArrowDown');
			const highlighted = checkboxItems.first();
			await expect(highlighted).toHaveCSS('border-radius', '9px');
			const highlightColours = await highlighted.evaluate((item, recipe) => {
				const probe = document.createElement('div');
				probe.style.backgroundColor = recipe;
				document.body.append(probe);
				const readBackground = (node: Element): string =>
					getComputedStyle(node).backgroundColor;
				const colours = {
					item: readBackground(item),
					ruling: readBackground(probe),
				};
				probe.remove();
				return colours;
			}, MENU_ITEM_HIGHLIGHT);
			expect(highlightColours.item).toBe(highlightColours.ruling);
			await expect(highlighted).not.toHaveCSS(
				'background-color',
				DARK_ACCENT_AMBER,
			);

			// Checking a row fills its box with the primary token, not indicator-only.
			// The role toggles are « Full access » / « No full access » (the old
			// account-level "Admin" row is gone), so address the toggle by its
			// stable test id rather than by its label.
			const fullAccessItem = page.getByTestId(
				'staff-tenant-users-role-filter-full_access',
			);
			await fullAccessItem.click();
			await expect(
				fullAccessItem.locator('[data-slot="dropdown-menu-checkbox-item-box"]'),
			).toHaveCSS('background-color', DARK_ACCENT_AMBER);
			await page.keyboard.press('Escape');
		});

		test('exclusive (closeOnClick) filter items do not render a checkbox (#7)', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await page.goto('/staff/tenants');
			const tenantPathname = await findAcmeTenantPathname(page);
			await page.goto(`${tenantPathname}/roles`);

			await page
				.getByTestId('staff-tenant-roles-grid-type-filter-trigger')
				.click();

			await expect(
				page.locator('[data-slot="dropdown-menu-checkbox-item"]'),
			).toHaveCount(3);
			await expect(
				page.locator('[data-slot="dropdown-menu-checkbox-item-box"]'),
			).toHaveCount(0);
		});

		test('page-size select popup stays trigger-anchored across different values (#11)', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);

			const trigger = page.getByTestId('staff-users-table-page-size-trigger');
			await expect(trigger).toBeVisible();

			await trigger.click();
			const popup = page.locator('[data-slot="select-content"]');
			// Cold-stack headroom: on the gate's freshly-built run 1 the staff-users
			// route JS can still be warming when the click fires, so the popup mount
			// occasionally exceeds the default 5s. A genuinely broken popup still
			// fails at 15s; the geometry assertions below (the real subject of this
			// test) are unchanged.
			await expect(popup).toBeVisible({ timeout: 15000 });
			// toBeVisible() is satisfied the instant the popup mounts, while its
			// entry animation (scale/translate) is still in flight — the tight
			// (<12px, <8px) tolerances below need a settled geometry read, not a
			// mid-transition one (review-r1-tests.md F26).
			const firstPopupBox = await waitForBoundingBoxToSettle(popup);
			expect(firstPopupBox).not.toBeNull();
			// #2292: the owner-mandated spacing rhythm (32px main padding, 24px
			// page gap) can leave the trigger just below the fold at 1280x720, so
			// clicking it auto-scrolls the shell — re-read the trigger AFTER the
			// click so the assertion still measures popup-vs-trigger adjacency
			// (a popup centered over the trigger would still be ~50px away).
			const openTriggerBox = await waitForBoundingBoxToSettle(trigger);
			expect(openTriggerBox).not.toBeNull();

			if (openTriggerBox && firstPopupBox) {
				// Adjacent to the trigger's top or bottom edge (whichever side
				// floating-ui picked for collision avoidance) — never centered
				// somewhere in the middle to align a selected item.
				const distanceBelow = Math.abs(
					firstPopupBox.y - (openTriggerBox.y + openTriggerBox.height),
				);
				const distanceAbove = Math.abs(
					firstPopupBox.y + firstPopupBox.height - openTriggerBox.y,
				);
				expect(Math.min(distanceBelow, distanceAbove)).toBeLessThan(12);
			}

			await page.getByRole('option', { name: '50', exact: true }).click();
			await expect(popup).toBeHidden();

			// The reopen click can race the previous close's focus-settle on a cold
			// stack, landing during the transition and being dropped — the popup then
			// resolves in its data-closed state. Retry the open until the content is
			// actually visible, with the same cold-stack headroom as the first open.
			await expect(async () => {
				await trigger.click();
				await expect(popup).toBeVisible({ timeout: 3000 });
			}).toPass({ timeout: 15000 });
			const secondPopupBox = await waitForBoundingBoxToSettle(popup);
			expect(secondPopupBox).not.toBeNull();
			// Selecting 50 re-renders the table with a different row count, and the
			// reopen click can scroll the shell again — so measure the trigger AFTER
			// that click too, in the same viewport state as its popup. Settle-wait
			// rather than a raw boundingBox(): the re-render can detach the trigger.
			const secondTriggerBox = await waitForBoundingBoxToSettle(trigger);
			expect(secondTriggerBox).not.toBeNull();

			// The popup must keep the same offset FROM ITS TRIGGER regardless of
			// which value (10 vs. 50, i.e. first item vs. a later one) is
			// currently selected — alignItemWithTrigger must not reposition it
			// over the selected item.
			if (
				openTriggerBox &&
				firstPopupBox &&
				secondTriggerBox &&
				secondPopupBox
			) {
				// A generous but still tight tolerance: if alignItemWithTrigger were
				// re-centering the popup over the newly-selected item, moving from
				// the 1st option (10) to the 3rd (50) would shift its trigger-
				// relative offset by roughly two item heights (~64px), far outside
				// this window. Both offsets use the trigger box measured AFTER its
				// own click: the first click can auto-scroll the shell, so the
				// pre-click read is stale for the first popup (review-r1-tests W2).
				const firstOffsetY = firstPopupBox.y - openTriggerBox.y;
				const secondOffsetY = secondPopupBox.y - secondTriggerBox.y;
				expect(Math.abs(secondOffsetY - firstOffsetY)).toBeLessThan(8);
				const firstOffsetX = firstPopupBox.x - openTriggerBox.x;
				const secondOffsetX = secondPopupBox.x - secondTriggerBox.x;
				expect(Math.abs(secondOffsetX - firstOffsetX)).toBeLessThan(8);
			}
		});
	},
);
