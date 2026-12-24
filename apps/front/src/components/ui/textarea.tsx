import * as React from 'react';
import { FIELD_SURFACE } from '~/components/ui/field-surface';
import { cn } from '~/lib/utils';

const Textarea = ({
	className,
	...props
}: React.ComponentProps<'textarea'>) => {
	return (
		<textarea
			data-slot="textarea"
			className={cn(
				FIELD_SURFACE,
				'min-h-20 w-full min-w-0 resize-y px-3 py-2 text-base md:text-sm disabled:pointer-events-none read-only:enabled:cursor-not-allowed read-only:enabled:bg-(--publy-surface-muted) read-only:enabled:text-muted-foreground',
				className,
			)}
			{...props}
		/>
	);
};

export { Textarea };
