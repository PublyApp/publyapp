import { Link } from '@tanstack/react-router';
import type { TenantPostRow } from '~/lib/query/tenant-posts';
import { formatDateTime } from '~/utils/format-time';

/** The draft's excerpt as a link to its editor; the date column folds under
 * it when hidden. */
export const DraftExcerptCell = ({
	post,
	language,
}: {
	post: TenantPostRow;
	language: string;
}) => (
	<Link
		to="/tenant/posts/$postId/edit"
		params={{ postId: post.id }}
		className="flex min-w-0 flex-col justify-center no-underline"
	>
		<span className="publy-record-link min-w-0 truncate" title={post.excerpt}>
			{post.excerpt.slice(0, 280)}
		</span>
		{post.updatedAt ? (
			<span className="hidden text-xs text-muted-foreground [[data-hidden-columns~=updated\_at]_&]:block">
				{formatDateTime(post.updatedAt, language)}
			</span>
		) : null}
	</Link>
);
