# Project Conventions

> Cross-cutting conventions not covered by the C# or frontend coding standards guides.
> Standing rules live once in `AGENTS.md`; this file holds the detail it points to.

## Route Naming

- Backend routes use kebab-case: `/staff/staff-users`.
- Backend route constants: `apps/api/Lib/Routes/Routes.cs` (scope roots) plus one partial class per module, `apps/api/Modules/<Domain>/Routes.<Domain>.cs`.
- Frontend routes are declared in `apps/front/src/routes.ts`.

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

- Success and error shapes (`ApiResponse`, `TypedProblems.*`, RFC 7807, 422 `errors` map) are in `AGENTS.md` (Backend Architecture, Project Conventions); sources: `apps/api/Lib/ApiResponse.cs`, `apps/api/Lib/ProblemResults/TypedProblems.cs`.
- Translation keys come from `packages/shared-ts/src/lib/i18n/json/response-message.en.json` (generated into `ResponseKeys` at build).

## Validation

- Backend: FluentValidation validators applied through endpoint extensions (`WithReqBodyValidation`, `WithReqQueryValidation`); see [`validator-conventions.md`](validator-conventions.md).
- Frontend: Zod schemas with React Hook Form. Shared schemas live in `packages/shared-ts/src/validations/`; Zod helpers in `packages/shared-ts/src/lib/zod/`.
- Bulk-action endpoints cap input at 100 ids: backend validators use `maxCount: 100`, the frontend mirrors it through `BULK_ACTION_MAX_COUNT` in `packages/shared-ts/src/lib/constants.ts`. Keep both in sync.

## Error Handling

- Backend: structured logging with `ILogger`/Serilog and contextual information; always log before rethrowing.
- Frontend: error views, the 401/403 logout split and mutation feedback are specified in [`front/conventions.md`](front/conventions.md) ("Error Views and Logout", "Mutation Feedback Ownership") and [`frontend-error-handling.md`](frontend-error-handling.md) (`ApiFailure`; only its sections labelled front are current).
- Frontend/Node code: use `logger`, not `console.*` (`AGENTS.md`; scope and exemptions of `publy/no-console-in-source`: [`lint-rules.md`](lint-rules.md)).
