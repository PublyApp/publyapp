# Common Workflows

> Step-by-step checklists for common development tasks. Standing rules live once, in `AGENTS.md`
> and the guides linked below; this file only sequences them.

## Adding a Feature

**Backend** (module layout: [`api-module-structure.md`](api-module-structure.md)):

1. Work in `apps/api/Modules/<Domain>/` (`Entities/`, `Services/`, `Endpoints/`, `Handlers/<Staff|Tenant|Anonymous>/`, `Permissions/`, `Seeders/`).
2. Add route constants in a per-module partial class `apps/api/Modules/<Domain>/Routes.<Domain>.cs` (extends `Routes` from `apps/api/Lib/Routes/Routes.cs`; example: `Routes.Roles.cs`).
3. Write the handler (one per operation), a service, and a FluentValidation validator ([`validator-conventions.md`](validator-conventions.md)).
4. Map the endpoint in `Endpoints/<Domain>EndpointsFor<Scope>.cs`: `.WithPermission([...])`, `.WithReqBodyValidation<T>()` / `.WithReqQueryValidation<T>()`, a rate-limit policy ([`api-rate-limiting.md`](api-rate-limiting.md)).
5. Add translation keys to `packages/shared-ts/src/lib/i18n/json/response-message.en.json` and `response-message.fr.json`. The C# `ResponseKeys` class is generated from the `en` file at build.
6. Database change: see "Adding a Database Entity".
7. Contract changed: see "Updating the API Contract".

**Frontend** (`apps/front`, see [`front/index.md`](front/index.md) and [`front/conventions.md`](front/conventions.md)):

1. Declare the route in the virtual route config `apps/front/src/routes.ts` and create the file under `apps/front/src/routes/`. Files that must not become routes start with `_`. `routeTree.gen.ts` is generated, never edit it.
2. Declare each query once in `apps/front/src/lib/query/<resource>.ts` as a `react-query-kit` router leaf, through the scope wrappers of `lib/query/kit.ts` (pattern: `permissions-api.ts`; rule: "Query declarations with react-query-kit" in `front/conventions.md`). Modules still built on `buildScopedQueryOptions` move with their slice: do not copy them. Mutations stay on `buildScopedMutationOptions` (`@org/shared-ts/lib/query/create-hooks`, pattern: `staff-roles.ts`) until the kit covers them. Preload in the route loader (the spec names the leaf), render with `QueryDisplay` (see "Route data preload" and "Query State Rendering" in `front/conventions.md`).
3. Call the API through the generated client (`@org/client-ts/...`, obtained via `getClientManager()` from `~/lib/api-client/client-manager`).
4. Add UI strings to the catalogues in `packages/shared-ts/src/lib/i18n/json/` (`common.en.json` / `common.fr.json`, or the namespace that fits). `apps/front/src/i18n/locales/` has no copy to update.

## Updating the API Contract

After changing request/response types or endpoints:

```bash
just generate-client   # regenerates apps/api/openapi.json, then packages/client-ts via Kiota
```

Then update the frontend code to the new types. Never edit `packages/client-ts/` by hand.
Guardrails: [`openapi-kiota-safeguards.md`](openapi-kiota-safeguards.md). Naming of wire fields: [`project-conventions.md`](project-conventions.md).

## Adding a Database Entity

Rules: [`domain-model.md`](domain-model.md), [`api-module-structure.md`](api-module-structure.md).

1. Create `apps/api/Modules/<Domain>/Entities/<Entity>.cs`, plus an `<Entity>Configuration.cs` next to it (EF configurations are picked up automatically by `ApplyConfigurationsFromAssembly`).
2. Implement one tenant interface from `apps/api/Data/IEntity.cs`: `ITenantEntity`, `IOptionalTenantEntity` or `INoTenantEntity`.
3. Inherit `BaseAttributes` (`apps/api/Data/BaseAttributes.cs`) for audit fields. Pure junction entities are the exception: see `AGENTS.md`.
4. Add a `DbSet<Entity>` property to `apps/api/Data/DbContext/AppDbContext.cs`.
5. Then (`just db-migrate` fails fast unless `just dev` is running the AppHost Postgres):

```bash
just db-add Add<Entity>Table
just db-migrate
```

6. Review the generated migration in `apps/api/Migrations/`. Migration safety gate: `just ci-migration-expand-contract`.
7. A new seeder is a class implementing `IEntitySeeder` (`apps/api/Data/IEntitySeeder.cs`); `AppDbContext` discovers them by reflection and runs them by `Order`.

## Adding a Bulk Action

UX rules, mutation-hook shape and backend contract: [`bulk-action-ux-conventions.md`](bulk-action-ux-conventions.md) (read its normative/not-normative split first).

1. **Handler** under `Handlers/<Scope>/` taking an id array, validated with `maxCount: 100` (cap and its frontend twin: [`project-conventions.md`](project-conventions.md#validation)). `apps/api/Lib/Bulk/BulkActionRunner.cs` is the shared handler-side runner (parse ids, run the operation, audit, build the response); see the existing `Handlers/Staff/Bulk*.cs`.
2. **Service method** that batches: one SELECT, one tracker pass, one `SaveChangesAsync`, not a loop over the per-item method.
3. **Audit** through `IAuditLogService` (`LogManyAsync`), one row per affected entity.
4. **Endpoint** with `.WithPermission(...)`; route constant `BulkDelete`-style (`/bulk-<action>`), see `Routes.Roles.cs`.
5. **Frontend**: pass a `selection` (`useRowSelection`) to `DataTable` (`apps/front/src/components/table/`); the actions live in a route-local `_<name>-bulk-actions.tsx` using `BulkActionsTrigger` (`apps/front/src/components/ui/bulk-actions-trigger.tsx`). Example: `apps/front/src/routes/authed/staff/roles/_roles-bulk-actions.tsx`.
6. **i18n**: keys in `response-message.{en,fr}.json` and the relevant `common` namespaces.

## Adding a Permission

1. Declare it in the slice class `apps/api/Modules/<Domain>/Permissions/<Domain>PermissionsFor<Scope>.cs` with `Permission.DeclareStaff(...)` (or the tenant equivalent), `en` and `fr` labels (example: `RolePermissionsForStaff.cs`).
2. If it is a new slice, add a property for it in `StaffScopePermissions` / `TenantScopePermissions` in `apps/api/Lib/AppPermissions.cs`. `PermissionSeeder` seeds the whole catalogue from there (via `PermissionCatalogWalker`); there is no hand-written seed list.
3. Enforce it at the route: `.WithPermission([AppPermissions.Staff.<Slice>.<KEY>])` on the endpoint (`PermissionFilter`, `apps/api/Lib/Filters/PermissionFilter.cs`). All listed permissions are required.
4. Catalogue snapshot specs (`apps/api/Modules/Permissions/Entities/*CatalogSnapshot.Spec.cs`) will fail until updated: update them deliberately.

Route-level `.WithPermission()` is the preferred pattern; the dynamic fallback is for the rare case the scope cannot be in the route. See [`api-module-structure.md`](api-module-structure.md) ("Pattern 1" / "Pattern 2").
