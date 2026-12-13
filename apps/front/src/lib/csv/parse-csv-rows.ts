type CsvScanState = {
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

const consumeUnquoted = (state: CsvScanState, char: string): void => {
	if (char === '"') {
		state.inQuotes = true;
		state.hasContent = true;
		return;
	}
	if (char === ',') {
		pushField(state);
		state.hasContent = true;
		return;
	}
	if (char === '\r') {
		return;
	}
	if (char === '\n') {
		endLine(state);
		return;
	}

	state.field += char;
	state.hasContent = true;
};

/** Character-scanning CSV parser: handles quoted fields (with embedded commas
 * and escaped `""` quotes) and both CRLF and LF line endings. Blank lines,
 * including the trailing one, produce no row. */
export const parseCsvRows = (text: string): string[][] => {
	const state: CsvScanState = {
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
			consumeUnquoted(state, text[i]);
		}
	}

	if (state.hasContent || state.field.length > 0) {
		pushRow(state);
	}

	return state.rows;
};
