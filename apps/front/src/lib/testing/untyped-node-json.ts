/** What an `UntypedNode` (or a generated body carrying several of them)
 * serializes to: plain JSON. */
export type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| JsonObject;

interface JsonObject {
	[key: string]: JsonValue;
}

interface WrappedValue {
	getValue: () => JsonValue;
}

const isWrappedValue = (value: unknown): value is WrappedValue =>
	typeof value === 'object' &&
	value !== null &&
	'getValue' in value &&
	typeof (value as { getValue?: unknown }).getValue === 'function';

/**
 * Reads a Kiota payload — an `UntypedNode`, a generated body whose open JSON
 * fields are `UntypedNode`s, an array of either, or plain JSON — back into
 * plain JSON, so a test can assert the wire payload with `toEqual`. A missing
 * value reads as `null`.
 */
export const untypedToJson = (value: unknown): JsonValue => {
	if (value === null || value === undefined) {
		return null;
	}
	if (isWrappedValue(value)) {
		return untypedToJson(value.getValue());
	}
	if (Array.isArray(value)) {
		return value.map(untypedToJson);
	}
	if (typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([key, nested]) => [
				key,
				untypedToJson(nested),
			]),
		);
	}
	if (
		typeof value === 'string' ||
		typeof value === 'number' ||
		typeof value === 'boolean'
	) {
		return value;
	}
	return null;
};
