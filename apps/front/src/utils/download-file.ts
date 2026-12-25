/** Triggers a browser download for in-memory file data (e.g. an export
 * response body) without navigating away from the current route. */
export const downloadFile = ({
	data,
	fileName,
	mimeType,
}: {
	data: BlobPart;
	fileName: string;
	mimeType: string;
}): void => {
	// A UTF-8 mark lets Excel read accents in a CSV text; one place for every export.
	const withMark =
		typeof data === 'string' && mimeType.startsWith('text/csv')
			? `\uFEFF${data}`
			: data;
	const blob = new Blob([withMark], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');

	anchor.href = url;
	anchor.download = fileName;
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	// Deferred: Firefox and Safari can drop the download if the blob URL is
	// revoked in the same tick as click() — Chrome starts it synchronously,
	// but the others don't guarantee that.
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 0);
};

/** `YYYY-MM-DD` for export file names — no timezone/locale ambiguity. */
export const formatExportDateStamp = (date: Date): string => {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
};
