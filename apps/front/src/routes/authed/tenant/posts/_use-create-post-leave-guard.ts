import { useState } from 'react';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';

import type { DeferredImageSelection } from './_post-image-picker';
import type { DestinationOverridesState } from './_use-destination-overrides';
import type { PublishSelection } from './_use-publish-selection';

/** The create drawer's leave question: it is asked on every way out when
 * something differs from what the drawer opened with (text, an image not yet
 * handed over, a profile choice, a customized text, a picked date), and never
 * while a request is in flight (the draft may already exist). */
export const useCreatePostLeaveGuard = ({
	isOpen,
	onOpenChange,
	isBusy,
	isFormDirty,
	deferredImages,
	selection,
	destinationOverrides,
	onCloseWhileBusy,
	onDrop,
}: {
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	isBusy: boolean;
	isFormDirty: boolean;
	deferredImages: readonly DeferredImageSelection[];
	selection: PublishSelection;
	destinationOverrides: DestinationOverridesState;
	/** A close while a request is in flight: the text is kept. */
	onCloseWhileBusy: () => void;
	/** The close drops what was typed (the form, the handoff). */
	onDrop: () => void;
}) => {
	const [hasScheduleEntry, setHasScheduleEntry] = useState(false);
	const hasChanged =
		isFormDirty ||
		deferredImages.some((image) => !image.attachedAssetId) ||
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
				if (isBusy) {
					onCloseWhileBusy();
				} else {
					drop();
				}
			}
			onOpenChange(next);
		},
		// Only the address is left: a same-page change keeps the drawer.
		keepsOpen: ({ current, next }) => next.pathname === current.pathname,
	});

	return { guard, drop, setHasScheduleEntry };
};
