// Keep the summary as written and drop the commit link the default generator adds.
const functions = {
	getReleaseLine: ({ summary }: { summary: string }) => `- ${summary.trim()}`,
	getDependencyReleaseLine: () => '',
};

export default functions;
