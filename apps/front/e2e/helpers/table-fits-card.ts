import { expect, type Page } from '@playwright/test';

/**
 * Asserts a `DataTable` never forces horizontal scroll past its own card at
 * the given testId. Anchors on a positive row count first, so an empty or
 * error render (scrollWidth === 0) can't satisfy the bound vacuously.
 */
export const expectTableFitsCard = async (
	page: Page,
	testId: string,
): Promise<void> => {
	const rows = page.getByTestId(`${testId}-rows`);
	await expect(rows).toBeVisible();

	const rowCount = await rows.locator('[data-slot="table-row"]').count();
	expect(rowCount).toBeGreaterThan(0);

	const scrollWidth = await rows.evaluate((el) => el.scrollWidth);
	const cardClientWidth = await page
		.getByTestId(`${testId}-card`)
		.evaluate((el) => el.clientWidth);

	expect(scrollWidth).toBeGreaterThan(0);
	expect(scrollWidth).toBeLessThanOrEqual(cardClientWidth + 1);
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
