import { IconWorld } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { buttonVariants } from '~/components/ui/button.variants';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { useSwitchLocale } from '~/lib/hooks/use-switch-locale';
import { cn } from '~/lib/utils';

import {
	isSupportedLanguage,
	LOCALE_LABELS,
	SUPPORTED_LANGUAGES,
	type SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

/**
 * The one place that turns the active i18n language into switcher state:
 * current value, the selectable options and a guarded `select` (no-op while a
 * switch is in flight or when the language is already active). Every
 * presenter (button, user-menu sub-menu) renders from this.
 */
export const useLanguageOptions = () => {
	const { i18n } = useTranslation('common');
	const { switchLocale, isSwitching } = useSwitchLocale();
	const current: SupportedLanguage = isSupportedLanguage(i18n.resolvedLanguage)
		? i18n.resolvedLanguage
		: SUPPORTED_LANGUAGES[0];

	const select = (value: string) => {
		if (isSwitching || value === current || !isSupportedLanguage(value)) {
			return;
		}
		switchLocale(value);
	};

	return {
		current,
		isSwitching,
		select,
		options: SUPPORTED_LANGUAGES.map((locale) => ({
			locale,
			label: LOCALE_LABELS[locale],
		})),
	};
};

type LanguageSwitchButtonProps = {
	className?: string;
	testIdPrefix?: string;
};

/** Icon button + radio menu; the shared language control of public surfaces. */
export const LanguageSwitchButton = ({
	className,
	testIdPrefix = 'language-switch',
}: LanguageSwitchButtonProps) => {
	const { t } = useTranslation('common');
	const { current, isSwitching, select, options } = useLanguageOptions();

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				className={cn(
					buttonVariants({ variant: 'outline', size: 'icon' }),
					className,
				)}
				aria-label={t('language')}
				data-testid={`${testIdPrefix}-button`}
			>
				<IconWorld aria-hidden="true" className="size-4" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" sideOffset={8}>
				<DropdownMenuRadioGroup value={current} onValueChange={select}>
					{options.map(({ locale, label }) => (
						<DropdownMenuRadioItem
							key={locale}
							value={locale}
							disabled={isSwitching}
							data-testid={`${testIdPrefix}-${locale}`}
						>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
};
