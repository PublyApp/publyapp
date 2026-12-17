// Typed readers for the structured members of an API problem (`extensions`): each returns
// undefined when the member is missing or of the wrong shape, so callers keep the API's `detail`.

export const asText = (value: unknown): string | undefined =>
	typeof value === 'string' && value.length > 0 ? value : undefined;

export const asCount = (value: unknown): number | undefined =>
	typeof value === 'number' && Number.isInteger(value) && value >= 0
		? value
		: undefined;

export const asPositiveInteger = (value: unknown): number | undefined =>
	typeof value === 'number' && Number.isInteger(value) && value > 0
		? value
		: undefined;
