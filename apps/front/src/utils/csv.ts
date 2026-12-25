import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

export type CsvValue = string | number | null | undefined;

/** French spreadsheets read `;` as the column separator; everyone else `,`. */
export const csvSeparatorFor = (language: SupportedLanguage): string =>
	language === 'fr' ? ';' : ',';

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
 * a comma, semicolon, quote or line break quoted. The UTF-8 mark is added by
 * `downloadFile`. */
export const buildCsv = (
	rows: readonly (readonly CsvValue[])[],
	language: SupportedLanguage,
): string => {
	const separator = csvSeparatorFor(language);
	return rows
		.map((row) => row.map(escapeCsvField).join(separator))
		.join('\r\n');
};
