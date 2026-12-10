import { confirmToneForVariant } from '~/components/ui/confirm-dialog';

/** The menu variant of each staff lifecycle action, defined once: every
 * confirm dialog derives its tone from it (red only for destructive ones). */
const LIFECYCLE_ACTION_VARIANT = {
	suspend: 'destructive',
	reactivate: 'default',
	remove: 'destructive',
	delete: 'destructive',
} as const satisfies Record<string, 'default' | 'destructive'>;

export const lifecycleActionVariant = (
	action: string | null,
): 'default' | 'destructive' =>
	action !== null && action in LIFECYCLE_ACTION_VARIANT
		? LIFECYCLE_ACTION_VARIANT[action as keyof typeof LIFECYCLE_ACTION_VARIANT]
		: 'destructive';

export const lifecycleConfirmTone = (
	action: string | null,
): 'danger' | 'primary' =>
	confirmToneForVariant(lifecycleActionVariant(action));
