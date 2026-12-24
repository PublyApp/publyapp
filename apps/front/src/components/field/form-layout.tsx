import type * as React from 'react';
import { cn } from '~/lib/utils';

/**
 * Handoff form-page foundations (2d/3c/6a): a centered scrolling column
 * (860px default, 760px for account pages, 960px for two-pane create forms)
 * and the sticky bottom action bar with an optional status line. Values live
 * in app.css (`.publy-form-page`, `.publy-form-action-bar`).
 */

const FormPageLayout = ({
	width = 860,
	className,
	...props
}: React.ComponentProps<'div'> & { width?: 760 | 860 | 960 | 1080 }) => {
	return (
		<div
			data-slot="form-page"
			data-width={String(width)}
			className={cn('publy-form-page', className)}
			{...props}
		/>
	);
};

const FormActionBar = ({
	status,
	className,
	children,
	...props
}: React.ComponentProps<'div'> & { status?: React.ReactNode }) => {
	return (
		<div
			data-slot="form-action-bar"
			className={cn('publy-form-action-bar', className)}
			{...props}
		>
			{status ? (
				<span
					data-slot="form-action-bar-status"
					className="publy-form-action-bar-status"
				>
					{status}
				</span>
			) : (
				<span aria-hidden="true" className="max-sm:hidden" />
			)}
			<div className="ml-auto flex items-center gap-2.5 max-sm:w-full max-sm:*:min-w-0 max-sm:*:flex-auto">
				{children}
			</div>
		</div>
	);
};

/**
 * Label of a bar button: `children` everywhere, `short` below `sm` so two or
 * three buttons share a phone width. `children` stays the accessible name.
 */
const ShortOnPhone = ({
	short,
	children,
}: {
	short: string;
	children: React.ReactNode;
}) => (
	<>
		<span className="max-sm:sr-only">{children}</span>
		<span aria-hidden="true" className="sm:hidden">
			{short}
		</span>
	</>
);

export { FormActionBar, FormPageLayout, ShortOnPhone };
