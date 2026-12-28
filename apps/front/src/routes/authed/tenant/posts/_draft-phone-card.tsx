import { useTranslation } from 'react-i18next';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import { DataTableRowActions } from '~/components/table/row-actions';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import type { TenantPostRow } from '~/lib/query/tenant-posts';
import { formatDateTime } from '~/utils/format-time';

/** The draft's row menu: edit, or move to the bin. */
export const DraftRowActions = ({
	post,
	onEdit,
	onBin,
}: {
	post: TenantPostRow;
	onEdit: (postId: string) => void;
	onBin: (postId: string) => void;
}) => {
	const { t } = useTranslation(['posts', 'common']);
	return (
		<DataTableRowActions
			ariaLabel={t('common:actions-for', { name: post.excerpt.slice(0, 40) })}
			testId={`tenant-draft-actions-${post.id}`}
		>
			<DropdownMenuItem onClick={() => onEdit(post.id)}>
				{t('common:edit')}
			</DropdownMenuItem>
			<DropdownMenuItem variant="destructive" onClick={() => onBin(post.id)}>
				{t('posts:move-to-bin')}
			</DropdownMenuItem>
		</DataTableRowActions>
	);
};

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
		title: (
			<span className="line-clamp-3 break-words" title={post.excerpt}>
				{post.excerpt.slice(0, 280)}
			</span>
		),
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
