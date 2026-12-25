import { useTranslation } from 'react-i18next';
import {
	type FailureDetail,
	failureCauseText,
} from '~/lib/publishing/publication-failure';

/** The cause sentence of a Failed/Paused row ("Failed: ..." / "Paused: ...").
 * The one place that turns category, reason code and provider text into words,
 * shared by history, queue and calendar. */
export const PublicationFailureCauseText = ({
	status,
	category,
	reason,
	cause,
	detail,
}: {
	status: string;
	category: string | null;
	reason: string | null;
	cause: string | null;
	detail?: FailureDetail;
}) => {
	const { t } = useTranslation('posts');
	const text = failureCauseText({
		status,
		category,
		reason,
		cause,
		detail,
	});
	const causeText = text.causeKey === undefined ? text.cause : t(text.causeKey);
	let shown = causeText ?? '';
	if (text.messageKey !== null) {
		shown =
			causeText === null
				? t(text.messageKey, text.messageParams)
				: t('posts:publication-reason-with-cause', {
						message: t(text.messageKey, text.messageParams),
						cause: causeText,
					});
	}
	if (text.progress !== undefined) {
		shown = t('posts:publication-with-progress', {
			progress: t('posts:publication-progress', text.progress),
			message: shown,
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
