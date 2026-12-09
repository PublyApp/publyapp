import { describe, expect, it } from 'vitest';

import en from './json/validation.en.json';
import fr from './json/validation.fr.json';

// The validation catalogue is read by the API's codes (ValidationErrorCodesSpec pins
// codes -> keys); this pins EN <-> FR, so a French user never gets the generic
// "not valid" sentence for a code the English catalogue knows.
describe('validation i18n parity', () => {
	it('should define every EN validation key in FR and the reverse', () => {
		expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
	});
});
