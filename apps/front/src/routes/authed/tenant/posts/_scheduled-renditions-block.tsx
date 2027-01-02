import { Bone } from '@radandevist/radan-ui/bone';
import { skipToken } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import {
	tenantScheduledPublicationsApi,
	toScheduledPublicationRows,
} from '~/lib/query/tenant-scheduled-publications';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { TenantReadOnlyCardError } from '../_read-only-query-slots';
import type { ComposerImage } from './_destination-media-field';
import { PostScheduleActions } from './_post-schedule-actions';
import { CUSTOMIZABLE_STATUSES } from './_preload-spec';
import { useScheduleActions } from './_schedule-actions';
import {
	ScheduledPublicationCustomized,
	ScheduledPublicationStatus,
	ScheduledPublicationTime,
} from './_scheduled-publication-display';
import { ScheduledRenditionEditor } from './_scheduled-rendition-editor';
import type { SegmentDraft } from './_segment-draft';
import type { PublishSelection } from './_use-publish-selection';

/** The destinations this post is already scheduled to (one row each, a
 * replaced publication left out): each can be customized after scheduling.
 * Hidden without `tenant.posts.publish` (the rendition PUT/DELETE require it)
 * and while the post has none; a failed load shows its failure instead of
 * silently hiding the block. */
export const ScheduledRenditionsBlock = ({
	postId,
	tenantId,
	selection,
	body,
	segments,
	images,
	isPostDirty,
}: {
	postId: string;
	tenantId: string | null;
	selection: PublishSelection;
	body: string;
	segments: readonly SegmentDraft[];
	images: readonly ComposerImage[];
	isPostDirty: boolean;
}) => {
	const { t } = useTranslation(['posts']);
	const { can } = usePermissions();
	const [openId, setOpenId] = useState<string | null>(null);
	// An unresolved tenant has no key: `skipToken`, never an empty id.
	const query = tenantScheduledPublicationsApi.postPublications.useQuery({
		variables: tenantId === null ? skipToken : { postId, tenantId },
	});
	const { handlers, windows } = useScheduleActions();
	// The server already leaves out cancelled and replaced rows.
	const allRows = toScheduledPublicationRows(query.data);
	const rows = allRows.filter(
		(row) => row.status !== null && CUSTOMIZABLE_STATUSES.includes(row.status),
	);

	const canCustomize = can(TENANT_PERMISSION.postsPublish);
	// The page mounts this block once the post (and its organisation) is loaded;
	// with no organisation there is no key and nothing to open.
	if (tenantId === null || !canCustomize) {
		return null;
	}
	return (
		<>
			<QueryDisplay
				query={query}
				isEmpty={() => rows.length === 0}
				LoadingSlot={
					<div
						className="h-9 w-full"
						data-testid="tenant-posts-scheduled-destinations-loading"
					>
						<Bone className="size-full rounded-large" />
					</div>
				}
				ErrorSlot={({ error }) =>
					shouldLogoutForFailure(error) ? (
						<LogoutRedirect />
					) : (
						<TenantReadOnlyCardError
							onRetry={() => void query.refetch()}
							titleKey="common:list-unavailable-title"
							descriptionKey="common:list-error-default-description"
							error={error}
							testId="tenant-posts-scheduled-destinations-error"
						/>
					)
				}
				EmptySlot={null}
			>
				<section
					className="@container mt-6 space-y-3"
					data-testid="tenant-posts-scheduled-destinations"
				>
					<div>
						<h2 className="text-[13px] font-medium text-foreground">
							{t('posts:scheduled-destinations-heading')}
						</h2>
						<p className="publy-type-helper text-muted-foreground">
							{t('posts:scheduled-destinations-description')}
						</p>
					</div>
					<PostScheduleActions
						postId={postId}
						rows={allRows}
						handlers={handlers}
					/>
					<ul className="space-y-6">
						{rows.map((row) => {
							const isOpen = openId === row.publicationId;
							return (
								<li
									key={row.publicationId}
									className="space-y-3"
									data-testid="tenant-posts-scheduled-destination"
								>
									{/* Very narrow: handle, then status and date, then the action. Narrow
										 (the edit column is ~35rem even on a wide screen): handle and
										 action on one line, status and date under them. Wide container:
										 one aligned line per destination. */}
									<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @2xl:grid-cols-[minmax(0,1fr)_8rem_12rem_auto] @2xl:gap-x-4">
										<span
											className="col-span-2 col-start-1 row-start-1 min-w-0 truncate text-sm font-medium @sm:col-span-1"
											title={row.accountDisplayHandle ?? undefined}
										>
											{row.accountDisplayHandle ?? ''}
										</span>
										<div className="col-span-2 row-start-2 flex flex-wrap items-center gap-x-4 gap-y-1 @2xl:contents">
											<div className="flex flex-wrap items-center gap-2">
												<ScheduledPublicationStatus row={row} />
												<ScheduledPublicationCustomized
													customized={row.customized}
												/>
											</div>
											<ScheduledPublicationTime row={row} />
										</div>
										<Button
											type="button"
											variant="outline"
											size="sm"
											className="col-span-2 row-start-3 shrink-0 justify-self-start whitespace-nowrap @sm:col-span-1 @sm:col-start-2 @sm:row-start-1 @sm:justify-self-end @2xl:col-start-4"
											aria-expanded={isOpen}
											aria-label={t('posts:destination-customize-aria', {
												destination: row.accountDisplayHandle ?? '',
											})}
											data-testid="tenant-posts-scheduled-customize"
											onClick={() =>
												setOpenId(isOpen ? null : row.publicationId)
											}
										>
											{t('posts:destination-customize')}
										</Button>
									</div>
									{isOpen ? (
										<ScheduledRenditionEditor
											row={row}
											tenantId={tenantId}
											target={selection.targets.find(
												(candidate) => candidate.id === row.socialAccountId,
											)}
											body={body}
											segments={segments}
											images={images}
											isPostDirty={isPostDirty}
											onClose={() => setOpenId(null)}
										/>
									) : null}
								</li>
							);
						})}
					</ul>
				</section>
			</QueryDisplay>
			{/* Outside the block, which goes when no account is left to show: the window keeps its say (a refusal, a typed date) even then. */}
			{windows}
		</>
	);
};
