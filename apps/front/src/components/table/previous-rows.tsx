import type { ReactNode } from 'react';

import {
	PreviousRowsContext,
	usePreviousRows,
	usePreviousRowsProps,
	useRowsBusy,
} from './use-previous-rows';

export const PreviousRowsProvider = ({
	value,
	children,
}: {
	value: boolean;
	children: ReactNode;
}) => <PreviousRowsContext value={value}>{children}</PreviousRowsContext>;

/** Actions on a set of rows (the bulk bar): not offered on the previous ones. */
export const CurrentRowsOnly = ({ children }: { children: ReactNode }) => (
	<>{usePreviousRows() ? null : children}</>
);

/** The rows of a list that is not a table (cards, history). Two elements: a
 * screen reader ignores what an `inert` element says, `aria-busy` included. */
export const PreviousRowsRegion = ({
	className,
	rowsClassName,
	testId,
	children,
}: {
	className?: string;
	rowsClassName: string;
	testId?: string;
	children: ReactNode;
}) => (
	<div className={className} aria-busy={useRowsBusy()}>
		<div {...usePreviousRowsProps(rowsClassName)} data-testid={testId}>
			{children}
		</div>
	</div>
);
