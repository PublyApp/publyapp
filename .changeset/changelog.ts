// Keep the summary as written and drop the commit link the default generator
// adds. The `### Minor Changes` / `### Patch Changes` headings stay: the hook
// formats one entry, it cannot rename the groups.
const functions = {
	getReleaseLine: ({ summary }: { summary: string }) => `- ${summary.trim()}`,
	getDependencyReleaseLine: () => '',
};

export default functions;
