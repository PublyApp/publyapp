import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** The top of an edit page: back link, title, one description. */
export const EditPageHeader = ({
	back,
	title,
	description,
}: {
	back: ReactNode;
	title: string;
	description: string;
}) => (
	<div className="space-y-2">
		{back}
		<h1 className="publy-type-page-title">{title}</h1>
		<p className="text-sm text-muted-foreground">{description}</p>
	</div>
);

/** Why the fields cannot be changed, right under the header. */
export const EditLockedNote = ({ isLocked }: { isLocked: boolean }) => {
	const { t } = useTranslation('common');

	if (!isLocked) {
		return null;
	}

	return (
		<p className="text-sm text-muted-foreground" data-testid="edit-locked-note">
			{t('role-unavailable-for-you')}
		</p>
	);
};
