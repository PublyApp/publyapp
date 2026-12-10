import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { BrandTile } from '~/components/ui/initials-avatar';
import type { toTenantPickerOptions } from '~/lib/query/staff-global-tenant-users';
import { cn } from '~/lib/utils';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';

import { formatTenantStatusLabel } from '../tenants/$tenantId/_tenant-details-shell';

export type CompanyOptions = ReturnType<typeof toTenantPickerOptions>;

export const CompanyOptionsList = ({
	options,
	selectedIds,
	onToggle,
}: {
	options: CompanyOptions;
	selectedIds: ReadonlySet<string>;
	onToggle: (id: string, checked: boolean) => void;
}) => {
	const { t } = useTranslation('common');

	return (
		<ul className="space-y-2" data-testid="link-companies-options">
			{options.map((option) => {
				const isLinked = option.isLinked;
				const reasonId = `link-companies-reason-${option.id}`;

				return (
					<li key={option.id}>
						<label
							className={cn(
								'flex items-center gap-3 rounded-[var(--publy-radius-sm)] border border-[var(--publy-row-border)] bg-[var(--publy-surface-raised)] p-3',
								isLinked
									? 'cursor-not-allowed opacity-70'
									: 'cursor-pointer hover:bg-[var(--publy-surface-hover)]',
							)}
						>
							<Checkbox
								checked={selectedIds.has(option.id)}
								disabled={isLinked}
								onCheckedChange={(checked) =>
									onToggle(option.id, Boolean(checked))
								}
								aria-label={option.name}
								aria-describedby={isLinked ? reasonId : undefined}
							/>
							<BrandTile name={option.name} logoUrl={option.logoUrl} />
							<span className="min-w-0 flex-1 truncate text-sm font-medium">
								{option.name}
							</span>
							{isLinked ? (
								<span id={reasonId} className="text-xs text-muted-foreground">
									{t('already-linked')}
								</span>
							) : null}
							{!isLinked && option.status ? (
								<span className="text-xs text-muted-foreground">
									{formatTenantStatusLabel(option.status, t)}
								</span>
							) : null}
						</label>
					</li>
				);
			})}
		</ul>
	);
};

export const EmptyCompanies = ({ hasSearch }: { hasSearch: boolean }) => {
	const { t } = useTranslation('common');

	return (
		<p
			className="py-6 text-center text-sm text-muted-foreground"
			data-testid="link-companies-empty"
		>
			{hasSearch ? t('no-matching-organizations') : t('no-items-found')}
		</p>
	);
};

export const CompaniesPickerError = ({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) => {
	const { t } = useTranslation('common');

	return (
		<p
			className="py-6 text-center text-sm text-destructive"
			role="alert"
			data-testid="link-companies-error"
		>
			{getFailureMessage(toApiFailure(error), {
				fallback: t('an-error-occurred'),
			})}
			<Button
				variant="outline"
				size="sm"
				type="button"
				className="ml-2"
				onClick={onRetry}
			>
				{t('try-again')}
			</Button>
		</p>
	);
};
