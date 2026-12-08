import { useMemo } from 'react';
import { useNow } from '~/lib/hooks/use-now';

import { buildVisibleMonthWindow } from './_scheduled-publication-helpers';

/** The month the calendar shows, following the shared day clock: it rolls over
 * at local midnight on the month boundary even on a page left open. */
export const useVisibleMonthWindow = () => {
	const today = useNow();

	return useMemo(() => buildVisibleMonthWindow(today), [today]);
};
