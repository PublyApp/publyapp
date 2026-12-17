import { describe, expect, test } from 'vitest';

import { makeInvitationColumns, makeMemberColumns } from './_members-columns';
import { MEMBERS_FOLD_BELOW } from './_members-fold';

const t = (key: string) => key;

describe('members and invitations fold', () => {
	test('folds at Tailwind lg (1024 px), where the lg: classes switch', () => {
		expect(MEMBERS_FOLD_BELOW).toBe(1024);
	});

	test('every droppable column of both tables folds at that one width', () => {
		const columns = [
			...makeMemberColumns(t, () => null),
			...makeInvitationColumns(t, () => null),
		];
		const folds = columns.flatMap((column) =>
			[column.meta?.hideBelow, column.meta?.pinWidthAbove].filter(
				(width) => width !== undefined,
			),
		);

		expect(folds.length).toBeGreaterThan(0);
		expect(new Set(folds)).toEqual(new Set([MEMBERS_FOLD_BELOW]));
	});
});
