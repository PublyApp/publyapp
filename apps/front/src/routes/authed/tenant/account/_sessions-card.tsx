import {
	IconDeviceDesktop,
	IconDeviceMobile,
	IconDevices,
	IconLogout,
} from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { FieldRowsSkeleton } from '~/components/ui/detail-skeleton';
import { SectionCard } from '~/components/ui/section-card';
import { formatRelativePast } from '~/lib/dates/relative-time';
import {
	toOwnSessions,
	useOwnSessionsQuery,
	type OwnSession,
} from '~/lib/query/tenant-account-sessions';
import {
	describeUserAgent,
	type DeviceDescription,
} from '~/lib/session/describe-user-agent';

import { useSessionActions } from './_use-session-actions';

const DEVICE_ICONS = {
	desktop: IconDeviceDesktop,
	mobile: IconDeviceMobile,
	unknown: IconDevices,
} as const;

/** The mock-up's destructive outline, from the suspended-chip tokens. */
const CLOSE_BUTTON =
	'h-7 rounded-(--publy-radius-control) border border-(--publy-chip-suspended-border) text-(--publy-chip-suspended-text) hover:bg-(--publy-chip-suspended-bg)';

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
				<Badge className="rounded-full border-(--publy-chip-active-border) bg-(--publy-chip-active-bg) text-(--publy-chip-active-text)">
					{t('this-session')}
				</Badge>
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

/** What the confirmation dialog is about: one session, every other, or nothing. */
type Closing = { kind: 'one'; session: OwnSession } | { kind: 'others' } | null;

export const SessionsCard = ({ tenantId }: { tenantId: string | null }) => {
	const { t } = useTranslation('account');
	const deviceName = useDeviceName();
	const query = useOwnSessionsQuery(tenantId);
	const actions = useSessionActions(tenantId);
	const [closing, setClosing] = useState<Closing>(null);
	const sessions = toOwnSessions(query.data);
	const others = sessions.filter((session) => !session.isCurrent);

	const confirm = async () => {
		if (closing?.kind === 'one') {
			await actions.closeSession(closing.session.id);
		} else if (closing?.kind === 'others') {
			await actions.closeOtherSessions();
		}
		setClosing(null);
	};

	return (
		<>
			<SectionCard
				label={
					query.data
						? `${t('active-sessions')} · ${sessions.length}`
						: t('active-sessions')
				}
				icon={<IconDeviceDesktop aria-hidden="true" />}
				// Keeps the header's height when « close all » steps aside (no layout
				// shift); wraps the action under the label on a narrow screen.
				headerClassName="min-h-10 flex-wrap"
				action={
					others.length > 0 ? (
						<Button
							type="button"
							variant="outline"
							size="xs"
							className={CLOSE_BUTTON}
							onClick={() => setClosing({ kind: 'others' })}
						>
							{t('sign-out-other-sessions')}
						</Button>
					) : null
				}
			>
				<div data-testid="tenant-account-sessions">
					<QueryDisplay
						query={query}
						LoadingSlot={
							<FieldRowsSkeleton
								count={3}
								className="p-4"
								rowClassName="h-9 w-full"
							/>
						}
					>
						{() => (
							<ul>
								{sessions.map((session) => (
									<SessionRow
										key={session.id}
										session={session}
										now={new Date(query.dataUpdatedAt)}
										onClose={(row) => setClosing({ kind: 'one', session: row })}
									/>
								))}
							</ul>
						)}
					</QueryDisplay>
				</div>
			</SectionCard>
			<ConfirmDialog
				isOpen={closing !== null}
				title={
					closing?.kind === 'one'
						? t('sign-out-session-title')
						: t('sign-out-other-sessions-title')
				}
				description={
					closing?.kind === 'one'
						? t('sign-out-session-description', {
								device: deviceName(
									describeUserAgent(closing.session.userAgent),
								),
							})
						: t('sign-out-other-sessions-description')
				}
				confirmLabel={
					closing?.kind === 'one'
						? t('sign-out-session')
						: t('sign-out-other-sessions')
				}
				isPending={actions.isPending}
				onConfirm={() => void confirm()}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setClosing(null);
					}
				}}
			/>
		</>
	);
};
