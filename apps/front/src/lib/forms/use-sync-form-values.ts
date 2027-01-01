import { useEffect } from 'react';
import type { FieldValues, UseFormReset } from 'react-hook-form';

/** Applies what the server sent to the fields still pristine, keeping what the user already edited (a plain reset would overwrite it on every background refetch). */
export const useSyncFormValues = <T extends FieldValues>(
	reset: UseFormReset<T>,
	values: T | null,
) => {
	useEffect(() => {
		if (values === null) {
			return;
		}
		reset(values, { keepDirtyValues: true });
	}, [reset, values]);
};
