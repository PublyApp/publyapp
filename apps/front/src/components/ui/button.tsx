import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { IconLoader2 } from '@tabler/icons-react';
import type { VariantProps } from 'class-variance-authority';
import { cn } from '~/lib/utils';

import { buttonVariants } from './button.variants';

type ButtonProps = ButtonPrimitive.Props &
	VariantProps<typeof buttonVariants> & {
		/**
		 * Waiting on the server (visual-consistency rule, radan-ui 0.19): the
		 * button keeps its size and its resting label, which turns transparent
		 * (never removed: it stays the accessible name) under a centred spinner,
		 * and it is disabled with `aria-busy` set. Never swap the label.
		 */
		loading?: boolean;
	};

const Button = ({
	className,
	variant = 'default',
	size = 'default',
	loading = false,
	disabled,
	children,
	...props
}: ButtonProps) => {
	return (
		<ButtonPrimitive
			data-slot="button"
			className={cn(buttonVariants({ variant, size, className }))}
			disabled={disabled || loading}
			aria-busy={loading || undefined}
			{...props}
		>
			{loading ? (
				<>
					<IconLoader2
						aria-hidden="true"
						data-spinner=""
						className="absolute inset-0 m-auto animate-spin"
					/>
					<span className="inline-flex items-center gap-[inherit] opacity-0">
						{children}
					</span>
				</>
			) : (
				children
			)}
		</ButtonPrimitive>
	);
};

export { Button };
