import { resolveApiFileUrl } from '~/lib/api-client/resolve-api-file-url';

/** Normalized image projection shared by the post detail and list read
 * models. `url` is resolved against the API origin so `<img src>` never falls
 * back to the front origin (see {@link resolveApiFileUrl}). */
export type TenantPostImage = {
	/** Asset id: the key for per-image alt text, remove and reorder. */
	id: string | null;
	url: string;
	widthPx: number | null;
	heightPx: number | null;
	altText: string | null;
};

const isNonEmptyString = (value: unknown): value is string =>
	typeof value === 'string' && value.trim().length > 0;

export const toTenantPostImage = (raw: unknown): TenantPostImage | null => {
	// The generated client types the detail/list image field as a union that
	// includes an empty marker interface, so the normalizer reads fields
	// defensively instead of trusting one wire shape.
	if (!raw || typeof raw !== 'object') {
		return null;
	}

	const record = raw as Record<string, unknown>;
	const url = typeof record.url === 'string' ? record.url : undefined;
	if (!isNonEmptyString(url)) {
		return null;
	}

	return {
		id: isNonEmptyString(record.id) ? record.id : null,
		url: resolveApiFileUrl(url.trim()),
		widthPx: typeof record.widthPx === 'number' ? record.widthPx : null,
		heightPx: typeof record.heightPx === 'number' ? record.heightPx : null,
		altText: isNonEmptyString(record.altText) ? record.altText : null,
	};
};

/** Normalizes the read model's ordered `images` list; entries without a
 * usable url are dropped. */
export const toTenantPostImages = (raw: unknown): TenantPostImage[] => {
	if (!Array.isArray(raw)) {
		return [];
	}

	return raw.flatMap((entry) => {
		const image = toTenantPostImage(entry);
		return image ? [image] : [];
	});
};
