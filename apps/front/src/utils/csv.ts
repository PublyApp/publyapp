export type CsvValue = string | number | null | undefined;

const BYTE_ORDER_MARK = '\uFEFF';

/** French spreadsheets read `;` as the column separator; everyone else `,`. */
export const csvSeparatorFor = (language: string | null | undefined): string =>
	language?.toLowerCase().split('-')[0] === 'fr' ? ';' : ',';

const neutralizeFormula = (value: string): string => {
	// oxlint-disable-next-line eslint/no-control-regex -- strips C0 control characters on purpose
	const prefix = value.replace(/^[\u0000-\u001f\s]+/g, '')[0];
	if (prefix === '=' || prefix === '+' || prefix === '-' || prefix === '@') {
		return `'${value}`;
	}

	return value;
};

const escapeCsvField = (value: CsvValue): string => {
	const safeValue = neutralizeFormula(value == null ? '' : String(value));
	if (/[",;\r\n]/.test(safeValue)) {
		return `"${safeValue.replaceAll('"', '""')}"`;
	}

	return safeValue;
};

/** The one CSV writer: separator from the interface language, every cell with
 * a comma, semicolon, quote or line break quoted, one leading byte-order mark
 * so accents open correctly in Excel. */
export const buildCsv = (
	rows: readonly (readonly CsvValue[])[],
	language: string | null | undefined,
): string => {
	const separator = csvSeparatorFor(language);
	const body = rows
		.map((row) => row.map(escapeCsvField).join(separator))
		.join('\r\n');
	return body.startsWith(BYTE_ORDER_MARK) ? body : BYTE_ORDER_MARK + body;
};
