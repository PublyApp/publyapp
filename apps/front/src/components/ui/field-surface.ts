/**
 * The one field look for the controls radan-ui does not ship (Textarea, Select
 * trigger, Code select trigger): the same fill, hairline, radius, focus and
 * invalid classes as radan-ui's own `Input`, which our `Input` wraps. Size,
 * padding and text are the caller's; keep this string in step with the
 * library's `inputField` when it changes.
 */
export const FIELD_SURFACE =
	'rounded-input border border-input bg-field text-foreground shadow-raised-control outline-hidden transition-[color,box-shadow,background-color] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-ring/30 forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-ring aria-invalid:border-field-invalid aria-invalid:ring-3 aria-invalid:ring-field-invalid-ring aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive disabled:cursor-not-allowed disabled:opacity-50';
