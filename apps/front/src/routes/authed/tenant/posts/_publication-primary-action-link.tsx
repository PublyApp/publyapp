import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { PublicationFailureAction } from '~/lib/publishing/publication-failure';

/** The one link a failure category asks for (reconnect, edit the post, check the
 * provider profile): shared by History, the queue and the calendar so a category
 * means the same action everywhere. */
export const PrimaryActionLink = ({
	primaryAction,
	postId,
	profileUrl,
}: {
	primaryAction: PublicationFailureAction;
	postId: string | null | undefined;
	profileUrl: string | null;
}) => {
	const { t } = useTranslation('posts');

	if (primaryAction === 'reconnect') {
		return (
			<Link
				to="/tenant/settings/integrations"
				className="publy-record-link max-md:inline-flex max-md:min-h-11 max-md:items-center"
				data-testid="tenant-posts-publication-primary-action"
			>
				{t('posts:publication-action-reconnect')}
			</Link>
		);
	}

	if (primaryAction === 'edit' && postId) {
		return (
			<Link
				to="/tenant/posts/$postId/edit"
				params={{ postId }}
				className="publy-record-link max-md:inline-flex max-md:min-h-11 max-md:items-center"
				data-testid="tenant-posts-publication-primary-action"
			>
				{t('posts:publication-action-edit')}
			</Link>
		);
	}

	if (primaryAction === 'review' && profileUrl !== null) {
		return (
			<a
				href={profileUrl}
				target="_blank"
				rel="noopener noreferrer"
				className="publy-record-link max-md:inline-flex max-md:min-h-11 max-md:items-center"
				data-testid="tenant-posts-publication-role-link"
			>
				{t('posts:publication-review-open-profile')}
			</a>
		);
	}

	return null;
};
