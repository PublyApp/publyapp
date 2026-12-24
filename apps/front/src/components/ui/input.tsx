import { Input as RadanInput } from '@radandevist/radan-ui/input';
import type { ComponentProps } from 'react';
import { cn } from '~/lib/utils';

/**
 * radan-ui's field (fill, hairline, radius, 44/40 px, focus, invalid). We only
 * keep the native `<input>` API on top: `onChange`, numeric `value`, `type="file"`
 * and the rest pass straight through to the element, so the cast narrows
 * nothing at runtime.
 */
const Input = ({ className, ...props }: ComponentProps<'input'>) => (
	<RadanInput
		className={cn('disabled:pointer-events-none', className)}
		{...(props as ComponentProps<typeof RadanInput>)}
	/>
);

export { Input };
