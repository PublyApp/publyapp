import type { ReactNode } from 'react';
import logoSvg from '~/assets/gray-ui/logo.svg';
import { ThemeToggle } from '~/components/app-shell/theme/theme-toggle';
import { LanguageSwitchButton } from '~/components/i18n/language-switch';

type SimpleLayoutProps = {
	children: ReactNode;
};

/**
 * Deliberately NOT `.app-shell-topbar-action-btn` — that class is hidden by
 * the workspace topbar's `<640px` mobile rule (app.css), which this
 * standalone header must never be subject to (r3-shell-F1): it is the only
 * surface where a signed-in tenant user can switch locale before entering an
 * org, so hiding it on a phone leaves no locale control anywhere.
 */
const STANDALONE_TOPBAR_ACTION_BTN_CLASS =
	'h-9 w-9 rounded-full border-(--publy-border) text-(--publy-foreground-muted)';

/**
 * Slim standalone header (logo left; color-scheme + language icon buttons
 * right) with a centered content column — the post-login bridge surface
 * (P1 tenant picker), distinct from both the split-brand auth surface and
 * the full authed workspace shell.
 */
export const SimpleLayout = ({ children }: SimpleLayoutProps) => {
	return (
		<div
			className="flex min-h-svh flex-col bg-background"
			data-testid="simple-layout"
		>
			<header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4 sm:h-[60px] sm:px-6">
				<img src={logoSvg} alt="PublyApp" className="size-7" />
				<div className="flex items-center gap-2">
					<ThemeToggle className={STANDALONE_TOPBAR_ACTION_BTN_CLASS} />
					<LanguageSwitchButton
						className={STANDALONE_TOPBAR_ACTION_BTN_CLASS}
						testIdPrefix="tenant-portal-language"
					/>
				</div>
			</header>
			<main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
				<div className="w-full max-w-[460px]">{children}</div>
			</main>
		</div>
	);
};
