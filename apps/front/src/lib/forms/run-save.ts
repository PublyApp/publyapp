/** Runs a save; false when it was refused, after `onFailure` has reported why. */
export const runSave = async <Saved>(
	save: () => Promise<Saved>,
	onFailure: (error: unknown) => void,
): Promise<boolean> => {
	try {
		await save();
		return true;
	} catch (error) {
		onFailure(error);
		return false;
	}
};
