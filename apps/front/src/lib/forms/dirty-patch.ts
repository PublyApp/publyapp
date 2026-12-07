import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

/** The edited fields of a form: the trimmed value, or null when emptied. */
export type DirtyPatch<F extends string> = { [K in F]?: string | null };

type DirtyFlags = Record<string, unknown>;

/** The edited fields only: trimmed, an empty string becomes null. */
export const buildDirtyPatch = <F extends string>(
	values: Partial<Record<F, string | undefined>>,
	dirtyFields: DirtyFlags,
	fields: readonly F[],
): DirtyPatch<F> => {
	const entries = fields
		.filter((field) => dirtyFields[field])
		.map((field) => [field, (values[field] ?? '').trim() || null] as const);

	return Object.fromEntries(entries) as DirtyPatch<F>;
};

/** After a durable write: mark only the committed fields clean at their new values. */
export const commitDirtyFields = <V extends FieldValues>(
	methods: UseFormReturn<V>,
	values: V,
	dirtyFields: DirtyFlags,
	fields: readonly Path<V>[],
): void => {
	for (const field of fields) {
		if (dirtyFields[field]) {
			methods.resetField(field, { defaultValue: values[field] });
		}
	}
};
