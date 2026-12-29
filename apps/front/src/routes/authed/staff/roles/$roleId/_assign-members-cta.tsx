import { IconUserPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';

/** « Add members », in the header of the role: the same button on every tab. */
export const AssignMembersCta = ({ onClick }: { onClick: () => void }) => {
	const { t } = useTranslation('common');

	return (
		<Button
			type="button"
			size="sm"
			onClick={onClick}
			data-testid="staff-role-add-members"
		>
			<IconUserPlus aria-hidden="true" className="size-4" />
			{t('add-people-title')}
		</Button>
	);
};
