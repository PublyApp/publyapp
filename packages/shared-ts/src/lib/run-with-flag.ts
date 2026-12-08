/**
 * Runs `task` with a busy flag raised and always lowers it afterwards, even
 * when the task throws. Lives outside any component or hook so the `finally`
 * stays a plain function (the React Compiler cannot lower it inside a hook).
 */
export const runWithFlag = async (
	setFlag: (isOn: boolean) => void,
	task: () => Promise<void>,
): Promise<void> => {
	setFlag(true);
	try {
		await task();
	} finally {
		setFlag(false);
	}
};
