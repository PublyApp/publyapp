const startsWith = (bytes: Uint8Array, ...mark: number[]): boolean =>
	mark.every((byte, index) => bytes[index] === byte);

/** Text of a CSV file as Excel may have saved it: UTF-16 or UTF-8 when the
 * file starts with its mark, else UTF-8 when the bytes are valid UTF-8, else
 * Windows-1252 (« CSV (separator: semicolon) » in a French Excel). */
export const decodeCsvBytes = (bytes: Uint8Array): string => {
	if (startsWith(bytes, 0xff, 0xfe)) {
		return new TextDecoder('utf-16le').decode(bytes);
	}
	if (startsWith(bytes, 0xfe, 0xff)) {
		return new TextDecoder('utf-16be').decode(bytes);
	}
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder('windows-1252').decode(bytes);
	}
};

/** The one way the form and the invitation drawer read a CSV file. */
export const readCsvFile = async (file: Blob): Promise<string> =>
	decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
