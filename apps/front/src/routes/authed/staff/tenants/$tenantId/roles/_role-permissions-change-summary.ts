/** Maps permission keys to labels and summarises staged vs saved keys as `+Added, −Removed`. */
export const summarizePermissionChanges = (
	stagedKeys: ReadonlySet<string>,
	baselineKeys: ReadonlySet<string>,
	labelByKey: ReadonlyMap<string, string>,
) => {
	const addedKeys = [...stagedKeys].filter((key) => !baselineKeys.has(key));
	const removedKeys = [...baselineKeys].filter((key) => !stagedKeys.has(key));
	const changeSummary = [
		...addedKeys.map((key) => `+${labelByKey.get(key) ?? key}`),
		...removedKeys.map((key) => `−${labelByKey.get(key) ?? key}`),
	].join(', ');

	return { changeCount: addedKeys.length + removedKeys.length, changeSummary };
};
