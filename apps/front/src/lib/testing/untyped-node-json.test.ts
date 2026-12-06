import {
	createUntypedArray,
	createUntypedBoolean,
	createUntypedNull,
	createUntypedNumber,
	createUntypedObject,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import { describe, expect, test } from 'vitest';

import { untypedToJson } from './untyped-node-json';

describe('untypedToJson', () => {
	test('unwraps a Kiota scalar node', () => {
		expect(untypedToJson(createUntypedString('Acme'))).toBe('Acme');
		expect(untypedToJson(createUntypedNumber(12))).toBe(12);
		expect(untypedToJson(createUntypedBoolean(false))).toBe(false);
		expect(untypedToJson(createUntypedNull())).toBeNull();
	});

	test('unwraps a nested array of nodes', () => {
		expect(
			untypedToJson(
				createUntypedArray([createUntypedString('a'), createUntypedNumber(2)]),
			),
		).toEqual(['a', 2]);
	});

	test('unwraps a nested object of nodes', () => {
		expect(
			untypedToJson(
				createUntypedObject({
					name: createUntypedString('Acme'),
					maxUsers: createUntypedNumber(12),
				}),
			),
		).toEqual({ name: 'Acme', maxUsers: 12 });
	});

	test('recurses through a raw object carrying nodes, like a generated body', () => {
		expect(
			untypedToJson({
				code: createUntypedString('acme-corp'),
				initialUsers: createUntypedArray([
					createUntypedObject({ email: createUntypedString('a@b.c') }),
				]),
				notes: null,
			}),
		).toEqual({
			code: 'acme-corp',
			initialUsers: [{ email: 'a@b.c' }],
			notes: null,
		});
	});

	test('walks plain JSON unchanged', () => {
		expect(untypedToJson({ a: [1, 'two', true, null] })).toEqual({
			a: [1, 'two', true, null],
		});
	});

	test('reads an absent value as null', () => {
		expect(untypedToJson(undefined)).toBeNull();
		expect(untypedToJson(null)).toBeNull();
	});

	test('follows a wrapper whose value is itself wrapped', () => {
		expect(untypedToJson({ getValue: () => createUntypedString('deep') })).toBe(
			'deep',
		);
	});
});
