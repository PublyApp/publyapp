# Project Conventions

> Cross-cutting conventions not covered by the C# or frontend coding standards guides.
> Standing rules live once in `AGENTS.md`; this file holds the detail it points to.

## Route Naming

- Backend routes use kebab-case: `/staff/staff-users`.
- Backend route constants: `apps/api/Lib/Routes/Routes.cs` (scope roots) plus one partial class per module, `apps/api/Modules/<Domain>/Routes.<Domain>.cs`.
- Frontend routes are declared in `apps/front/src/routes.ts`; path segment names shared with the backend live in `packages/shared-ts/src/lib/constants.ts`.

## API Contract Naming

Use a different convention per layer instead of forcing one style everywhere:

- Internal .NET symbols stay **PascalCase**: `UpdatedAt`, `SortId`, `UserId`.
- Database column names stay **snake_case** via EF mappings: `updated_at`.
- JSON body/response fields stay **camelCase** unless there is a deliberate contract migration.
- URL/query parameter names use **snake_case**: `sort_id`, `sort_order`, `user_id`.
- Multi-word wire-format option values also use **snake_case**: `created_at`, `user_account_count`.
- Never use collapsed lowercase wire names or option values like `updatedat`.

When adding or changing API contracts:

1. Keep handler/query/body DTO property names idiomatic in C#.
2. Expose snake_case query params with `[FromQuery(Name = "...")]` (see `apps/api/Lib/PaginatedQuery.cs`).
3. Keep query value allowlists in snake_case when the value has several words.
4. Run `just generate-client` after wire-contract changes.

## API Response Format

- Message-only successes return `ApiResponse` (`Message`, `Key`; `apps/api/Lib/ApiResponse.cs`). Endpoints that return domain data return `Ok<T>` / `Created<T>` with the entity DTO instead.
- Errors are RFC 7807 problem details built only through `TypedProblems.*` (`apps/api/Lib/ProblemResults/TypedProblems.cs`): `AppProblemDetails` for 400/401/403/404/500, `ValidationProblemDetails` (with an `errors` map) for 422. Both carry a `translationKey` the frontend translates.
- Translation keys come from `packages/shared-ts/src/lib/i18n/json/response-message.en.json` (generated into `ResponseKeys` at build).

## Validation

- Backend: FluentValidation validators applied through endpoint extensions (`WithReqBodyValidation`, `WithReqQueryValidation`); see [`validator-conventions.md`](validator-conventions.md).
- Frontend: Zod schemas with React Hook Form. Shared schemas live in `packages/shared-ts/src/validations/`; Zod helpers in `packages/shared-ts/src/lib/zod/`.
- Bulk-action endpoints cap input at 100 ids: backend validators use `maxCount: 100`, the frontend mirrors it through `BULK_ACTION_MAX_COUNT` in `packages/shared-ts/src/lib/constants.ts`. Keep both in sync.

## Error Handling

- Backend: structured logging with `ILogger`/Serilog and contextual information; always log before rethrowing.
- Frontend: error views, the 401/403 logout split and mutation feedback are specified in [`front/conventions.md`](front/conventions.md) ("Error Views and Logout", "Mutation Feedback Ownership") and [`frontend-error-handling.md`](frontend-error-handling.md) (`ApiFailure`; only its sections labelled front are current).
- Frontend/Node code: use `logger` from `@org/shared-ts/lib/logger`, not `console.*` (enforced by `publy/no-console-in-source`, see [`lint-rules.md`](lint-rules.md)). The rule covers application source files only; test files and Node CLI entrypoints are not reported.
