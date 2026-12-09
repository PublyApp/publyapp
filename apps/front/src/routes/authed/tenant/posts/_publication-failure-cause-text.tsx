import { useTranslation } from 'react-i18next';
import { failureCauseText } from '~/lib/publishing/publication-failure';

/** The cause sentence of a Failed/Paused row ("Failed: ..." / "Paused: ...").
 * The one place that turns category, reason code and provider text into words,
 * shared by history, queue and calendar. */
export const PublicationFailureCauseText = ({
	status,
	category,
	reason,
	cause,
}: {
	status: string;
	category: string | null;
	reason: string | null;
	cause: string | null;
}) => {
	const { t } = useTranslation('posts');
	const text = failureCauseText({ status, category, reason, cause });
	let shown = text.cause ?? '';
	if (text.messageKey !== null) {
		shown =
			text.cause === null
				? t(text.messageKey)
				: t('posts:publication-reason-with-cause', {
						message: t(text.messageKey),
						cause: text.cause,
					});
	}

	return (
		<>
			{t(
				status === 'paused'
					? 'posts:publication-paused-cause'
					: 'posts:publication-failed-cause',
				{ cause: shown },
			)}
		</>
	);
};
