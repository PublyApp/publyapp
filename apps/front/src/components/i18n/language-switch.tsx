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
import { useLanguageOptions } from '~/lib/hooks/use-language-options';
import { cn } from '~/lib/utils';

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
							closeOnClick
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
