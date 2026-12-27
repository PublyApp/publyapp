import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { NoMatchStateSurface } from '~/components/ui/state-surface';

import type { NarrowingCause } from './list-narrowing';

/** Puts the focus back in the list's search box once its Clear button is gone. */
export const focusSearch = (testId: string) => {
	const box = document.querySelector<HTMLElement>(
		`[data-testid="${testId}-search"]`,
	);
	(box instanceof HTMLInputElement
		? box
		: box?.querySelector('input')
	)?.focus();
};

/**
 * « No results »: the text names what narrows the list, and Clear removes it.
 * `onClear` removes the search and the filters; the focus then goes to the
 * search box.
 */
export const NoResultState = ({
	cause,
	onClear,
	testId,
	listTestId,
	className,
}: {
	cause: NarrowingCause;
	onClear: () => void;
	testId?: string;
	/** The list's test id: where the search box is found again. */
	listTestId?: string;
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
						if (listTestId) {
							focusSearch(listTestId);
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
