# API Module Structure Rules

> Extracted from `AGENTS.md` — this is the canonical reference for Vertical Slice Architecture and API folder/module structure rules.

## Module Organization

**CRITICAL:** The API is domain-first. Route scope is expressed via endpoint groups and handler folders — not via alternate module naming schemes like `UsersAsStaff`.

Each `apps/api/Modules/<Domain>/` module is a complete vertical slice containing:

- **Entities** (`Entities/*.cs`) — database models for the domain, one type per file. Enums next to their entity and values that belong to an entity (stored or returned by it, such as `PermissionTranslation`, `PublicationFailureDetail`) may sit in `Entities/`, each in its own file. Wire formatters, query helpers and static constant catalogues belong in `Lib/` or `Services/` (see below).
- **Lib** (`Lib/*.cs`) — pure helpers that depend only on Entities: wire formatters (`PublicationWire`), constant catalogues (`PermissionScopeKeyPrefix`), value types that are not part of an entity (`PublicationFailureCause`); each in its own file. A helper that needs a read-model from `Services/` stays in `Services/` (`PostWire`).
- **Junction entities** — live with their primary entity's domain
- **Services** (`Services/*.cs`) — load, call the entity, save; cross-entity rules and orchestration
- **Handlers** (`Handlers/<Scope>/*.cs`) — HTTP request handlers
- **Endpoints** (`Endpoints/*.cs`) — route mappings per scope (anonymous/staff/tenant)
- **Permissions** (`Permissions/*.cs`) — permission constants/objects for seeding + route enforcement
- **Audit actions** (`Audit/<Module>AuditActions.cs`) — the audit actions the module writes: a static class marked `[AuditActionsDeclaration]`, nested classes following the stored value (`tenant.role.created` is `RoleAuditActions.Tenant.Role.Created`). `AuditActionsRegistry` discovers every marked class, so a new action is one constant in its module and needs no other registration. A shared event is declared once, by the module that owns it; other modules reference that declaration. Stored values never change (a spec freezes the full list)

## Module Examples

- `Modules/Auth/` — session + auth flows
- `Modules/Users/` — users + accounts (including staff-user management)
- `Modules/Invitations/` — invitations and their roles
- `Infrastructure/Messaging/Email/` — technical capability used by multiple domains

## Junction Entity Placement Rule

**IMPORTANT:** Junction entities (many-to-many relationship tables) should live with their **primary entity**.

Examples:

- `UserAccountRole` → lives in `Users/` (primary: UserAccount)
- `RolePermission` → lives in `Roles/` (primary: Role)
- `InvitationRole` → lives in `Invitations/` (primary: Invitation)

## Junction Entity Key Rule

Pure junction entities represent current membership between two existing rows. Their
identity is the foreign-key pair itself, so they must use a composite primary key made
from those foreign-key columns.

Required pattern:

- Do **not** inherit `BaseAttributes` or `BaseAttributesNoKey`.
- Do **not** add a surrogate `id` column.
- Do **not** add `is_deleted` or `deleted_at` columns.
- Keep `created_at`/`updated_at` manually when timestamps are useful for sorting,
  auditing context, or consistency with other junction entities.
- Configure the composite key explicitly in `AppDbContext` with
  `entity.HasKey(e => new { e.LeftForeignKeyId, e.RightForeignKeyId });`.
- Treat row existence as the active assignment state. Unassignment/revocation should
  hard-delete the junction row; historical assignment data belongs in `AuditLog`.

Examples:

- `InvitationRole`: `PRIMARY KEY (invitation_id, role_id)`
- `UserAccountRole`: `PRIMARY KEY (user_account_id, role_id)`
- `RolePermission`: `PRIMARY KEY (role_id, permission_key)`

The `InvitationId`, `RoleId`, `UserAccountId`, and `PermissionKey` properties are
foreign-key values and composite-key parts. They are required; they are not surrogate
row identifiers like a standalone `id` column.

## Infrastructure Services Placement Rules

**Infrastructure folder** (`Infrastructure/`): Technical/architectural services that provide capabilities TO domain modules

- Example: `EmailService` → `Infrastructure/Messaging/Email/` (sends emails FOR auth, invitations, etc.)
- Example: `SmsService` → `Infrastructure/Messaging/Sms/` (sends SMS FOR 2FA, notifications, etc.)
- Example: `FileStorageService` → `Infrastructure/Storage/` (stores files FOR users, products, etc.)

**Domain modules**: Business logic services specific to that domain

- Example: `PasswordService` → `Auth/` (password hashing/validation)
- Example: `UserService` → `Users/` (user business logic)
- Example: `InvitationService` → `Invitations/` (invitation business logic)

**Pure utilities**: Stateless helpers without dependencies → `Lib/`

## Domain Service Split Rules

- A rule about one entity lives on the entity ([`domain-model.md`](domain-model.md)); services own database access, cross-entity rules, transactions, and concurrency invariants (load, call the entity, save).
- Handlers orchestrate HTTP concerns only; do not inject or use `AppDbContext` in handlers.
- Services must not depend on other domain/application services. Inject `AppDbContext` and
  infrastructure dependencies directly instead.
- Split services by cohesive business capability, not one service per handler.
- Good names: `StaffUserLifecycleService`, `StaffUserRoleAssignmentService`,
  `TenantUserCompanyService`, `InvitationQueryService`.
- Bad names: `UserHelper`, `UserManager`, `UserService2`, `CommonService`,
  `SuspendStaffUserService`.

## Route Scopes (Staff/Tenant/Anonymous)

- Scope is determined by the route group in `apps/api/Program.cs` (e.g. `/staff/*`, `/tenant/*`, `/auth/*`).
- Keep scope-specific code in `Handlers/<Scope>/` and `Endpoints/*For<Scope>.cs`.
- Prefer scope-specific handler names when it prevents confusion (e.g. `FindStaffRoles` vs `FindTenantRoles`). If a handler is truly shared across scopes, put it in a neutral location and keep the name generic.

## Where to Put New Code

- **Any new domain work** → `apps/api/Modules/<Domain>/...` (domain-first)
- **Scope-specific endpoints/handlers** → `Endpoints/*ForStaff.cs` / `Handlers/Staff/*` (same domain)
- **New infrastructure service?** → Add to `Infrastructure/`
  - Email/SMS → `Infrastructure/Messaging/`
  - File storage → `Infrastructure/Storage/`
  - Caching → `Infrastructure/Caching/`
- **Pure stateless helper** → `apps/api/Lib/`

## Architecture Docs Policy (Single Source of Truth)

**CRITICAL:** `AGENTS.md` and its referenced guide files under `docs/guides/` are the single source of truth for **Vertical Slice Architecture** and **API folder/module structure** rules.

- Other docs may describe feature-specific plans, but must not introduce competing folder structure rules.
- If another doc needs to mention architecture, it should link to the relevant `AGENTS.md` section or guide file instead of redefining conventions.

## Module Naming (Repo-Wide)

**Goal:** A single, obvious location for a domain, without suffixes.

- **Domain module:** `apps/api/Modules/<Domain>/` (preferred)
  - Example: `Modules/Users/`, `Modules/Invitations/`, `Modules/Auth/`
- **Inside the domain**, scope/actor is expressed by folder + endpoint group:
  - `Handlers/Anonymous|Staff|Tenant/`
  - `...EndpointsAnonymous` / `...EndpointsForStaff` / `...EndpointsForTenant`

**Naming rules:**

- Prefer **plural** domain folder names (`Users`, `Invitations`, `Permissions`, `Tenants`).
- File namespaces must match folders (analyzers enforce `IDE0130`).
- Remove unused `using`s (`IDE0005` is treated as error).
- Avoid `*AsStaff/*AsTenant` naming in new code. Those legacy modules exist only during migration and should shrink over time.

## Slice Boundaries (When to Split vs Share)

Split by **domain** first, then by **route scope** inside the domain (staff/tenant/anonymous).

Create **separate scope handlers/endpoints** when any of these change:

- Route scope / actor (Staff vs Tenant vs Project user)
- Authorization middleware / security boundary
- Route prefix (`/staff/*` vs `/tenant/*`)
- Business rules/workflows diverge meaningfully

Keep one implementation (and parameterize) when differences are only:

- Data attributes or filter parameters (e.g., `RoleScope`, status/type/category enums)
- Same auth middleware, same route group, same business context

## Permission Enforcement Patterns

Prefer enforcing permissions at the **route level** (before database access).

- **Pattern 1 (Recommended): Scope in route + `.WithPermission()`**
  - Use when the scope can be derived from the route (e.g., `/staff/roles/staff/{id}` vs `/staff/roles/tenants/{tenantId}`).
  - Benefits: permission checked before DB query, clearer API design, avoids wasted queries.
- **Pattern 2 (Fallback): Dynamic permission check after loading entity**
  - Avoid if possible. Use only when scope cannot be determined from the route and you cannot change the route shape.
  - Cost: requires loading the entity first; wastes a DB query if unauthorized; permission is no longer encoded by the route.

## Vertical Slice Design Principles (Detailed)

This is the canonical reference (replaces the old `docs/vertical-slice-design-principles.md`).

### Separate actors, same domain (default)

When Staff and Tenant both touch the same domain, keep **one domain module** and split by actor inside it:

```
apps/api/Modules/Roles/
├── Entities/
├── Services/
├── Endpoints/
│   ├── RoleEndpointsForStaff.cs
│   └── RoleEndpointsForTenant.cs
└── Handlers/
    ├── Staff/
    └── Tenant/
```

Split by actor when:

- Different auth middleware / pipeline (staff vs tenant)
- Different security boundary (cross-tenant admin vs single-tenant access)
- Different permission namespaces (e.g., `staff.role.*` vs `tenant.role.*`)

### Share handlers when business rules match

Prefer a **single handler** when the operation is the same and only the permission differs.

Example: one handler, mapped twice:

```
apps/api/Modules/Roles/
├── Handlers/
│   └── Common/
│       └── UpdateRole.cs
└── Endpoints/
    ├── RoleEndpointsForStaff.cs   # PUT /staff/roles/{id} + WithPermission(A)
    └── RoleEndpointsForTenant.cs  # PUT /tenant/roles/{id} + WithPermission(B)
```

If _scope/target_ differs (staff role vs tenant role vs project role), prefer explicit handler names (e.g., `UpdateTenantRole`) to avoid hidden branching and to make intent obvious in search results.

Indicators you should keep one handler:

- Same actor (all operations performed by Staff, or all by Tenant)
- Same middleware + same route group
- Operations are identical except for filtering (e.g., `RoleScope`, `Status`)
- Service logic can be parameterized by an enum/discriminator

### Permission Enforcement (More Detail)

**Default rule:** enforce permissions **before** doing database work.

**Pattern 1 (Preferred): scope in route + `.WithPermission()`**

- Use when scope can be derived from the route shape.
- Benefits: permission checked before DB query; API intent is explicit; avoids wasted queries.

Example route shapes (entity-centric, symmetric):

```
GET    /staff/roles/staff                     # list staff roles
GET    /staff/roles/staff/{roleId}         # get staff role
POST   /staff/roles/staff                     # create staff role
PUT    /staff/roles/staff/{roleId}         # update staff role
DELETE /staff/roles/staff/{roleId}         # delete staff role

GET    /staff/roles/tenants                   # list tenant roles
GET    /staff/roles/tenants/{tenantId}        # get tenant roles for tenant
POST   /staff/roles/tenants/{tenantId}        # create tenant role for tenant
PUT    /staff/roles/tenants/{tenantId}        # update tenant role for tenant
DELETE /staff/roles/tenants/{tenantId}        # delete tenant role for tenant
```

Permission naming guidance (stable + predictable):

```
staff.role.list_for_staff
staff.role.get_for_tenant
staff.role.update_for_project
```

**Pattern 2 (Fallback): dynamic permission check after loading entity**

- Avoid if possible. Use only when scope cannot be determined from the route and you cannot change the route shape.
- Cost: requires loading the entity first; wastes a DB query if unauthorized; permission is no longer encoded by the route.

### Decision Tree (Quick)

```
Is the operation performed by different actors (Staff vs Tenant)?
|
|-- YES -> Keep same domain module, split by actor folders + endpoints
|
`-- NO  -> Is the difference just a data attribute/scope filter?
          |
          |-- YES -> Keep one handler/service; parameterize by enum/discriminator
          |         |
          |         `-- Prefer Pattern 1: scope in route + .WithPermission()
          |             (Only use Pattern 2 if scope cannot be in the route)
          |
          `-- NO  -> If business rules diverge, split handlers/services inside the domain
```
