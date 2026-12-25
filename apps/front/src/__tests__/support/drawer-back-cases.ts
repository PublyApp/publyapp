import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';

import { pressBack, pressForward, wait, whereAmI } from './browser-history';

/** What the shared cases need from a page that hosts a drawer. */
export type DrawerBackDriver = {
	/** The list without its drawer, and the search that opens the drawer. */
	listPath: string;
	openSearch: string;
	/** Mounts the page after one other page, in the real browser history. */
	render: (url: string) => Promise<void>;
	open: () => Promise<HTMLElement>;
	drawer: () => HTMLElement | null;
	cancel: () => void;
	/** The text field of the drawer; absent when it has nothing to lose. */
	field?: () => HTMLInputElement;
	stayLabel?: string;
	/** Sends the form; the answer waits for `answer`, which ends every save. */
	save: () => Promise<void>;
	answer: () => void;
	/** Where a success leads; the list itself when absent. */
	successTestId?: string;
};

const PROMPT = 'Leave without saving?';

/** Long enough for a wrong extra Back to show. */
const settle = () => wait(80);

/** One table for every drawer whose open flag lives in the URL. */
export const describeDrawerBackCases = (driver: DrawerBackDriver) => {
	const { listPath, field } = driver;

	const expectShutOnList = async (url = listPath) => {
		await waitFor(() => expect(driver.drawer()).toBeNull());
		await settle();
		expect(whereAmI()).toEqual({ url, isOnPageBefore: false });
		expect(screen.queryByText(PROMPT)).toBeNull();
	};
	/** No step was added to the history, and none was lost. */
	const expectOneStepBefore = async () => {
		pressBack();
		await screen.findByTestId('BEFORE');
	};
	const type = (value: string) => {
		if (field) {
			fireEvent.change(field(), { target: { value } });
		}
	};
	/** Only typed text raises the prompt; it is still there behind it. */
	const leaveIfAsked = async (text = 'First text') => {
		if (!field) {
			return;
		}
		const leave = await screen.findByRole('button', { name: 'Leave page' });
		expect(field().value).toBe(text);
		fireEvent.click(leave);
	};
	const saveThenBack = async () => {
		await driver.render(listPath);
		await driver.open();
		type('First text');
		await driver.save();
		pressBack();
	};

	test('Back closes the drawer and the list keeps its page size', async () => {
		await driver.render(`${listPath}?size=20`);
		await driver.open();
		expect(window.location.search).toContain(driver.openSearch);

		pressBack();

		await expectShutOnList(`${listPath}?size=20`);
		await expectOneStepBefore();
	});

	test('Back during a save, the answer comes once the drawer is closed', async () => {
		await saveThenBack();
		await leaveIfAsked();
		await expectShutOnList();

		driver.answer();

		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('Cancel, even clicked twice, leaves no extra step', async () => {
		await driver.render(listPath);
		await driver.open();

		driver.cancel();
		driver.cancel();

		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('Back, Forward, then Cancel stays on the list', async () => {
		await driver.render(listPath);
		await driver.open();
		pressBack();
		await expectShutOnList();
		pressForward();
		await waitFor(() => expect(driver.drawer()).toBeTruthy());

		driver.cancel();

		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('a success leaves no extra step', async () => {
		await driver.render(listPath);
		await driver.open();
		type('First text');
		await driver.save();

		driver.answer();

		if (driver.successTestId) {
			await screen.findByTestId(driver.successTestId);
			pressBack();
		}
		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('an old answer does not touch a drawer opened since', async () => {
		await saveThenBack();
		await leaveIfAsked();
		await expectShutOnList();
		await driver.open();
		expect(field?.().value).not.toBe('First text');
		expect(field?.().disabled).not.toBe(true);
		type('Second text');

		driver.answer();
		await settle();

		expect(driver.drawer()).toBeTruthy();
		expect(window.location.search).toContain(driver.openSearch);
		pressBack();
		await leaveIfAsked('Second text');
		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('a drawer opened from a link closes in place', async () => {
		await driver.render(`${listPath}?${driver.openSearch}`);
		await waitFor(() => expect(driver.drawer()).toBeTruthy());

		driver.cancel();

		await expectShutOnList();
		await expectOneStepBefore();
	});

	if (!field) {
		return;
	}

	test('Back with typed text asks: Stay keeps the text, Leave closes', async () => {
		await driver.render(listPath);
		await driver.open();
		type('First text');
		pressBack();
		await screen.findByText(PROMPT);

		fireEvent.click(
			screen
				.getAllByRole('button', { name: driver.stayLabel })
				.at(-1) as Element,
		);
		await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull());
		await waitFor(() =>
			expect(window.location.search).toContain(driver.openSearch),
		);
		expect(field().value).toBe('First text');

		pressBack();
		await leaveIfAsked();
		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('Back during a save, the answer comes while the prompt is open', async () => {
		await saveThenBack();
		await screen.findByText(PROMPT);

		driver.answer();

		await expectShutOnList();
		await expectOneStepBefore();
	});

	test('Cancel, Forward, type, Back: asks before dropping the text', async () => {
		await driver.render(listPath);
		await driver.open();
		driver.cancel();
		await expectShutOnList();
		pressForward();
		await waitFor(() => expect(driver.drawer()).toBeTruthy());
		type('Second text');

		pressBack();

		expect(await screen.findByText(PROMPT)).toBeTruthy();
	});
};
