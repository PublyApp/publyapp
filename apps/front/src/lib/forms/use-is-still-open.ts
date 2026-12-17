import { useEffect, useRef } from 'react';

/** « Still open here », read when an async step ends (not closed by Back). */
export const useIsStillOpen = (isOpen: boolean) => {
	const isStillOpen = useRef(isOpen);
	useEffect(() => {
		isStillOpen.current = isOpen;

		return () => {
			isStillOpen.current = false;
		};
	}, [isOpen]);

	return () => isStillOpen.current;
};
