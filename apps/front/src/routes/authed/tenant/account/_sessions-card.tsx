import { Bone } from '@radandevist/radan-ui/bone';
import {
	IconDeviceDesktop,
	IconDeviceMobile,
	IconDevices,
	IconLogout,
} from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorKindState } from '~/components/error-views/error-kind-state';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { StatusPill } from '~/components/ui/product-page';
import { SectionCard } from '~/components/ui/section-card';
import { ErrorStateSurface } from '~/components/ui/state-surface';
import {
	toOwnSessions,
	useOwnSessionsQuery,
	type OwnSession,
} from '~/lib/query/tenant-account-sessions';
import { resolveQueryError } from '~/lib/server/query-error-resolver';
import {
	describeUserAgent,
	type DeviceDescription,
} from '~/lib/session/describe-user-agent';
import { formatRelativePast } from '~/utils/format-time';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { useSessionActions } from './_use-session-actions';

const DEVICE_ICONS = {
	desktop: IconDeviceDesktop,
	mobile: IconDeviceMobile,
	unknown: IconDevices,
} as const;

/** The mock-up's destructive outline, from the suspended-chip tokens. */
const CLOSE_BUTTON =
	'h-7 rounded-(--publy-radius-control) border border-(--publy-chip-suspended-border) text-(--publy-chip-suspended-text) hover:bg-(--publy-chip-suspended-bg)';

const SKELETON_ROWS = ['sk-1', 'sk-2', 'sk-3'] as const;

/** Same size as the real rows: 36 px tile, 14 px padding. */
const SessionsSkeleton = () => (
	<ul aria-hidden="true">
		{SKELETON_ROWS.map((key) => (
			<li
				key={key}
				className="flex items-center gap-3.5 border-b px-4 py-3.5 last:border-b-0"
			>
				<Bone className="size-9 shrink-0 rounded-[10px]" />
				<span className="flex min-w-0 flex-1 flex-col">
					<Bone className="h-5 w-40" />
					<Bone className="h-4 w-28" />
				</span>
			</li>
		))}
	</ul>
);

const iconKind = (device: DeviceDescription) => {
	if (device.kind === 'app') {
		return 'mobile';
	}
	return device.kind === 'browser' ? device.device : 'unknown';
};

const useDeviceName = () => {
	const { t } = useTranslation('account');
	return (device: DeviceDescription): string => {
		if (device.kind === 'app') {
			return t('device-mobile-app');
		}
		if (device.kind === 'unknown') {
			return t('device-unknown');
		}
		if (!device.os) {
			return device.browser;
		}
		return t('device-browser-on-os', {
			browser: device.browser,
			os: device.os,
		});
	};
};

const SessionRow = ({
	session,
	now,
	onClose,
}: {
	session: OwnSession;
	now: Date;
	onClose: (session: OwnSession) => void;
}) => {
	const { t, i18n } = useTranslation('account');
	const deviceName = useDeviceName();
	const device = describeUserAgent(session.userAgent);
	const Icon = DEVICE_ICONS[iconKind(device)];
	const name = deviceName(device);
	const lastActivity =
		(!session.isCurrent && session.lastActivityAt
			? formatRelativePast(session.lastActivityAt, now, i18n.language)
			: null) ?? t('session-active-now');

	return (
		<li
			data-testid="tenant-account-session-row"
			className="flex items-center gap-3.5 border-b px-4 py-3.5 last:border-b-0"
		>
			<span
				aria-hidden="true"
				className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-muted text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]"
			>
				<Icon className="size-[18px]" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="block text-sm font-medium text-foreground sm:truncate">
					{name}
				</span>
				<span className="block text-xs leading-4 text-muted-foreground">
					{lastActivity}
				</span>
			</span>
			{session.isCurrent ? (
				<StatusPill tone="success">{t('this-session')}</StatusPill>
			) : (
				<Button
					type="button"
					variant="outline"
					size="xs"
					className={CLOSE_BUTTON}
					aria-label={t('sign-out-session-named', { device: name })}
					onClick={() => onClose(session)}
				>
					<IconLogout aria-hidden="true" className="size-4" />
					{t('sign-out-session')}
				</Button>
			)}
		</li>
	);
};

/** A refused read says its own cause when the API gives one (403 under
 * impersonation); any other failure keeps the shared wording. */
const SessionsLoadError = ({
	error,
	onRetry,
}: {
	error: Error | null;
	onRetry: () => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const failure = toApiFailure(error);
	const key =
		failure.kind === 'problem' && failure.status === 403
			? failure.translationKey
			: undefined;
	if (key && i18n.exists(key, { ns: 'response-message' })) {
		return (
			<ErrorStateSurface
				title={i18n.t(key, { ns: 'response-message' })}
				testId="tenant-account-sessions-refused"
			/>
		);
	}
	return (
		<ErrorKindState
			scale="inline"
			kind={resolveQueryError(error, t).kind}
			error={error}
			onRetry={onRetry}
		/>
	);
};

/** What the confirmation dialog is about. */
type Closing = { kind: 'one'; session: OwnSession } | { kind: 'others' };

/** The card's frame: the header carries the count and « close all » only once the list is read. */
const SessionsShell = ({
	count,
	onCloseOthers,
	children,
}: {
	count?: number;
	onCloseOthers?: () => void;
	children: ReactNode;
}) => {
	const { t } = useTranslation('account');

	return (
		<SectionCard
			label={
				count === undefined
					? t('active-sessions')
					: `${t('active-sessions')} \u00b7 ${count}`
			}
			icon={<IconDeviceDesktop aria-hidden="true" />}
			// Keeps the header's height when « close all » steps aside (no layout
			// shift); wraps the action under the label on a narrow screen.
			headerClassName="min-h-10 flex-wrap"
			action={
				onCloseOthers ? (
					<Button
						type="button"
						variant="outline"
						size="xs"
						className={CLOSE_BUTTON}
						onClick={onCloseOthers}
					>
						{t('sign-out-other-sessions')}
					</Button>
				) : null
			}
		>
			<div data-testid="tenant-account-sessions">{children}</div>
		</SectionCard>
	);
};

export const SessionsCard = ({ tenantId }: { tenantId: string | null }) => {
	const { t } = useTranslation('account');
	const deviceName = useDeviceName();
	const query = useOwnSessionsQuery(tenantId);
	const actions = useSessionActions(tenantId);
	// The subject stays after closing, so the text holds during the exit animation.
	const [dialog, setDialog] = useState<{ subject?: Closing; isOpen: boolean }>({
		isOpen: false,
	});
	const { subject } = dialog;
	const ask = (next: Closing) => setDialog({ subject: next, isOpen: true });
	const dismiss = () => setDialog({ subject, isOpen: false });

	const confirm = async () => {
		// A click during the exit animation: the member already decided.
		if (!dialog.isOpen) {
			return;
		}
		if (subject?.kind === 'one') {
			await actions.closeSession(subject.session.id);
		} else if (subject?.kind === 'others') {
			await actions.closeOtherSessions();
		}
		dismiss();
	};

	return (
		<>
			<QueryDisplay
				query={query}
				LoadingSlot={
					<SessionsShell>
						<SessionsSkeleton />
					</SessionsShell>
				}
				ErrorSlot={
					<SessionsShell>
						<SessionsLoadError
							error={query.error}
							onRetry={() => void query.refetch()}
						/>
					</SessionsShell>
				}
			>
				{({ data }) => {
					const sessions = toOwnSessions(data);
					const hasOthers = sessions.some((session) => !session.isCurrent);
					return (
						<SessionsShell
							count={sessions.length}
							onCloseOthers={
								hasOthers ? () => ask({ kind: 'others' }) : undefined
							}
						>
							<ul>
								{sessions.map((session) => (
									<SessionRow
										key={session.id}
										session={session}
										now={new Date(query.dataUpdatedAt)}
										onClose={(row) => ask({ kind: 'one', session: row })}
									/>
								))}
							</ul>
						</SessionsShell>
					);
				}}
			</QueryDisplay>
			<ConfirmDialog
				isOpen={dialog.isOpen}
				title={
					subject?.kind === 'one'
						? t('sign-out-session-title')
						: t('sign-out-other-sessions-title')
				}
				description={
					subject?.kind === 'one'
						? t('sign-out-session-description', {
								device: deviceName(
									describeUserAgent(subject.session.userAgent),
								),
							})
						: t('sign-out-other-sessions-description')
				}
				confirmLabel={
					subject?.kind === 'one'
						? t('sign-out-session')
						: t('sign-out-other-sessions')
				}
				isPending={actions.isPending}
				onConfirm={() => void confirm()}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						dismiss();
					}
				}}
			/>
		</>
	);
};
