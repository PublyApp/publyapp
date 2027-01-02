import { ResponsiveMenu } from '@radandevist/radan-ui/responsive-menu';
import { IconWorld } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { buttonVariants } from '~/components/ui/button.variants';
import { useLanguageOptions } from '~/lib/hooks/use-language-options';
import { cn } from '~/lib/utils';

type LanguageSwitchButtonProps = {
	className?: string;
	testIdPrefix?: string;
};

/** Icon button + one-choice menu (a sheet on a phone); the shared language control of public surfaces. */
export const LanguageSwitchButton = ({
	className,
	testIdPrefix = 'language-switch',
}: LanguageSwitchButtonProps) => {
	const { t } = useTranslation('common');
	const { current, isSwitching, select, options } = useLanguageOptions();

	return (
		<ResponsiveMenu value={current} onChange={select} align="end">
			<ResponsiveMenu.Trigger
				render={
					<button
						type="button"
						className={cn(
							buttonVariants({ variant: 'outline', size: 'icon' }),
							className,
						)}
						aria-label={t('language')}
						data-testid={`${testIdPrefix}-button`}
					/>
				}
			>
				<IconWorld aria-hidden="true" className="size-4" />
			</ResponsiveMenu.Trigger>
			<ResponsiveMenu.Content title={t('language')} closeLabel={t('close')}>
				<ResponsiveMenu.Title />
				{options.map(({ locale, label }) => (
					<ResponsiveMenu.Option
						key={locale}
						value={locale}
						disabled={isSwitching}
						data-testid={`${testIdPrefix}-${locale}`}
					>
						<ResponsiveMenu.Option.Label>{label}</ResponsiveMenu.Option.Label>
					</ResponsiveMenu.Option>
				))}
			</ResponsiveMenu.Content>
		</ResponsiveMenu>
	);
};
