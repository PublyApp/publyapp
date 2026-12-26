import { useEffect, useRef, type RefObject } from 'react';

/**
 * Whether the page that started something is still there. An action that ends
 * later (a save, a publish) checks it before it navigates: a person who left
 * for another organisation meanwhile must not be sent back.
 */
export const useIsMounted = (): RefObject<boolean> => {
	const isMounted = useRef(false);
	useEffect(() => {
		isMounted.current = true;

		return () => {
			isMounted.current = false;
		};
	}, []);

	return isMounted;
};
