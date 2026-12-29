import { useState } from 'react';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';

import type { DeferredImageSelection } from './_post-image-picker';
import type { DestinationOverridesState } from './_use-destination-overrides';
import type { PublishSelection } from './_use-publish-selection';

/** The create drawer's leave question: it is asked on every way out when
 * something differs from what the drawer opened with (text, an image not yet
 * handed over or edited since, a profile choice, a customized text, a date
 * entered), and never while a request is in flight. Every close drops it all. */
export const useCreatePostLeaveGuard = ({
	isOpen,
	onOpenChange,
	isBusy,
	isFormDirty,
	deferredImages,
	selection,
	destinationOverrides,
	hasImageEdits,
	onDrop,
}: {
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	isBusy: boolean;
	isFormDirty: boolean;
	deferredImages: readonly DeferredImageSelection[];
	selection: PublishSelection;
	destinationOverrides: DestinationOverridesState;
	/** An image taken out, or its text or order changed, since it went across. */
	hasImageEdits: boolean;
	/** Every close drops what was typed (the form, the handoff). */
	onDrop: () => void;
}) => {
	const [hasScheduleEntry, setHasScheduleEntry] = useState(false);
	const hasChanged =
		isFormDirty ||
		deferredImages.some((image) => !image.attachedAssetId) ||
		hasImageEdits ||
		selection.selectedIds.length !== selection.targets.length ||
		Object.keys(destinationOverrides.overrides).length > 0 ||
		hasScheduleEntry;

	const drop = () => {
		onDrop();
		selection.reset();
		setHasScheduleEntry(false);
	};

	const guard = useUnsavedChangesGuard({
		isOpen,
		isDirty: hasChanged && !isBusy,
		onOpenChange: (next) => {
			if (!next) {
				drop();
			}
			onOpenChange(next);
		},
		// Only the address is left: a same-page change keeps the drawer.
		keepsOpen: ({ current, next }) => next.pathname === current.pathname,
	});

	return { guard, drop, setHasScheduleEntry };
};
