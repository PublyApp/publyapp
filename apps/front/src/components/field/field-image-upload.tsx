import { useId, useState } from 'react';
import {
	Controller,
	useFormContext,
	type ControllerRenderProps,
	type FieldValues,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
	FieldDropZone,
	type DropZoneFile,
} from '~/components/field/field-drop-zone';
import { renderFieldHelper } from '~/components/field/field-helper-text';
import { Button } from '~/components/ui/button';
import { BrandTile } from '~/components/ui/initials-avatar';
import { Label } from '~/components/ui/label';
import { resolveApiFileUrl } from '~/lib/api-client/resolve-api-file-url';
import { formatBytes } from '~/lib/format-bytes';
import { useImageUploadFailureMessage } from '~/lib/i18n/use-image-upload-failure-message';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	STAFF_UPLOAD_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { useUploadStaffImageMutation } from '~/lib/query/staff-uploads';

import { MAX_UPLOAD_BYTES } from '@org/shared-ts/lib/constants';

/** Mirrors the server's accepted image types (apps/api/Lib/AppEnvironment.cs)
 * as a client-side courtesy check — the server stays authoritative and
 * re-validates by magic-byte sniffing. */
const ACCEPTED_MIME_TYPES = [
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/gif',
];
const ACCEPT_ATTR = ACCEPTED_MIME_TYPES.join(',');

const fileNameOf = (url: string): string => {
	const last = url.split('?')[0]?.split('/').pop() ?? '';
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
};

export type FieldImageUploadProps = {
	name: string;
	label: string;
	previewName: string;
	helperText?: string;
	isDisabled?: boolean;
	/** The caller already shows the field's label in its own row. */
	hideLabel?: boolean;
	/** `optional` badge shown next to the stacked label. */
	optional?: boolean;
};

/** The courtesy check before an upload: the message to show, or nothing when the file may go. */
const imageFileProblem = (
	file: File,
	t: (key: string, options?: Record<string, unknown>) => string,
	maxSize: string,
): string => {
	if (!ACCEPTED_MIME_TYPES.includes(file.type)) {
		return t('logo-upload-invalid-type');
	}
	if (file.size > MAX_UPLOAD_BYTES) {
		return t('image-too-large', { size: maxSize });
	}
	return '';
};

const ImageUploadLabel = ({
	fieldId,
	label,
	optional,
}: {
	fieldId: string;
	label: string;
	optional: boolean;
}) => {
	const { t } = useTranslation('common');
	return (
		<div className="flex items-center gap-2">
			<Label htmlFor={fieldId}>{label}</Label>
			{optional ? (
				<span className="text-xs text-muted-foreground">{t('optional')}</span>
			) : null}
		</div>
	);
};

type UploadFieldBinding = ControllerRenderProps<FieldValues, string>;

const FieldImageUploadBody = ({
	field,
	errorMessage,
	name,
	label,
	previewName,
	helperText,
	isDisabled,
	hideLabel = false,
	optional = false,
}: FieldImageUploadProps & {
	field: UploadFieldBinding;
	errorMessage: string | undefined;
}) => {
	const { t, i18n } = useTranslation('common');
	const imageUploadFailureMessage =
		useImageUploadFailureMessage('logo-upload-failed');
	// The same value feeds the pre-check, its message and the drop hint, so the
	// limit reads one way everywhere (the API's refusal builds it from `maxBytes`).
	const maxSize = formatBytes(MAX_UPLOAD_BYTES, i18n.language, 'limit');
	const uploadImage = useUploadStaffImageMutation();
	const [localError, setLocalError] = useState('');
	const [picked, setPicked] = useState<DropZoneFile | null>(null);
	const fieldId = useId();
	const helperId = `${fieldId}-helper`;
	const isUploading = uploadImage.isPending;
	const isControlDisabled = Boolean(isDisabled) || isUploading;
	const currentUrl = typeof field.value === 'string' ? field.value : '';
	const helper = errorMessage || localError || helperText;
	const isInvalid = Boolean(errorMessage) || localError.length > 0;

	const acceptFile = (file: File) => {
		setPicked({
			name: file.name,
			meta: formatBytes(file.size, i18n.language),
		});
		const problem = imageFileProblem(file, t, maxSize);
		setLocalError(problem);
		if (problem) {
			return;
		}

		uploadImage.mutate(
			{ file },
			{
				onSuccess: (result) => {
					const url = result?.url?.trim();
					if (!url) {
						setLocalError(t('logo-upload-failed'));
						return;
					}
					field.onChange(resolveApiFileUrl(url));
					toastLocalMutationResult.success(t('image-uploaded-success'));
				},
				onError: (uploadError) => {
					setLocalError(imageUploadFailureMessage(uploadError));
				},
			},
		);
	};

	const hasUrl = currentUrl.trim().length > 0;
	const file: DropZoneFile | undefined = hasUrl
		? (picked ?? { name: fileNameOf(currentUrl), meta: '' })
		: undefined;

	return (
		<div className="flex flex-col gap-1.5">
			{hideLabel ? null : (
				<ImageUploadLabel fieldId={fieldId} label={label} optional={optional} />
			)}
			<FieldDropZone
				kind="logo"
				title={t('organization-logo-title')}
				dropLabel={t('drop-file-here')}
				action={t('choose-image')}
				hint={
					<span>
						{t('or-drag-here')} · {t('logo-drop-hint', { size: maxSize })}
					</span>
				}
				inputId={fieldId}
				inputName={name}
				inputRef={field.ref}
				accept={ACCEPT_ATTR}
				file={isUploading ? undefined : file}
				thumb={
					file ? (
						<BrandTile
							name={previewName}
							logoUrl={currentUrl}
							className="size-9 shrink-0 rounded-[10px] text-xs"
						/>
					) : undefined
				}
				isDisabled={isControlDisabled}
				isBusy={isUploading}
				busyLabel={t('uploading-logo')}
				clearLabel={t('clear-logo')}
				testId="logo-upload-dropzone"
				onFiles={(fileList) => {
					const next = fileList?.[0];
					if (next) {
						acceptFile(next);
					}
				}}
				onClear={() => {
					field.onChange('');
					setPicked(null);
					setLocalError('');
				}}
				onBlur={field.onBlur}
			/>
			<span className="sr-only" data-testid="logo-upload-url">
				{currentUrl}
			</span>
			{renderFieldHelper({ helper, isInvalid, helperId })}
		</div>
	);
};

/** Without the right to upload, an existing logo can still be removed (the update right is enough); nothing else is offered. */
const LogoRemoveOnly = ({
	field,
	label,
	previewName,
	isDisabled,
}: {
	field: UploadFieldBinding;
	label: string;
	previewName: string;
	isDisabled?: boolean;
}) => {
	const { t } = useTranslation('common');
	const currentUrl = typeof field.value === 'string' ? field.value : '';
	if (currentUrl.trim().length === 0) {
		return null;
	}

	return (
		<div className="flex flex-col gap-1.5">
			<Label>{label}</Label>
			<div className="flex items-center gap-3">
				<BrandTile
					name={previewName}
					logoUrl={currentUrl}
					className="size-9 shrink-0 rounded-[10px] text-xs"
				/>
				<Button
					type="button"
					variant="outline"
					disabled={isDisabled}
					data-testid="logo-remove"
					onClick={() => field.onChange('')}
				>
					{t('clear-logo')}
				</Button>
			</div>
		</div>
	);
};

/** The logo field; the upload is refused without its right, so only the removal of an existing logo is offered then. */
export const FieldImageUpload = (props: FieldImageUploadProps) => {
	const { control } = useFormContext();
	const mayUpload = useStaffRights().can(STAFF_UPLOAD_PERMISSION.create);

	return (
		<Controller
			name={props.name}
			control={control}
			render={({ field, fieldState: { error } }) =>
				mayUpload ? (
					<FieldImageUploadBody
						{...props}
						field={field}
						errorMessage={error?.message}
					/>
				) : (
					<LogoRemoveOnly
						field={field}
						label={props.label}
						previewName={props.previewName}
						isDisabled={props.isDisabled}
					/>
				)
			}
		/>
	);
};
