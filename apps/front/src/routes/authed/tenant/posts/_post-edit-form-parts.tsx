import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FormActionBar } from '~/components/field';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import {
	toTenantProjectItems,
	type useTenantProjectsQuery,
} from '~/lib/query/tenant-projects';

/** What the viewer's rights allow on the post: locked once they are known and lack the edit right; the fields wait while they load. A failed request locks nothing: the API judges the save. */
export const usePostEditLock = () => {
	const { status, can } = usePermissions();
	const isLocked = status === 'ready' && !can(TENANT_PERMISSION.postsEdit);
	const mayPublish = can(
		TENANT_PERMISSION.postsPublish,
		TENANT_PERMISSION.socialAccountsPublish,
	);
	return { isLocked, isFrozen: isLocked || status === 'pending', mayPublish };
};

/** Why the post cannot be changed, at the top of the page. */
export const PostEditLockedNote = () => {
	const { t } = useTranslation(['common', 'posts']);
	const { isLocked, mayPublish } = usePostEditLock();
	if (!isLocked) {
		return null;
	}

	return (
		<p
			className="text-sm text-muted-foreground"
			data-testid="tenant-post-edit-locked"
		>
			{mayPublish
				? t('posts:post-read-only-can-publish')
				: t('common:role-unavailable-for-you')}
		</p>
	);
};

/** The form's fields, read only for a viewer who may not edit the post. */
export const PostEditFieldset = ({ children }: { children: ReactNode }) => (
	<fieldset disabled={usePostEditLock().isFrozen} className="contents">
		{children}
	</fieldset>
);

/** The refusal the server sent back for the whole form. */
export const PostEditRootError = ({ message }: { message?: string }) =>
	message ? (
		<p className="text-sm text-destructive" role="alert">
			{message}
		</p>
	) : null;

/** The project select, read from the organisation's projects. */
export const PostEditProjectField = ({
	query,
	isDisabled,
}: {
	query: ReturnType<typeof useTenantProjectsQuery>;
	isDisabled: boolean;
}) => {
	const { t } = useTranslation(['posts']);
	return (
		<QueryDisplay query={query} variant="inline">
			{({ data }) => (
				<Field.Select
					name="projectId"
					label={t('posts:project-label')}
					placeholder={t('posts:project-placeholder')}
					isDisabled={isDisabled}
					options={toTenantProjectItems(data).map((p) => ({
						value: p.id,
						label: p.name,
					}))}
				/>
			)}
		</QueryDisplay>
	);
};

/** Save and cancel of the post form. */
export const PostEditFormActions = ({
	isSaving,
	isBusy,
	onCancel,
}: {
	isSaving: boolean;
	isBusy: boolean;
	onCancel: () => void;
}) => {
	const { t } = useTranslation(['posts', 'common']);
	// No save without the right to edit: the bar is not offered.
	if (usePostEditLock().isLocked) {
		return null;
	}

	return (
		<FormActionBar>
			<Button
				type="submit"
				variant="default"
				loading={isSaving}
				disabled={isBusy}
				data-testid="tenant-post-edit-save"
			>
				{t('posts:save')}
			</Button>
			<Button type="button" variant="outline" onClick={onCancel}>
				{t('common:cancel')}
			</Button>
		</FormActionBar>
	);
};
