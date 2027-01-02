import { Bone } from '@radandevist/radan-ui/bone';
import type { TablerIcon } from '@tabler/icons-react';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorActions } from '~/components/error-views/error-actions';
import { ErrorKindState } from '~/components/error-views/error-kind-state';
import type { NarrowingCause } from '~/components/list/list-narrowing';
import { NoResultState } from '~/components/list/no-result-state';
import { ErrorStateSurface, StateSurface } from '~/components/ui/state-surface';
import type { ErrorKind } from '~/lib/error-kind';

import type { TableBodyState } from './table-body-state';
import type { TableRowHeight } from './table-row-height';

const SKELETON_ROW_KEYS = [
	'sk-1',
	'sk-2',
	'sk-3',
	'sk-4',
	'sk-5',
	'sk-6',
	'sk-7',
] as const;

export type DataTableStatesProps = {
	testId: string;
	bodyState: TableBodyState;
	resolvedRowHeight: TableRowHeight;
	onRetry: () => void;
	errorContent?: ReactNode;
	emptyContent?: ReactNode;
	/** What narrows the list and how to clear it, when zero rows are a no-result. */
	noResult?: { cause: NarrowingCause; onClear: () => void };
	errorIcon?: TablerIcon;
	errorTitle?: string;
	/** Whether the error surface offers a Retry action. `false` for 403/404,
	 * which the shared resolver marks non-retryable (#2291); omitted keeps the
	 * historical always-retry behaviour. */
	errorRetryable?: boolean;
	/** The classified error family: takes the exact ShopKart OS mapping and
	 * ignores the legacy icon/title/content overrides. */
	errorKind?: ErrorKind;
	/** The real cause, when the caller has it; classified with `navigator.onLine`. */
	error?: unknown;
	emptyIcon?: TablerIcon;
	emptyTitle?: string;
	emptyActions?: ReactNode;
};

type SlotCopy = { description: string | undefined; actions: ReactNode };

/** A slot's `content` prop is either a description string or extra actions;
 * the other half falls back to the shared default. The error slot historically
 * hides the default description as soon as it is given action nodes. */
const slotCopy = (
	content: ReactNode,
	defaultDescription: string,
	hideDefaultWithActions = false,
): SlotCopy => {
	if (typeof content === 'string') {
		return { actions: undefined, description: content };
	}
	return {
		actions: content || undefined,
		description:
			content && hideDefaultWithActions ? undefined : defaultDescription,
	};
};

const ErrorStateBody = ({
	testId,
	onRetry,
	icon,
	title,
	description,
	actions,
	retryable,
	errorKind,
	error,
}: {
	testId: string;
	onRetry: () => void;
	icon?: TablerIcon;
	title: string;
	description: string | undefined;
	actions: ReactNode;
	retryable: boolean;
	errorKind?: ErrorKind;
	error?: unknown;
}) => {
	if (errorKind || error !== undefined) {
		return (
			<ErrorKindState
				scale="inline"
				kind={errorKind}
				error={error}
				onRetry={onRetry}
				testId={`${testId}-error`}
			/>
		);
	}

	return (
		<ErrorStateSurface
			icon={icon}
			title={title}
			description={description}
			actions={
				actions || retryable ? (
					<>
						{actions}
						{retryable ? <ErrorActions retry={onRetry} /> : null}
					</>
				) : undefined
			}
			testId={`${testId}-error`}
		/>
	);
};

/** The non-row bodies a DataTable can show: loading skeleton, error, empty and
 * no-match surfaces. Extracted from `DataTable` verbatim — same markup, same
 * test ids, same copy fallbacks. */
export const DataTableStates = ({
	testId,
	bodyState,
	resolvedRowHeight,
	onRetry,
	errorContent,
	emptyContent,
	noResult,
	errorIcon,
	errorTitle,
	errorRetryable = true,
	errorKind,
	error,
	emptyIcon,
	emptyTitle,
	emptyActions: emptyActionsProp,
}: DataTableStatesProps) => {
	const { t } = useTranslation('common');
	const errorCopy = slotCopy(
		errorContent,
		t('list-error-default-description'),
		true,
	);
	const emptyCopy = slotCopy(emptyContent, t('list-empty-default-description'));
	const emptyActions = emptyActionsProp ?? emptyCopy.actions;

	return (
		<>
			{bodyState === 'loading' ? (
				<div
					className="publy-table-skeleton"
					data-row-height={resolvedRowHeight}
					style={
						{
							'--skeleton-row-height': `${resolvedRowHeight}px`,
						} as CSSProperties
					}
					data-testid={`${testId}-loading`}
				>
					<div className="publy-table-skeleton-header" />
					{SKELETON_ROW_KEYS.map((rowKey) => (
						<div key={rowKey} className="publy-table-skeleton-row">
							<Bone className="size-[26px] shrink-0 rounded-full" />
							<Bone className="h-3 w-40 rounded-full" />
							<Bone className="h-3 w-56 rounded-full" />
							<Bone className="ml-auto h-5 w-16 rounded-full" />
							<Bone className="h-5 w-16 rounded-full" />
						</div>
					))}
				</div>
			) : null}

			{bodyState === 'error' ? (
				<ErrorStateBody
					testId={testId}
					onRetry={onRetry}
					icon={errorIcon}
					title={errorTitle ?? t('list-unavailable-title')}
					description={errorCopy.description}
					actions={errorCopy.actions}
					retryable={errorRetryable}
					errorKind={errorKind}
					error={error}
				/>
			) : null}

			{bodyState === 'empty' ? (
				<StateSurface
					icon={emptyIcon}
					title={emptyTitle ?? t('list-empty-title')}
					description={emptyCopy.description}
					actions={emptyActions}
					testId={`${testId}-empty`}
				/>
			) : null}

			{bodyState === 'no-match' && noResult ? (
				<NoResultState
					cause={noResult.cause}
					onClear={noResult.onClear}
					testId={`${testId}-no-match`}
					searchTestId={`${testId}-search`}
				/>
			) : null}
		</>
	);
};
