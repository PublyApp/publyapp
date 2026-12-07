import { IconAlertCircle } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import type { BaseSyntheticEvent } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Field, Form } from '~/components/field';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import {
	EntityHeaderSkeleton,
	FieldRowsSkeleton,
} from '~/components/ui/detail-skeleton';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { ErrorStateSurface } from '~/components/ui/state-surface';
import type { TenantAccountProfile } from '~/lib/query/tenant-account-profile';

import {
	ReadOnlyBadge,
	ReadOnlyFieldRow,
	ReadOnlyValue,
} from '../_workspace-page-parts';
import type { AccountProfileValues } from './_profile-form';

const PersonalInformationCard = ({ children }: { children: ReactNode }) => {
	const { t } = useTranslation('account');

	return (
		<Card>
			<CardHeader>
				<CardTitle>{t('personal-information')}</CardTitle>
			</CardHeader>
			<CardContent>{children}</CardContent>
		</Card>
	);
};

export const ProfileLoadingCard = () => (
	<PersonalInformationCard>
		<div className="space-y-4">
			<EntityHeaderSkeleton
				tileClassName="size-14 rounded-[10px]"
				lines={['h-4 w-40', 'h-3 w-56']}
			/>
			<FieldRowsSkeleton count={3} />
		</div>
	</PersonalInformationCard>
);

export const ProfileErrorCard = ({ onRetry }: { onRetry: () => void }) => {
	const { t } = useTranslation(['account', 'common']);

	return (
		<PersonalInformationCard>
			<ErrorStateSurface
				icon={IconAlertCircle}
				title={t('failed-to-load-profile')}
				description={t('failed-to-load-profile-description')}
				testId="tenant-account-profile-error"
				actions={
					<Button variant="default" type="button" onClick={onRetry}>
						{t('common:retry')}
					</Button>
				}
			/>
		</PersonalInformationCard>
	);
};

export const ProfileIdentityCard = ({
	profile,
	avatarSeed,
	serverError,
	methods,
	onSubmit,
	isSubmittingForm,
}: {
	profile: TenantAccountProfile | null;
	avatarSeed: string;
	serverError: string;
	methods: UseFormReturn<AccountProfileValues>;
	onSubmit: (event?: BaseSyntheticEvent) => Promise<void>;
	isSubmittingForm: boolean;
}) => {
	const { t } = useTranslation(['account', 'common']);

	return (
		<PersonalInformationCard>
			<div className="mb-5 flex items-center gap-4">
				<PersonAvatar
					name={avatarSeed}
					avatarUrl={profile?.avatarUrl}
					size="lg"
				/>
				<div className="min-w-0">
					<p className="truncate text-sm font-medium text-foreground">
						{profile?.displayName ?? t('common:un-named')}
					</p>
					<p className="truncate text-xs text-muted-foreground">
						{profile?.email}
					</p>
				</div>
			</div>

			{serverError ? (
				<p
					role="alert"
					className="mb-4 rounded-[var(--publy-radius-input)] bg-destructive/10 px-3 py-2 text-sm text-destructive"
				>
					{serverError}
				</p>
			) : null}

			<Form methods={methods} onSubmit={onSubmit}>
				<div className="grid gap-4 md:grid-cols-2">
					<Field.Text
						name="firstName"
						label={t('common:first-name')}
						placeholder={t('common:first-name')}
						isDisabled={isSubmittingForm}
					/>
					<Field.Text
						name="lastName"
						label={t('common:last-name')}
						placeholder={t('common:last-name')}
						isDisabled={isSubmittingForm}
					/>
					<Field.Email
						name="email"
						label={t('common:email-address')}
						isDisabled
					/>
					<Field.Text
						name="avatarUrl"
						label={t('common:avatar-url')}
						placeholder="https://example.com/avatar.png"
						isDisabled={isSubmittingForm}
					/>
				</div>

				<div className="flex items-center gap-3 pt-2">
					<Button
						type="submit"
						variant="default"
						disabled={isSubmittingForm}
						loading={isSubmittingForm}
					>
						{t('save-changes')}
					</Button>
				</div>
			</Form>
		</PersonalInformationCard>
	);
};

export const ProfilePreferencesCard = ({
	localeLabel,
}: {
	localeLabel: string | undefined;
}) => {
	const { t } = useTranslation(['account', 'common']);

	return (
		<Card>
			<CardHeader>
				<CardTitle>{t('preferences')}</CardTitle>
				<ReadOnlyBadge />
			</CardHeader>
			<CardContent className="space-y-1">
				<ReadOnlyFieldRow
					label={t('common:language')}
					description={t('language-description')}
				>
					<ReadOnlyValue>{localeLabel}</ReadOnlyValue>
				</ReadOnlyFieldRow>
				<ReadOnlyFieldRow
					label={t('timezone')}
					description={t('timezone-description')}
				>
					<ReadOnlyValue />
				</ReadOnlyFieldRow>
			</CardContent>
		</Card>
	);
};
