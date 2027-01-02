import type { TenantPublicationRow } from '~/lib/query/tenant-publications';
import { formatInZone } from '~/utils/format-time';

import {
	MutedWhenSuperseded,
	ScheduledPublicationCustomized,
} from './_scheduled-publication-display';

/** The post text; the account and date columns fold under it when hidden. */
export const HistoryPostCell = ({
	publication,
	language,
}: {
	publication: TenantPublicationRow;
	language: string;
}) => (
	<MutedWhenSuperseded superseded={publication.superseded}>
		<span
			className="block min-w-0 truncate"
			title={publication.postExcerpt ?? undefined}
		>
			{publication.postExcerpt ?? '\u2014'}
		</span>
		{publication.accountLabel ? (
			<span
				data-testid="tenant-posts-history-account-inline"
				className="hidden items-center gap-1 text-xs text-muted-foreground [[data-hidden-columns~=account\_label]_&]:flex"
			>
				<span className="min-w-0 truncate" title={publication.accountLabel}>
					{publication.accountLabel}
				</span>
				<span className="shrink-0">
					<ScheduledPublicationCustomized customized={publication.customized} />
				</span>
			</span>
		) : null}
		{publication.updatedAt ? (
			<span className="hidden text-xs text-muted-foreground [[data-hidden-columns~=updated\_at]_&]:block">
				{formatInZone(publication.updatedAt, undefined, language)}
			</span>
		) : null}
	</MutedWhenSuperseded>
);
