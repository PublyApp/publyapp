import { IconCheck, IconMinus } from '@tabler/icons-react';
import { type ComponentProps, createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '~/lib/utils';

/**
 * Compound permission matrix shared by the staff role screens and the tenant
 * Roles page (composition pattern: the caller assembles the parts). Every part
 * merges its `className` with its own look (`cn`), so a caller adds placement
 * and never has to copy defaults.
 *
 * The look is one explicit choice made once, on the Root: `density="card"`
 * (default, the tenant and staff-tenant matrices) or `density="compact"` (the
 * dense staff role detail). Parts read it from context, so no part takes a
 * per-part variant or flag.
 *
 *   <PermissionMatrix.Root density="compact">
 *     <PermissionMatrix.Column>
 *       <PermissionMatrix.Group>
 *         <PermissionMatrix.GroupHeader>
 *           <PermissionMatrix.GroupTitle>Posts</PermissionMatrix.GroupTitle>
 *           <PermissionMatrix.GroupCount>1 / 3</PermissionMatrix.GroupCount>
 *         </PermissionMatrix.GroupHeader>
 *         <PermissionMatrix.List>
 *           <PermissionMatrix.Row>…</PermissionMatrix.Row>
 */
type Density = 'card' | 'compact';

const LOOKS = {
	root: {
		card: 'grid gap-4 lg:grid-cols-2',
		compact: 'publy-perm-matrix',
	},
	column: {
		card: 'flex flex-col gap-4',
		compact: 'publy-perm-matrix-col',
	},
	group: { card: 'flex flex-col gap-0.5', compact: '' },
	groupHeader: {
		card: 'flex items-center justify-between gap-3 rounded-[var(--publy-radius-sm)] bg-muted px-3 py-2',
		compact: 'publy-perm-group-header',
	},
	groupTitle: {
		card: 'publy-type-section-title truncate',
		compact: 'text-[13px] font-semibold',
	},
	groupCount: {
		card: 'shrink-0 text-xs tabular-nums text-muted-foreground',
		compact: 'text-[11px] text-[var(--publy-foreground-subtle)]',
	},
	list: { card: 'flex flex-col', compact: '' },
	row: {
		card: 'rounded-[var(--publy-radius-sm)] px-3 py-1.5',
		compact: 'publy-perm-row',
	},
	line: {
		card: 'flex items-center gap-2.5 text-sm',
		compact: 'flex min-w-0 flex-1 items-center gap-[11px] text-sm',
	},
	key: {
		card: 'ml-auto font-mono text-xs text-muted-foreground',
		compact: 'publy-perm-key',
	},
} as const satisfies Record<string, Record<Density, string>>;

const DensityContext = createContext<Density>('card');

const useLook = (part: keyof typeof LOOKS, className?: string): string =>
	cn(LOOKS[part][useContext(DensityContext)], className);

const Root = ({
	density = 'card',
	className,
	...props
}: ComponentProps<'div'> & { density?: Density }) => (
	<DensityContext.Provider value={density}>
		<div
			className={cn(LOOKS.root[density], className)}
			data-density={density}
			{...props}
		/>
	</DensityContext.Provider>
);

const Column = ({ className, ...props }: ComponentProps<'div'>) => (
	<div className={useLook('column', className)} {...props} />
);

const Group = ({ className, ...props }: ComponentProps<'section'>) => (
	<section className={useLook('group', className)} {...props} />
);

const GroupHeader = ({ className, ...props }: ComponentProps<'div'>) => (
	<div className={useLook('groupHeader', className)} {...props} />
);

const GroupTitle = ({ className, ...props }: ComponentProps<'h3'>) => (
	<h3 className={useLook('groupTitle', className)} {...props} />
);

const GroupCount = ({ className, ...props }: ComponentProps<'span'>) => (
	<span className={useLook('groupCount', className)} {...props} />
);

const List = ({ className, ...props }: ComponentProps<'ul'>) => (
	<ul className={useLook('list', className)} {...props} />
);

const Row = ({ className, ...props }: ComponentProps<'li'>) => (
	<li className={useLook('row', className)} {...props} />
);

/** The row's content line when the row is a form label (edit mode). */
const EditableLine = ({ className, ...props }: ComponentProps<'label'>) => (
	<label className={useLook('line', className)} {...props} />
);

/** The row's content line when the row only displays state (read-only). */
const ReadOnlyLine = ({ className, ...props }: ComponentProps<'div'>) => (
	<div className={useLook('line', className)} {...props} />
);

/** The permission key, right-aligned in its line. */
const Key = ({ className, ...props }: ComponentProps<'code'>) => (
	<code className={useLook('key', className)} {...props} />
);

/** Read-only state cell: a check or a dash, with a screen-reader label. */
const GrantedState = ({ granted }: { granted: boolean }) => {
	const { t } = useTranslation('common');
	const Icon = granted ? IconCheck : IconMinus;

	return (
		<>
			<Icon
				aria-hidden="true"
				className={cn(
					'size-3.5 shrink-0',
					granted ? 'text-primary' : 'text-muted-foreground',
				)}
				data-granted={granted ? 'true' : 'false'}
			/>
			<span className="sr-only">
				{granted ? t('permission-granted') : t('permission-not-granted')}
			</span>
		</>
	);
};

/** What a role with implicit full access shows instead of a matrix. The note
 * owns its text style; callers pass a `className` for placement only. */
const FullAccessNote = ({ className, ...props }: ComponentProps<'div'>) => {
	const { t } = useTranslation('common');

	return (
		<div className={cn('flex flex-col gap-1', className)} {...props}>
			<p className="text-sm font-medium text-foreground">{t('full-access')}</p>
			<p className="text-sm text-muted-foreground">
				{t('system-role-full-access-description')}
			</p>
		</div>
	);
};

export const PermissionMatrix = {
	Root,
	Column,
	Group,
	GroupHeader,
	GroupTitle,
	GroupCount,
	List,
	Row,
	EditableLine,
	ReadOnlyLine,
	Key,
	GrantedState,
	FullAccessNote,
};
