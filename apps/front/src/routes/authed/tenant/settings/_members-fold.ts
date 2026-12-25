/**
 * Width below which the member and invitation tables fold to the phone layout
 * (roles and status under the name, one compact menu): the fixed columns would
 * leave a tablet's name a few letters. Equals Tailwind's `lg` (1024 px), which
 * the `lg:` / `max-lg:` classes of these tables use; a test pins the two.
 */
export const MEMBERS_FOLD_BELOW = 1024;
