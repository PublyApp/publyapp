import { IconCheck, IconMinus } from '@tabler/icons-react';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { translatePermissionModuleLabel } from '~/lib/permissions/permission-module-label';
import { cn } from '~/lib/utils';

import {
	DensityContext,
	LOOKS,
	useLook,
	type Density,
} from './permission-matrix-context';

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
export const Root = ({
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

export const Column = ({ className, ...props }: ComponentProps<'div'>) => (
	<div className={useLook('column', className)} {...props} />
);

export const Group = ({ className, ...props }: ComponentProps<'section'>) => (
	<section className={useLook('group', className)} {...props} />
);

export const GroupHeader = ({ className, ...props }: ComponentProps<'div'>) => (
	<div className={useLook('groupHeader', className)} {...props} />
);

export const GroupTitle = ({ className, ...props }: ComponentProps<'h3'>) => (
	<h3 className={useLook('groupTitle', className)} {...props} />
);

/** A matrix group title translated from its module key; an unknown module
 * keeps the key's readable form. */
export const ModuleTitle = ({
	moduleKey,
	className,
	...props
}: ComponentProps<'h3'> & { moduleKey: string }) => {
	const { t } = useTranslation('common');

	return (
		<GroupTitle className={className} {...props}>
			{translatePermissionModuleLabel(moduleKey, t)}
		</GroupTitle>
	);
};

export const GroupCount = ({ className, ...props }: ComponentProps<'span'>) => (
	<span className={useLook('groupCount', className)} {...props} />
);

export const List = ({ className, ...props }: ComponentProps<'ul'>) => (
	<ul className={useLook('list', className)} {...props} />
);

export const Row = ({ className, ...props }: ComponentProps<'li'>) => (
	<li className={useLook('row', className)} {...props} />
);

/** The row's content line when the row is a form label (edit mode). */
export const EditableLine = ({
	className,
	...props
}: ComponentProps<'label'>) => (
	<label className={useLook('line', className)} {...props} />
);

/** The row's content line when the row only displays state (read-only). */
export const ReadOnlyLine = ({
	className,
	...props
}: ComponentProps<'div'>) => (
	<div className={useLook('line', className)} {...props} />
);

/** The permission key, right-aligned in its line. */
export const Key = ({ className, ...props }: ComponentProps<'code'>) => (
	<code className={useLook('key', className)} {...props} />
);

/** Read-only state cell: a check or a dash, with a screen-reader label. */
export const GrantedState = ({ granted }: { granted: boolean }) => {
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
export const FullAccessNote = ({
	className,
	...props
}: ComponentProps<'div'>) => {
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
