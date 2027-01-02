import { expect, type Page } from '@playwright/test';

/** A table wider than its card scrolls inside its own rows box, never the page. */
export const expectNoPageSidewaysScroll = async (
	page: Page,
	testId: string,
): Promise<void> => {
	const rows = page.getByTestId(`${testId}-rows`);
	await expect(rows).toBeVisible();
	expect(await rows.locator('[data-slot="table-row"]').count()).toBeGreaterThan(
		0,
	);
	const overflow = await page.evaluate(
		() =>
			(document.querySelector('.app-shell-main')?.scrollWidth ?? 0) -
			(document.querySelector('.app-shell-main')?.clientWidth ?? 0),
	);
	expect(overflow).toBeLessThanOrEqual(1);
};

/**
 * On a phone the table is cards: they are in the page with the row's data, no
 * card, menu button or selection box leaves the screen, and the page does not
 * scroll sideways.
 */
export const expectCardsFitScreen = async (
	page: Page,
	testId: string,
	rowText: string,
): Promise<void> => {
	const cards = page.getByTestId(`${testId}-phone-cards`);
	await expect(cards).toBeVisible();
	await expect(cards).toContainText(rowText);

	const outside = await page.evaluate((id) => {
		const width = window.innerWidth;
		const root = document.querySelector(`[data-testid="${id}-phone-cards"]`);
		const parts = [
			...(root?.children ?? []),
			...(root?.querySelectorAll(
				'[role="checkbox"], button[aria-haspopup="menu"]',
			) ?? []),
		];
		return parts.filter((el) => {
			const box = el.getBoundingClientRect();
			return box.left < 0 || box.right > width + 1;
		}).length;
	}, testId);
	expect(outside).toBe(0);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth,
		),
	).toBe(false);
};
