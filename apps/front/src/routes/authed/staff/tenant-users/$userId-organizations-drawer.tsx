import { IconSearch } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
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
import {
	toTenantPickerOptions,
	useGlobalTenantUsersPickerQuery,
} from '~/lib/query/staff-global-tenant-users';

import {
	CompaniesPickerError,
	CompanyOptionsList,
	EmptyCompanies,
} from './_link-companies-parts';
import { useLinkCompaniesSubmit } from './_use-link-companies-submit';

const PICKER_PAGE_SIZE = 20;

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

	// preload-exempt: search-as-you-type picker inside a click-opened drawer
	// The picker only fetches while open — an idle drawer never hits /staff/tenants.
	const pickerQuery = useGlobalTenantUsersPickerQuery(
		{ q: search || undefined, size: PICKER_PAGE_SIZE },
		{ enabled: isOpen },
	);
	// Rows already linked cannot be linked twice — hidden from the picker.
	const linkedIds = useMemo(() => new Set<string>(), []);

	// The parent's list markup and empty-success copy: the parent showed the
	// « no matching companies / no items found » paragraph AND the (empty)
	// list on a zero-row success. The list element is shared by the data and
	// error-held-data renders so the error branch never duplicates it.
	const renderOptions = (options: ReturnType<typeof toTenantPickerOptions>) => (
		<CompanyOptionsList
			options={options}
			selectedIds={selectedTenantIds}
			linkedIds={linkedIds}
			onToggle={(id, checked) =>
				setSelectedTenantIds((previous) => toggleInSet(previous, id, checked))
			}
		/>
	);
	const emptyCompanies = <EmptyCompanies hasSearch={Boolean(search)} />;

	// F-M1 (#2341): ErrorSlot must be an ELEMENT with a stable type, not an
	// inline arrow. QueryDisplay mounts a function slot as a component, so an
	// arrow is a new component type on every host render and would remount the
	// held-data list (dropping the focused row's checkbox) each time it is ticked.
	// Computing the element here keeps the subtree reconciling in place.
	const errorContent = (
		<CompaniesPickerError
			error={pickerQuery.error}
			onRetry={() => void pickerQuery.refetch()}
		/>
	);
	const heldOptions =
		pickerQuery.data === undefined
			? undefined
			: toTenantPickerOptions(pickerQuery.data);
	// The parent rendered the error paragraph AND kept deriving the list from
	// the query data, so a failed refetch (TanStack v5 flips `status: 'error'`
	// without clearing `data`) still shows the loaded rows. On a first-load
	// failure `data === undefined` -> the error paragraph alone, as before.
	const errorSlot =
		heldOptions === undefined ? (
			errorContent
		) : (
			<>
				{errorContent}
				{heldOptions.length === 0 ? emptyCompanies : null}
				{renderOptions(heldOptions)}
			</>
		);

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
								onChange={(event) => setSearch(event.target.value)}
								placeholder={t('search-companies')}
								aria-label={t('search-companies')}
								className="pl-9"
								data-testid="link-companies-search"
							/>
						</div>

						<QueryDisplay
							query={pickerQuery}
							LoadingSlot={
								<p
									className="py-6 text-center text-sm text-muted-foreground"
									data-testid="link-companies-loading"
								>
									{t('loading')}
								</p>
							}
							ErrorSlot={errorSlot}
							EmptySlot={emptyCompanies}
						>
							{({ data }) => {
								const options = toTenantPickerOptions(data);

								return (
									<>
										{
											null /* ponytail: errorContent slot placeholder — keeps <ul> at child index 2, aligned with the error branch so React reconciles it in place across data↔error flips */
										}
										{options.length === 0 ? emptyCompanies : null}
										{renderOptions(options)}
									</>
								);
							}}
						</QueryDisplay>
					</DrawerBody>
					<DrawerFooter>
						<Button
							type="submit"
							disabled={isPending || selectedTenantIds.size === 0}
							loading={isPending}
						>
							{t('link')}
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
