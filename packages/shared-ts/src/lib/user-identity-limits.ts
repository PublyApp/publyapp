/**
 * Single source of truth for the profile/identity field caps, mirroring the API's
 * `UserValidationRules` (`FirstNameMaxLength`, `LastNameMaxLength`, `AvatarUrlMaxLength`).
 */
export const FIRST_NAME_MAX_LENGTH = 128;
export const LAST_NAME_MAX_LENGTH = 128;
export const AVATAR_URL_MAX_LENGTH = 1024;
/** Every e-mail address field, mirroring `StringExtensions.MaxEmailAddressLength`. */
export const EMAIL_MAX_LENGTH = 254;
