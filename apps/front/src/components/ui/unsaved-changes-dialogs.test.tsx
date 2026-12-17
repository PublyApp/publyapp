/**
 * @vitest-environment jsdom
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const confirm = vi.hoisted(() =>
	vi.fn<(props: { cancelLabel?: string; confirmLabel?: string }) => null>(
		() => null,
	),
);

vi.mock('~/components/ui/confirm-dialog', () => ({ ConfirmDialog: confirm }));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

import { UnsavedChangesDialogs } from './unsaved-changes-dialogs';

afterEach(cleanup);

describe('UnsavedChangesDialogs', () => {
	test('the leave question offers « Stay », never a second « Cancel »', () => {
		render(
			<UnsavedChangesDialogs
				isDiscardOpen
				onDiscardOpenChange={vi.fn<(isOpen: boolean) => void>()}
				onDiscard={vi.fn<() => void>()}
				isNavigationBlocked
				onLeavePage={vi.fn<() => void>()}
				onStayOnPage={vi.fn<() => void>()}
			/>,
		);

		expect(confirm).toHaveBeenCalledTimes(2);
		for (const [props] of confirm.mock.calls) {
			expect(props.cancelLabel).toBe('stay');
		}
		// A drawer that only closes says « Leave »; a navigation says « Leave page ».
		expect(confirm.mock.calls.map(([props]) => props.confirmLabel)).toEqual([
			'leave',
			'leave-page',
		]);
	});
});
