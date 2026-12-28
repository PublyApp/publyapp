import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { TenantPostRow } from '~/lib/query/tenant-posts';
import { formatDateTime } from '~/utils/format-time';

import { DraftRowActions } from './_draft-row-actions';

/** A draft as a phone card: the table's columns, the row menu at the end of
 * the top line, and the card opens the editor like the excerpt link. */
export const makeDraftPhoneCard =
	({
		t,
		language,
		onEdit,
		onBin,
	}: {
		t: (key: string, options?: Record<string, unknown>) => string;
		language: string;
		onEdit: (postId: string) => void;
		onBin: (postId: string) => void;
	}): ((row: TenantPostRow) => DataTablePhoneCard) =>
	(post) => ({
		title: post.excerpt.slice(0, 280),
		open: {
			label: t('common:list-open-row', { name: post.excerpt.slice(0, 40) }),
			onOpen: () => onEdit(post.id),
		},
		actions: <DraftRowActions post={post} onEdit={onEdit} onBin={onBin} />,
		figures: [
			{
				label: t('common:updated-at'),
				value: post.updatedAt
					? formatDateTime(post.updatedAt, language)
					: '\u2014',
			},
		],
	});
