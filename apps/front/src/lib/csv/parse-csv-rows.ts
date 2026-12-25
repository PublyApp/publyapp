type CsvScanState = {
	delimiter: string;
	rows: string[][];
	field: string;
	row: string[];
	inQuotes: boolean;
	hasContent: boolean;
};

const pushField = (state: CsvScanState): void => {
	state.row.push(state.field);
	state.field = '';
};

const pushRow = (state: CsvScanState): void => {
	pushField(state);
	state.rows.push(state.row);
	state.row = [];
	state.hasContent = false;
};

const endLine = (state: CsvScanState): void => {
	if (state.hasContent || state.field.length > 0) {
		pushRow(state);
	} else {
		state.row = [];
	}
};

/** Consumes a character inside a quoted field and returns the index to resume
 * at: the second `"` of an escaped `""` pair is consumed here. */
const consumeQuoted = (
	state: CsvScanState,
	text: string,
	index: number,
): number => {
	const char = text[index];
	if (char !== '"') {
		state.field += char;
		return index;
	}
	if (text[index + 1] === '"') {
		state.field += '"';
		return index + 1;
	}

	state.inQuotes = false;
	return index;
};

const consumeUnquoted = (
	state: CsvScanState,
	char: string,
	next: string | undefined,
): void => {
	if (char === '"') {
		state.inQuotes = true;
		state.hasContent = true;
		return;
	}
	if (char === state.delimiter) {
		pushField(state);
		state.hasContent = true;
		return;
	}
	if (char === '\r' && next === '\n') {
		return;
	}
	if (char === '\n' || char === '\r') {
		endLine(state);
		return;
	}

	state.field += char;
	state.hasContent = true;
};

const LEADING_BLANK_LINES = /^(?:[ \t]*(?:\r\n|\r|\n))+/;
const SEP_LINE = /^sep=(.)[ \t]*(?:\r\n|\r|\n)/i;

/** The separator Excel used, read from the header line outside quotes: the
 * most frequent of `,` `;` and tab (a French Excel saves with `;`). */
const detectDelimiter = (text: string): string => {
	let inQuotes = false;
	const counts = new Map([
		[',', 0],
		[';', 0],
		['\t', 0],
	]);
	for (const char of text) {
		if (char === '"') {
			inQuotes = !inQuotes;
		} else if (!inQuotes && (char === '\n' || char === '\r')) {
			break;
		} else if (!inQuotes && counts.has(char)) {
			counts.set(char, (counts.get(char) ?? 0) + 1);
		}
	}

	let best = ',';
	for (const [char, count] of counts) {
		if (count > (counts.get(best) ?? 0)) {
			best = char;
		}
	}

	return best;
};

/** A header cell as the importers compare it: lowercase, without accents,
 * spaces, hyphens or a stray separator (`Rôle` is `role`, `Adresse e-mail`
 * is `email`). */
export const normalizeCsvHeader = (header: string): string =>
	header
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '')
		.replace(/^adresse(?=email$)/, '');

/** Character-scanning CSV parser: handles a UTF-8 mark, leading blank lines,
 * Excel's `sep=` line, a comma, semicolon or tab separator (read from the
 * header line), quoted fields (with embedded separators and escaped `""`
 * quotes) and CRLF, LF or CR line endings. Blank lines, including the
 * trailing one, produce no row. */
export const parseCsvRows = (rawText: string): string[][] => {
	let text = rawText.replace(/^\uFEFF/, '').replace(LEADING_BLANK_LINES, '');
	const sepLine = SEP_LINE.exec(text);
	if (sepLine) {
		text = text.slice(sepLine[0].length);
	}
	const state: CsvScanState = {
		delimiter: sepLine?.[1] ?? detectDelimiter(text),
		rows: [],
		field: '',
		row: [],
		inQuotes: false,
		hasContent: false,
	};

	for (let i = 0; i < text.length; i += 1) {
		if (state.inQuotes) {
			i = consumeQuoted(state, text, i);
		} else {
			consumeUnquoted(state, text[i], text[i + 1]);
		}
	}

	if (state.hasContent || state.field.length > 0) {
		pushRow(state);
	}

	return state.rows;
};
