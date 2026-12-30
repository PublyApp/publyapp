import { useState } from 'react';
import { useDrawerHistory } from '~/lib/url-state/use-drawer-history';

/** The add-people panel of a role: the URL flag opens it, the permission makes it exist. */
export const useAddPeopleFlow = ({
	canAssign,
	isFlagOn,
	onOpenChange,
}: {
	canAssign: boolean;
	isFlagOn: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const [choices, setChoices] = useState(0);
	const isOpen = canAssign && isFlagOn;
	// Opening PUSHES an entry, so Back closes the panel and keeps the page.
	const history = useDrawerHistory({
		isOpen,
		isDirty: choices > 0,
		onOpenChange,
	});

	return {
		canAssign,
		choices,
		isOpen,
		setOpen: history.setOpen,
		setChoices,
		dialogs: history.dialogs,
	};
};

export type AddPeopleFlow = ReturnType<typeof useAddPeopleFlow>;
