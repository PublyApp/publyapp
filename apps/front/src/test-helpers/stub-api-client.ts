/**
 * Stand-in for the generated API client in tests that hand back only the
 * request builders they exercise. A full `ApiClient` has hundreds of members
 * no test needs; `object`/`unknown` returns are rejected by the lint rules.
 */
export type StubApiClient = Record<string, unknown>;
