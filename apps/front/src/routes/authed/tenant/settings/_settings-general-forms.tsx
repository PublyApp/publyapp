import type { SubmitEventHandler } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { FieldSelectOption } from '~/components/field';
import { FieldRowsSkeleton } from '~/components/ui/detail-skeleton';

import { SettingsGeneralDangerCard } from './_settings-general-danger-card';
import { SettingsGeneralIdentityCard } from './_settings-general-identity-card';
import { SettingsGeneralRegionalCard } from './_settings-general-regional-card';
import { useSettingsGeneralRights } from './_settings-general-rights';
import type { SettingsGeneralValues } from './_settings-general-schema';

// Static skeletons — module-level so they are built once, not per render
// (react-doctor/rendering-hoist-jsx).
const IDENTITY_LOADING_SLOT = (
	<div data-testid="tenant-settings-general-skeleton">
		<FieldRowsSkeleton count={5} />
	</div>
);

const REGIONAL_LOADING_SLOT = <FieldRowsSkeleton count={4} />;

/** The form's skeleton, also shown while the viewer's rights load. */
export const SettingsGeneralLoading = () => (
	<>
		{IDENTITY_LOADING_SLOT}
		{REGIONAL_LOADING_SLOT}
	</>
);

type Translate = (key: string) => string;

/** The settings cards: read only, without a save button, for a viewer who may not edit them. */
export const SettingsGeneralForms = ({
	t,
	serverError,
	methods,
	onSubmit,
	isSubmittingForm,
	localeOptions,
	timezoneOptions,
}: {
	t: Translate;
	serverError: string;
	methods: UseFormReturn<SettingsGeneralValues>;
	onSubmit: SubmitEventHandler<HTMLFormElement>;
	isSubmittingForm: boolean;
	localeOptions: FieldSelectOption[];
	timezoneOptions: FieldSelectOption[];
}) => {
	const { isLoading, isLocked } = useSettingsGeneralRights();
	if (isLoading) {
		return <SettingsGeneralLoading />;
	}

	return (
		<>
			{isLocked ? (
				<p className="text-sm text-muted-foreground">
					{t('common:role-unavailable-for-you')}
				</p>
			) : null}
			<SettingsGeneralIdentityCard
				t={t}
				serverError={serverError}
				methods={methods}
				onSubmit={onSubmit}
				isSubmittingForm={isSubmittingForm}
				isLocked={isLocked}
			/>
			<SettingsGeneralRegionalCard
				t={t}
				methods={methods}
				onSubmit={onSubmit}
				isSubmittingForm={isSubmittingForm}
				isLocked={isLocked}
				localeOptions={localeOptions}
				timezoneOptions={timezoneOptions}
			/>
			<SettingsGeneralDangerCard t={t} />
		</>
	);
};
