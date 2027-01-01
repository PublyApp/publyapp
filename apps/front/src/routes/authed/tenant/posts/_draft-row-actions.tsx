import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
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
	const { can } = usePermissions();
	const mayEdit = can(TENANT_PERMISSION.postsEdit);
	const mayDelete = can(TENANT_PERMISSION.postsDelete);
	// An entry the viewer may not use is not offered; with none left, no menu.
	if (!mayEdit && !mayDelete) {
		return null;
	}

	return (
		<DataTableRowActions
			ariaLabel={t('common:actions-for', { name: post.excerpt.slice(0, 40) })}
			testId={`tenant-draft-actions-${post.id}`}
		>
			{mayEdit ? (
				<DropdownMenuItem onClick={() => onEdit(post.id)}>
					{t('common:edit')}
				</DropdownMenuItem>
			) : null}
			{mayDelete ? (
				<DropdownMenuItem variant="destructive" onClick={() => onBin(post.id)}>
					{t('posts:move-to-bin')}
				</DropdownMenuItem>
			) : null}
		</DataTableRowActions>
	);
};
