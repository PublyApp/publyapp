import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import type { TenantPostRow } from '~/lib/query/tenant-posts';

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
