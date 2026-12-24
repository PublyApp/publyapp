import { MultipartBody } from '@microsoft/kiota-abstractions';
import { router } from 'react-query-kit';

import type { StaffUploadCreated } from '@org/client-ts/models/index';

import { staff } from './kit';

export type UploadStaffImageInput = {
	file: File;
};

const buildUploadImageBody = async (file: File): Promise<MultipartBody> => {
	const body = new MultipartBody();
	const content = new Uint8Array(await file.arrayBuffer());
	body.addOrReplacePart(
		'file',
		file.type || 'application/octet-stream',
		content,
		undefined,
		file.name,
	);

	return body;
};

/**
 * The `staff-uploads` family (#2766): one multipart post through the staff
 * session's client. The upload is a side-effect, never a cached list row; its
 * feedback is the picker's own (success toast, inline failure), so the
 * declaration is silent.
 */
export const staffUploadsApi = router(['staff', 'staff-uploads'], {
	uploadImage: staff.mutation<
		StaffUploadCreated | undefined,
		UploadStaffImageInput
	>({
		run: async (client, variables) =>
			client.staff.uploads.post(await buildUploadImageBody(variables.file)),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
});

export const useUploadStaffImageMutation = () =>
	staffUploadsApi.uploadImage.useMutation();
