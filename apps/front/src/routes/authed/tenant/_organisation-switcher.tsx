import { ResponsiveMenu } from '@radandevist/radan-ui/responsive-menu';
import { IconBuilding, IconChevronDown } from '@tabler/icons-react';
import { useNavigate } from '@tanstack/react-router';
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type FocusEvent,
	type KeyboardEvent,
	type SyntheticEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { SearchInput } from '~/components/ui/search-input';
import {
	isActiveTenantForPicker,
	useTenantsForPickerQuery,
	type TenantForPickerRow,
} from '~/lib/query/tenants-for-picker';
import { goToOrganisation } from '~/lib/session/organisation-switch';
import { formatTenantStatusLabel } from '~/lib/tenant-status';

/** Above this many organisations the list gets a search field. */
const SEARCH_THRESHOLD = 7;

/** Keys the menu would take for its own typeahead or movement while someone types. */
const MENU_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Escape', 'Tab', 'Enter']);

/** An Enter this soon after a composition ended is the one that ended it. */
const COMPOSITION_END_GRACE_MS = 100;

const FIRST_CHOOSABLE =
	'[data-slot="responsive-menu-option"]:not(:disabled):not([aria-disabled="true"])';

const keepTypingInField = (event: KeyboardEvent) => {
	if (!MENU_KEYS.has(event.key)) {
		event.stopPropagation();
	}
};

/** Lower case, accents removed: « elephant » finds « Éléphant ». */
const fold = (text: string): string =>
	text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();

const matches = (tenant: TenantForPickerRow, search: string): boolean => {
	const needle = fold(search.trim());
	return (
		needle === '' ||
		fold(`${tenant.name ?? ''} ${tenant.code ?? ''}`).includes(needle)
	);
};

/** What last moved in the list: the menu moves the focus to the row under a
 * sliding pointer, which must not take it from the field. */
type Input = 'key' | 'pointer' | 'press';

const SEARCH = '[data-testid="organisation-switcher-search"]';

const keepFieldFocus = (event: SyntheticEvent) => {
	if (document.activeElement?.closest(SEARCH)) {
		event.stopPropagation();
	}
};

/** The focus left the search field only because the pointer passed a row, or
 * because the menu handed it to itself (not to a row) when the pointer left
 * one: it goes back to the field. */
const giveBackToField = (event: FocusEvent, input: Input) => {
	const field = event.target;
	const toMenu =
		event.relatedTarget instanceof HTMLElement &&
		event.relatedTarget.matches('[role="menu"]');
	if (
		(input === 'pointer' || toMenu) &&
		field instanceof HTMLInputElement &&
		field.closest(SEARCH)
	) {
		queueMicrotask(() => field.focus());
	}
};

/** Enter in the field opens the first row that can be chosen, as it shows after
 * the filter. Not on the clear button, not on a repeat, not while the field is
 * empty (the person did not search), not at the end of an IME composition
 * (Safari sends that last Enter after `compositionend`, with `isComposing`
 * already false). */
const keyInSearch = (
	event: KeyboardEvent<HTMLElement>,
	list: HTMLElement | null,
	search: string,
	justComposed: boolean,
) => {
	if (event.key !== 'Enter') {
		keepTypingInField(event);
		return;
	}
	if (
		event.target instanceof HTMLInputElement &&
		search !== '' &&
		!event.repeat &&
		!event.nativeEvent.isComposing &&
		!justComposed
	) {
		list?.querySelector<HTMLElement>(FIRST_CHOOSABLE)?.click();
	}
};

const OrganisationOptions = ({
	tenants,
	refresh,
}: {
	tenants: TenantForPickerRow[];
	refresh: () => void;
}) => {
	const { t } = useTranslation('common');
	const [search, setSearch] = useState('');
	const lastInput = useRef<Input>('key');
	const list = useRef<HTMLDivElement>(null);
	const composedAt = useRef(Number.NEGATIVE_INFINITY);
	// A membership may have changed since the list was read.
	useEffect(refresh, [refresh]);
	const shown = tenants.filter((tenant) => matches(tenant, search));

	return (
		<div
			ref={list}
			onPointerMoveCapture={(event) => {
				lastInput.current = lastInput.current === 'press' ? 'press' : 'pointer';
				keepFieldFocus(event);
			}}
			onMouseMoveCapture={keepFieldFocus}
			onPointerDownCapture={() => (lastInput.current = 'press')}
			onPointerUpCapture={() => (lastInput.current = 'pointer')}
			onKeyDownCapture={() => (lastInput.current = 'key')}
			onBlurCapture={(event) => giveBackToField(event, lastInput.current)}
		>
			{tenants.length > SEARCH_THRESHOLD ? (
				<div
					className="px-3 pb-2 md:px-1"
					onCompositionEnd={(event) => (composedAt.current = event.timeStamp)}
					onKeyDown={(event) =>
						keyInSearch(
							event,
							list.current,
							search,
							event.timeStamp - composedAt.current < COMPOSITION_END_GRACE_MS,
						)
					}
				>
					<SearchInput
						value={search}
						onValueChange={setSearch}
						clearLabel={t('clear-search')}
						aria-label={t('search-organizations')}
						placeholder={t('search-organizations')}
						size="compact"
						data-testid="organisation-switcher-search"
					/>
				</div>
			) : null}
			{shown.length === 0 ? (
				<p
					role="status"
					className="px-4 py-3 text-sm text-muted-foreground"
					data-testid="organisation-switcher-empty"
				>
					{t('no-organization-matches')}
				</p>
			) : null}
			{shown.map((tenant) => (
				<ResponsiveMenu.Option
					key={tenant.id}
					value={tenant.id}
					disabled={!isActiveTenantForPicker(tenant)}
				>
					<ResponsiveMenu.Option.Icon>
						<IconBuilding />
					</ResponsiveMenu.Option.Icon>
					<ResponsiveMenu.Option.Label>
						{tenant.name ?? t('unnamed-tenant')}
					</ResponsiveMenu.Option.Label>
					<ResponsiveMenu.Option.Meta
						className={
							isActiveTenantForPicker(tenant) ? 'max-md:hidden' : undefined
						}
					>
						{isActiveTenantForPicker(tenant)
							? tenant.code
							: formatTenantStatusLabel(tenant.status, t)}
					</ResponsiveMenu.Option.Meta>
				</ResponsiveMenu.Option>
			))}
		</div>
	);
};

const Identity = ({ tenant }: { tenant: TenantForPickerRow }) => {
	const { t } = useTranslation('common');

	return (
		<>
			<div
				className="flex size-10 shrink-0 items-center justify-center rounded-[var(--publy-radius-input)] bg-muted"
				aria-hidden="true"
				data-testid="tenant-workspace-identity-icon"
			>
				<IconBuilding className="size-5 text-muted-foreground" />
			</div>
			<div className="min-w-0 text-left">
				<p
					className="truncate text-sm font-medium text-foreground"
					data-testid="tenant-workspace-tenant-name"
				>
					{tenant.name ?? t('unnamed-tenant')}
				</p>
				{tenant.code ? (
					<p
						className="truncate font-mono text-xs text-muted-foreground"
						data-testid="tenant-workspace-tenant-code"
					>
						{tenant.code}
					</p>
				) : null}
			</div>
		</>
	);
};

/**
 * The current organisation at the top of the workspace. With several
 * organisations its name opens the list (a dropdown, a bottom sheet on a
 * phone); with one it is only the name.
 */
export const OrganisationSwitcher = ({
	tenant,
}: {
	tenant: TenantForPickerRow;
}) => {
	const { t } = useTranslation('common');
	const navigate = useNavigate();
	const query = useTenantsForPickerQuery();

	const { refetch } = query;
	const refresh = useCallback(() => void refetch(), [refetch]);

	if ((query.data?.tenants.length ?? 1) < 2) {
		return (
			<div className="flex min-w-0 items-center gap-3">
				<Identity tenant={tenant} />
			</div>
		);
	}

	return (
		<ResponsiveMenu
			value={tenant.id}
			onChange={(tenantId) => void goToOrganisation(navigate, tenantId)}
		>
			<ResponsiveMenu.Trigger
				className="flex max-w-full min-w-0 items-center gap-3 rounded-[var(--publy-radius-input)] py-1 pr-2 pl-1 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
				data-testid="organisation-switcher-trigger"
				aria-label={`${t('switch-organization')}: ${tenant.name ?? t('unnamed-tenant')}`}
			>
				<Identity tenant={tenant} />
				<IconChevronDown
					aria-hidden="true"
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</ResponsiveMenu.Trigger>
			<ResponsiveMenu.Content
				title={t('switch-organization')}
				closeLabel={t('close')}
				className="max-w-(--available-width) min-w-[max(260px,var(--anchor-width))]"
			>
				<ResponsiveMenu.Title />
				<ResponsiveMenu.Heading>
					{t('switch-organization')}
				</ResponsiveMenu.Heading>
				<QueryDisplay query={query} variant="inline">
					{({ data }) => (
						<OrganisationOptions tenants={data.tenants} refresh={refresh} />
					)}
				</QueryDisplay>
			</ResponsiveMenu.Content>
		</ResponsiveMenu>
	);
};
