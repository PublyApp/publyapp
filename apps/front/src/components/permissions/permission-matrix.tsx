import { IconCheck, IconMinus } from '@tabler/icons-react';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '~/lib/utils';

/**
 * Compound permission matrix shared by the staff role screens and the tenant
 * Roles page (composition pattern: the caller assembles the parts, no boolean
 * option list). The parts own the semantics (section, h3 title, ul/li rows,
 * test ids) and the default « card » look; a `className` replaces a part's
 * default look entirely, which is how the dense staff role detail keeps its
 * own skin without a variant flag.
 *
 *   <PermissionMatrix.Root>
 *     <PermissionMatrix.Column>
 *       <PermissionMatrix.Group>
 *         <PermissionMatrix.GroupHeader>
 *           <PermissionMatrix.GroupTitle>Posts</PermissionMatrix.GroupTitle>
 *           <PermissionMatrix.GroupCount>1 / 3</PermissionMatrix.GroupCount>
 *         </PermissionMatrix.GroupHeader>
 *         <PermissionMatrix.List>
 *           <PermissionMatrix.Row>…</PermissionMatrix.Row>
 */
const withDefault = (className: string | undefined, fallback: string) =>
	className ?? fallback;

const Root = ({ className, ...props }: ComponentProps<'div'>) => (
	<div
		className={withDefault(className, 'grid gap-4 lg:grid-cols-2')}
		{...props}
	/>
);

const Column = ({ className, ...props }: ComponentProps<'div'>) => (
	<div className={withDefault(className, 'flex flex-col gap-4')} {...props} />
);

const Group = ({ className, ...props }: ComponentProps<'section'>) => (
	<section
		className={withDefault(className, 'flex flex-col gap-0.5')}
		{...props}
	/>
);

const GroupHeader = ({ className, ...props }: ComponentProps<'div'>) => (
	<div
		className={withDefault(
			className,
			'flex items-center justify-between gap-3 rounded-[var(--publy-radius-sm)] bg-muted px-3 py-2',
		)}
		{...props}
	/>
);

const GroupTitle = ({ className, ...props }: ComponentProps<'h3'>) => (
	<h3
		className={withDefault(className, 'publy-type-section-title truncate')}
		{...props}
	/>
);

const GroupCount = ({ className, ...props }: ComponentProps<'span'>) => (
	<span
		className={withDefault(
			className,
			'shrink-0 text-xs tabular-nums text-muted-foreground',
		)}
		{...props}
	/>
);

const List = ({ className, ...props }: ComponentProps<'ul'>) => (
	<ul className={withDefault(className, 'flex flex-col')} {...props} />
);

const Row = ({ className, ...props }: ComponentProps<'li'>) => (
	<li
		className={withDefault(
			className,
			'rounded-[var(--publy-radius-sm)] px-3 py-1.5',
		)}
		{...props}
	/>
);

/** The row's content line when the row is a form label (edit mode). */
const EditableLine = ({ className, ...props }: ComponentProps<'label'>) => (
	<label
		className={cn('flex items-center gap-2.5 text-sm', className)}
		{...props}
	/>
);

/** The row's content line when the row only displays state (read-only). */
const ReadOnlyLine = ({ className, ...props }: ComponentProps<'div'>) => (
	<div
		className={cn('flex items-center gap-2.5 text-sm', className)}
		{...props}
	/>
);

/** The permission key, right-aligned in its line. */
const Key = ({ className, ...props }: ComponentProps<'code'>) => (
	<code
		className={withDefault(
			className,
			'ml-auto font-mono text-xs text-muted-foreground',
		)}
		{...props}
	/>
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

type FullAccessNoteProps = ComponentProps<'div'> & {
	titleClassName?: string;
	descriptionClassName?: string;
};

/** What a role with implicit full access shows instead of a matrix. */
const FullAccessNote = ({
	className,
	titleClassName,
	descriptionClassName,
	...props
}: FullAccessNoteProps) => {
	const { t } = useTranslation('common');

	return (
		<div className={className} {...props}>
			<p className={titleClassName}>{t('full-access')}</p>
			<p className={descriptionClassName}>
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
