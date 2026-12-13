/** Copy of `selected` with `id` added (checked) or removed. */
export const toggleInSet = (
	selected: Iterable<string>,
	id: string,
	checked: boolean,
) => {
	const next = new Set(selected);
	next[checked ? 'add' : 'delete'](id);
	return next;
};
