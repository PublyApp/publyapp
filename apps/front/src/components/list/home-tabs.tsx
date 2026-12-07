import { Tabs } from '@radandevist/radan-ui/tabs';

export type HomeTabDef = {
	key: string;
	label: string;
	/** `null` when the API offers no count source: the pill shows « — ». */
	count: number | null;
};

/**
 * The tabs above a list: radan-ui underline tabs, sticky under the topbar,
 * each tab carrying its count. A state switch (no URL), so the tabs are
 * buttons; the active tab keeps its count.
 */
export const HomeTabs = ({
	tabs,
	current,
	onPick,
	label,
}: {
	tabs: readonly HomeTabDef[];
	current: string;
	onPick: (key: string) => void;
	label: string;
}) => (
	<Tabs value={current} onValueChange={(key) => onPick(String(key))}>
		<Tabs.List
			aria-label={label}
			className="sticky top-[calc(var(--page-pad-top)*-1)] z-(--publy-z-raised) bg-background max-md:-mx-4 max-md:px-4"
		>
			{tabs.map((tab) => (
				<Tabs.Tab key={tab.key} value={tab.key}>
					{tab.label}
					<Tabs.Count>{tab.count ?? '—'}</Tabs.Count>
				</Tabs.Tab>
			))}
		</Tabs.List>
	</Tabs>
);
