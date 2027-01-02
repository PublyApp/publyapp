import { ResponsiveMenu } from '@radandevist/radan-ui/responsive-menu';
import {
	IconChevronDown,
	IconLogout,
	IconMoon,
	IconSun,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { useLanguageOptions } from '~/lib/hooks/use-language-options';
import { useLogout } from '~/lib/hooks/use-logout';
import { toCurrentUser, useCurrentUserQuery } from '~/lib/query/auth';
import type { CurrentUser } from '~/lib/query/auth';
import {
	useUiStore,
	withThemeTransitionSuppressed,
	type ColorScheme,
} from '~/lib/store/ui-store';

import { UserChipBones } from './_nav-bones';

export const AppShellUserMenu = () => {
	const { t } = useTranslation('common');
	// preload-exempt: session-stable current user (staleTime Infinity), fetched once when the shell mounts
	const userQuery = useCurrentUserQuery();
	const currentUser = toCurrentUser(userQuery.data);
	const { logout, isLoggingOut } = useLogout();
	const language = useLanguageOptions();
	const colorScheme = useUiStore((state) => state.colorScheme);
	const setColorScheme = useUiStore((state) => state.setColorScheme);

	const displayName = currentUser?.displayName || t('un-named');
	// WCAG 2.5.3: the visible name must be part of the accessible name at
	// desktop. At <=639px the name is hidden, where the plain label is enough.
	const accountMenuLabel = currentUser?.displayName
		? t('account-menu-with-name', { name: displayName })
		: t('account-menu');

	const renderChip = (user: CurrentUser | null) => (
		<>
			<PersonAvatar
				name={user?.displayName || user?.email || '?'}
				avatarUrl={user?.avatarUrl}
				size="sm"
				className="size-7"
			/>
			<span className="app-shell-user-name">
				{user?.displayName || t('un-named')}
			</span>
		</>
	);

	return (
		<ResponsiveMenu align="end">
			<ResponsiveMenu.Trigger
				render={
					<button
						type="button"
						className="app-shell-user-chip rounded-[var(--publy-radius-control)]"
						aria-label={accountMenuLabel}
						data-testid="app-shell-user-menu-trigger"
					/>
				}
			>
				<QueryDisplay
					query={userQuery}
					variant="discreet"
					LoadingSlot={<UserChipBones />}
					ErrorSlot={renderChip(currentUser)}
					EmptySlot={renderChip(currentUser)}
				>
					{({ data }) => renderChip(toCurrentUser(data))}
				</QueryDisplay>
				<IconChevronDown aria-hidden="true" className="size-4" />
			</ResponsiveMenu.Trigger>
			<ResponsiveMenu.Content
				title={t('account-menu')}
				closeLabel={t('close')}
				className="md:w-64 md:max-w-[calc(100vw-2rem)]"
			>
				{/* Who is signed in: the name and email head the sheet; the dropdown shows them in its own head line. */}
				<ResponsiveMenu.Title>{displayName}</ResponsiveMenu.Title>
				{currentUser?.email ? (
					<ResponsiveMenu.Subtitle className="md:hidden">
						{currentUser.email}
					</ResponsiveMenu.Subtitle>
				) : null}
				<ResponsiveMenu.Heading>
					<span className="block truncate text-foreground">{displayName}</span>
					{currentUser?.email ? (
						<span className="block truncate">{currentUser.email}</span>
					) : null}
				</ResponsiveMenu.Heading>
				<ResponsiveMenu.Separator />
				<ResponsiveMenu.Group>
					<ResponsiveMenu.Heading>{t('language')}</ResponsiveMenu.Heading>
					<ResponsiveMenu.RadioGroup
						value={language.current}
						onValueChange={language.select}
					>
						{language.options.map(({ locale, label }) => (
							<ResponsiveMenu.Option
								key={locale}
								value={locale}
								disabled={language.isSwitching}
								data-testid={`app-shell-user-menu-language-${locale}`}
							>
								<ResponsiveMenu.Option.Label>
									{label}
								</ResponsiveMenu.Option.Label>
							</ResponsiveMenu.Option>
						))}
					</ResponsiveMenu.RadioGroup>
				</ResponsiveMenu.Group>
				<ResponsiveMenu.Separator />
				<ResponsiveMenu.Group>
					<ResponsiveMenu.Heading>{t('theme')}</ResponsiveMenu.Heading>
					<ResponsiveMenu.RadioGroup
						value={colorScheme}
						onValueChange={(next) =>
							withThemeTransitionSuppressed(() =>
								setColorScheme(next as ColorScheme),
							)
						}
					>
						<ResponsiveMenu.Option
							value="light"
							data-testid="app-shell-user-menu-theme-light"
						>
							<ResponsiveMenu.Option.Icon>
								<IconSun />
							</ResponsiveMenu.Option.Icon>
							<ResponsiveMenu.Option.Label>
								{t('light')}
							</ResponsiveMenu.Option.Label>
						</ResponsiveMenu.Option>
						<ResponsiveMenu.Option
							value="dark"
							data-testid="app-shell-user-menu-theme-dark"
						>
							<ResponsiveMenu.Option.Icon>
								<IconMoon />
							</ResponsiveMenu.Option.Icon>
							<ResponsiveMenu.Option.Label>
								{t('dark')}
							</ResponsiveMenu.Option.Label>
						</ResponsiveMenu.Option>
					</ResponsiveMenu.RadioGroup>
				</ResponsiveMenu.Group>
				<ResponsiveMenu.Separator />
				<ResponsiveMenu.Item
					tone="danger"
					disabled={isLoggingOut}
					onSelect={() => logout()}
					data-testid="app-shell-user-menu-logout"
				>
					<ResponsiveMenu.Item.Icon>
						<IconLogout />
					</ResponsiveMenu.Item.Icon>
					<ResponsiveMenu.Item.Label>{t('log-out')}</ResponsiveMenu.Item.Label>
					{isLoggingOut ? (
						<ResponsiveMenu.Item.Description>
							{t('log-out-in-progress')}
						</ResponsiveMenu.Item.Description>
					) : null}
				</ResponsiveMenu.Item>
			</ResponsiveMenu.Content>
		</ResponsiveMenu>
	);
};
