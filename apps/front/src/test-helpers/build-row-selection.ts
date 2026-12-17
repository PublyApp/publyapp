import type { UseRowSelectionResult } from '~/components/table/use-row-selection';

/**
 * A fake `UseRowSelectionResult` driven by the selected row ids, so a
 * bulk-action suite can render its surface already in selection mode.
 */
export const buildRowSelection = (
	selectedIds: string[],
): UseRowSelectionResult => ({
	rowSelection: Object.fromEntries(selectedIds.map((id) => [id, true])),
	selectedKeys: new Set(selectedIds),
	selectedCount: selectedIds.length,
	isSelectionMode: true,
	onSelectionChange: () => undefined,
	clearSelection: () => undefined,
});
