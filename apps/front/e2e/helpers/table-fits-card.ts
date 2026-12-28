import { expect, type Page } from '@playwright/test';

/**
 * Asserts a `DataTable` never forces horizontal scroll past its own card at
 * the given testId, unless its fluid columns would drop under their floor:
 * then the table is exactly as wide as its declared `min-width` and scrolls
 * inside its own box, and the page itself never scrolls sideways. Anchors on a positive row count first, so an empty or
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

	const floor = await rows.evaluate((el) =>
		Number.parseFloat((el as HTMLElement).style.minWidth),
	);

	expect(scrollWidth).toBeGreaterThan(0);
	expect(scrollWidth).toBeLessThanOrEqual(Math.max(cardClientWidth, floor) + 1);

	const pageOverflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(pageOverflow).toBeLessThanOrEqual(1);
};
