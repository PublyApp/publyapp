import { describe, expect, test } from 'vitest';
import {
	makeInvitationColumns,
	makeMemberColumns,
} from '~/routes/authed/tenant/settings/_members-columns';

import { columnDisplayMeta } from './column-display-meta';
import { COLUMN_ICONS } from './column-icons';

const t = (key: string) => key;
const noop = () => null;

describe('column header icons', () => {
	test('the same kind of column has the same icon on the members and invitations tables', () => {
		const icons = (columns: { id?: string; meta?: unknown }[]) =>
			Object.fromEntries(
				columns.map((column) => [column.id, columnDisplayMeta(column).icon]),
			);
		const members = icons(makeMemberColumns(t, noop));
		const invitations = icons(makeInvitationColumns(t, noop));

		expect(members.status).toBe(COLUMN_ICONS.status);
		expect(invitations.status).toBe(members.status);
		expect(invitations.roles).toBe(members.roles);
	});
});
