import { IconSearch } from '@tabler/icons-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerForm,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { Input } from '~/components/ui/input';
import { toggleInSet } from '~/lib/forms/toggle-in-set';
import { SEARCH_MAX_LENGTH } from '~/lib/url-state/table-search-params';

import { LinkCompaniesPicker } from './_link-companies-picker';
import { useLinkCompaniesSubmit } from './_use-link-companies-submit';

/** Test seam + drawer-registry surface: rendered directly by drawer-form guards. */
export const LinkCompaniesDrawerHost = ({
	userId,
	isOpen,
	onOpenChange,
}: {
	userId: string;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const { t } = useTranslation('common');
	const [search, setSearch] = useState('');
	const [selectedTenantIds, setSelectedTenantIds] = useState<Set<string>>(
		new Set(),
	);

	const close = () => {
		onOpenChange(false);
		setSearch('');
		setSelectedTenantIds(new Set());
	};
	const { submit, isPending, shouldLogout } = useLinkCompaniesSubmit({
		userId,
		selectedTenantIds,
		close,
	});

	// ponytail: the drawer has no editable field left — RHF only backs the
	// shared `DrawerForm` submit wrapper, so an empty field map is enough.
	const methods = useForm<Record<string, never>>();

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<Drawer
			open={isOpen}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) {
					close();
					return;
				}
				onOpenChange(nextOpen);
			}}
		>
			<DrawerContent data-testid="link-companies-drawer">
				<DrawerHeader>
					<DrawerTitle>{t('link-companies')}</DrawerTitle>
					<DrawerDescription>
						{t('link-tenant-user-companies-description')}
					</DrawerDescription>
				</DrawerHeader>
				<DrawerForm
					methods={methods}
					onSubmit={(event) => {
						event.preventDefault();
						void submit();
					}}
				>
					<DrawerBody className="space-y-4">
						<div className="relative">
							<IconSearch
								aria-hidden="true"
								className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
							/>
							<Input
								value={search}
								maxLength={SEARCH_MAX_LENGTH}
								onChange={(event) => setSearch(event.target.value)}
								placeholder={t('search-tenants')}
								aria-label={t('search-tenants')}
								className="pl-9"
								data-testid="link-companies-search"
							/>
						</div>

						<LinkCompaniesPicker
							userId={userId}
							isOpen={isOpen}
							search={search}
							selectedIds={selectedTenantIds}
							onToggle={(id, checked) =>
								setSelectedTenantIds((previous) =>
									toggleInSet(previous, id, checked),
								)
							}
						/>
					</DrawerBody>
					<DrawerFooter>
						<Button
							type="submit"
							disabled={isPending || selectedTenantIds.size === 0}
							loading={isPending}
						>
							{t('link-companies-confirm')}
						</Button>
						<DrawerClose
							render={
								<Button type="button" variant="ghost">
									{t('cancel')}
								</Button>
							}
						/>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
		</Drawer>
	);
};
