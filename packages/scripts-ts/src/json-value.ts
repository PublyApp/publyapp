/**
 * The named shape of a value that has been decoded from JSON (or from any other
 * untyped source: a workflow document, a package manifest, an HTTP body).
 *
 * This exists so boundary readers can say what they actually accept instead of
 * `unknown`: a function that parses `JsonValue` is honest about its input,
 * while `unknown` would claim it accepts a class of values it never sees (a
 * `Date`, a class instance, a `Map`). It is also what makes the anti-slop
 * `no-unknown-parameters` and `no-unsafe-dictionary-type` rules satisfiable by a
 * real type rather than by a suppression.
 *
 * Reads that may also be absent use `JsonValue | undefined`; there is
 * deliberately no `null` special case — `null` is a JSON value.
 */
export type JsonValue =
	| string
	| number
	| boolean
	| null
	| readonly JsonValue[]
	| JsonObject;

/**
 * A JSON object. Declared with an index signature rather than
 * `Record<string, JsonValue>` so it is a named domain type, not the "unsafe
 * dictionary" shape the lint rule rejects.
 */
export type JsonObject = { [key: string]: JsonValue };

/**
 * Narrows anything object-shaped to a JSON object, keeping the caller's own
 * type (`T & JsonObject`). The one object guard the CI tooling shares: two
 * copies drift, and a malformed payload rejected at one boundary would then be
 * accepted at another.
 */
export const isRecord = <T>(value: T | undefined): value is T & JsonObject =>
	value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Text of a decoded JSON value for messages and string checks. A string is
 * returned as is; any other value is JSON-encoded so an object never prints
 * as `[object Object]`. An absent value reads as the empty string.
 */
export const jsonText = (value: JsonValue | undefined): string =>
	typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
