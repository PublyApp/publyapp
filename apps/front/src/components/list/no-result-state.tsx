import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { NoMatchStateSurface } from '~/components/ui/state-surface';

import type { NarrowingCause } from './list-narrowing';

/** Puts the focus back in the list's search box once its Clear button is gone. */
const focusSearch = (searchTestId: string) => {
	const box = document.querySelector<HTMLElement>(
		`[data-testid="${searchTestId}"]`,
	);
	(box instanceof HTMLInputElement
		? box
		: box?.querySelector('input')
	)?.focus();
};

/** « No results »: names what narrows the list; Clear removes it, then focuses the search. */
export const NoResultState = ({
	cause,
	onClear,
	testId,
	searchTestId,
	className,
}: {
	cause: NarrowingCause;
	onClear: () => void;
	testId?: string;
	searchTestId?: string;
	className?: string;
}) => {
	const { t } = useTranslation('common');
	return (
		<NoMatchStateSurface
			title={t('list-no-match-title')}
			description={t(`list-no-match-${cause}`)}
			actions={
				<Button
					type="button"
					variant="outline"
					onClick={() => {
						onClear();
						if (searchTestId) {
							focusSearch(searchTestId);
						}
					}}
				>
					{t('clear')}
				</Button>
			}
			testId={testId}
			className={className}
		/>
	);
};
