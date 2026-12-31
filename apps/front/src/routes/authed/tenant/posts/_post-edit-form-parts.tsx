import { useTranslation } from 'react-i18next';
import { Field, FormActionBar } from '~/components/field';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import {
	toTenantProjectItems,
	type useTenantProjectsQuery,
} from '~/lib/query/tenant-projects';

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
