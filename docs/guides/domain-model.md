# Domain model guide (rich entities, thin slices)

> Standing rule for `apps/api`. Owner decision 2026-12-09, issue #2694. Terms: [`glossary.md`](glossary.md).
> It completes, and does not repeat, [`api-module-structure.md`](api-module-structure.md) (modules, slices),
> [`docs/conventions/solid.md`](../conventions/solid.md), [`design-patterns.md`](design-patterns.md) and
> [`ports-and-adapters.md`](ports-and-adapters.md) (side effects behind ports).

A rule about **one** entity lives **on that entity**. Handlers and services orchestrate; they do not decide.
Today only 11 of 59 entities carry a rule, and the copies drift (issue #2685 is one).

## 1. A rule about one entity is a method or a specification on the entity

Rule: if a condition reads only the fields of one entity (and the entities it navigates to, read-only), it becomes an instance
method (in-memory) or a static `Expression<Func<T, bool>>` specification (EF-translatable) on that entity.

- **Sign**: a `where` / `if` in a handler or service that combines 2+ fields of the same entity
  (`ua.Scope == … && ua.TenantId != null && !ua.IsDeleted`), or the same predicate in two files.
- **Before** (`Modules/Users/Services/TenantUserCompanyQueryService.cs`):
  ```csharp
  from ua in this._DbContext.UserAccount.AsNoTracking()
  where ua.UserId == u.Id && ua.Scope == AccountScope.Tenant
  ```
- **After** (model example, `Modules/Users/Entities/UserAccount.cs`; rollout is issue #2674):
  ```csharp
  public static Expression<Func<UserAccount, bool>> IsLiveTenantMembership { get; } =
      ua => ua.Scope == AccountScope.Tenant && ua.TenantId != null && ua.ProjectId == null && !ua.IsDeleted;
  // caller
  from ua in this._DbContext.UserAccount.AsNoTracking().Where(UserAccount.IsLiveTenantMembership)
  where ua.UserId == u.Id
  ```
  The swap is not a pure refactor: the old query lacks `!ua.IsDeleted`, tenant and project terms, the
  specification adds them (that is the intended fix of #2674).
  Done in [#2737](https://github.com/PublyApp/publyapp/issues/2737): the **usable account** rule is
  `UserAccount.IsUsable` (scope-free, composed at the call site with `IsLiveTenantMembership` or
  `ua.Scope == AccountScope.Staff`; `WhereUsableTenantMembership()` for the tenant case) with its in-memory twin
  `UserAccount.IsUsableFor(user)`, and the **usable tenant** rule is `Tenant.IsUsable`. Both are pinned by pure specs
  and guarded by `UsableRuleGuard`. Still inline, owned by [#2689](https://github.com/PublyApp/publyapp/issues/2689):
  `FullAccessRoleQueries` and `PermissionService`. Next in line: whatever #2689 leaves.
- Keep the in-memory and the query forms side by side and say so (`IsTenantAccount` ↔
  `IsLiveTenantMembership`). Parse/derive helpers belong there too (`UserAccount.GetTenantStatus`,
  `Invitation.GetEffectiveStatus`, `Session.IsImpersonationValid`).
- **When not to apply**: the condition spans two aggregates with their own rules (tenant **and**
  role **and** permission) — then it is a named query in the owning module (shape:
  `Modules/Roles/Services/FullAccessRoleQueries.cs`), still written once. A filter that is purely the
  request's input (`ua.UserId == userId`) stays at the call site.

## 2. Creating an entity in a valid state belongs to the entity

Rule: the entity's factory sets every invariant (ids, scope, token, expiry, initial status); callers pass
only what varies.

- **Sign**: the same 2-3 lines before a `Create…` call in several files.
- **Before**: `CryptoUtils.RandomString(INVITATION_TOKEN_LENGTH)` + `DateTime.UtcNow.AddDays(7)` before
  `Invitation.CreateStaffInvitationWithRoles(...)` or `CreateTenantInvitationWithRoles(...)`, written 5 times
  (`InvitationService` ×3, `StaffRoleAsStaffService`, `TenantAsStaffService`).
- **After** (target, design in issue #2692): `Invitation.IssueForStaff(email, roleIds, invitedBy, utcNow)` and
  `Invitation.IssueForTenant(...)` own the token and the 7-day expiry (the `Create…WithRoles` factories stay for
  tests that fix token and date). Other modules should not repeat the lines (a shared issuer service is planned in
  issue #2692; until it lands, call the `IssueFor…` factories). `UserAccount.CreateTenantAccount(userId, tenantId)` is the existing good shape.
- **When not to apply**: the value needs I/O (a sequence from the database, a call to a provider):
  the slice gets it and passes it in. Do not inject services into entities.

## 3. A slice = load, call the entity, save

Rule: the slice orchestrates and never decides. The handler parses the request, calls its module
service and maps the result to HTTP (no `DbContext` in handlers, AGENTS.md); the service loads, asks the
entity, saves. Neither holds a business `if` about one entity.

- **Sign**: a handler, endpoint or service with a condition on one entity's fields that is not input
  validation, a load/save step or result-to-HTTP mapping.
- **Before → After**: `AccountService` decided the usable-account rule inline in 9 queries
  (`!ua.IsDeleted && ua.Status != AccountStatus.Suspended && …`); since #2737 it only loads and calls
  `UserAccount.IsUsable` (rule 1). `SuspendStaffUser` is the good shape on the HTTP side: it calls
  `IStaffUserLifecycleService.SuspendStaffUserAsync` and maps `NotFound` / `AlreadySuspended` /
  `CannotSuspendLastAdmin` to `TypedProblems`.
- **Concurrency guard stays in the query**: a conditional `ExecuteUpdateAsync` whose `Where` checks the
  current status (0 rows updated = someone else changed it first, as in
  `StaffUserLifecycleService._ResolveSuspendStaffUserAfterNoRowsAsync`) stays in the service; it may reuse the
  entity's specification for its `Where`, but it is not replaced by a method on a tracked entity.
- **When not to apply**: FluentValidation of the request body and permission filters stay where
  they are (`api-module-structure.md`). Read-only list handlers with no rule need no entity call.

## 4. No EF Core attribute in an entity

Rule: `[Table]`, `[Column]`, `[Index]`, `[Key]`, `[ForeignKey]` and friends go in the `XxxConfiguration`
class next to the entity, never on the entity (issue #2690). The entity stays a plain C# class.

- **Sign**: `using System.ComponentModel.DataAnnotations.Schema;` or `[Index(` in `Modules/*/Entities/*.cs`
  (not `*Configuration.cs`).
- **Before** (`Modules/Users/Entities/UserAccount.cs`): `[Table("user_accounts")]`,
  `[Index(nameof(UserAccount.TenantId), nameof(UserAccount.Scope))]`, `[Column("status")]` on the class.
- **After** (`Modules/Users/Entities/UserAccountConfiguration.cs`, which already holds the check
  constraints and indexes): `builder.HasIndex(account => new { account.TenantId, account.Scope });`,
  `builder.ToTable("user_accounts")`, `builder.Property(x => x.Status).HasColumnName("status")`.
- **When not to apply**: `[JsonIgnore]` and other serializer attributes are not EF mapping; they stay
  until the entity stops being serialized. Do not migrate files you do not touch: #2690 does it in bulk.

## 5. Never a second copy of a rule

Rule: before writing a predicate or a status mapping, search for it; reuse or move the existing one.

- **Sign**: a new `!x.IsDeleted && x.Status != …` line; a new `switch` on a status enum; a new
  "effective status" helper. `TenantUserQueryService` maps the effective tenant-user status twice
  (`:199-216`, `:371-389`) while `UserAccount.GetTenantStatus` already exists. These are EF query filters, so the fix is a
  specification next to `GetTenantStatus` (query form ↔ in-memory form, rule 1), not a call to it.
- **How**: `codegraph_explore` on the rule's words, then `git grep` on the body shape
  (`git grep -n "Status != AccountStatus.Suspended" apps/api`). Two copies found → merge them in the PR.
- **When not to apply**: two rules that look alike but mean different things (suspended accounts
  still count for staff/tenant mutual exclusivity, `architecture-details.md`) get two **named** rules,
  not one shared predicate.

## 6. Test entity rules without Postgres

Rule: every rule moved onto an entity gets a pure `*.Spec.cs` next to the entity (no `ApiFixture`, no
container), as `Modules/Users/Entities/User.Spec.cs` already does.

- **Sign**: a new entity method with no `Entity.Spec.cs`, or a rule only covered through an HTTP spec.
- **Example**: a table test that compiles the specification:
  ```csharp
  var isLive = UserAccount.IsLiveTenantMembership.Compile();
  isLive(UserAccount.CreateStaffAccount(userId)).Should().BeFalse();
  isLive(UserAccount.CreateTenantAccount(userId, tenantId)).Should().BeTrue();
  ```
  These run in milliseconds and agents can run them locally; the HTTP spec keeps one case per wiring.
- **When not to apply**: EF translation itself (does the expression run on PostgreSQL?) and
  filtered unique indexes still need one integration spec.

## 7. What we do not do

- No `Domain` / `Application` / `Infrastructure` projects, no horizontal layers: modules + vertical slices
  stay (`api-module-structure.md`). Entities stay in `Modules/<Domain>/Entities/`.
- No repository over EF Core: services and handlers use `AppDbContext` directly; specifications are
  plain expressions on the entity, not a repository method.
- No services injected into entities, no domain events framework, no aggregate base class: add them only
  when a real problem asks (`docs/conventions/design-patterns.md`, YAGNI).

## Reviewer checklist

Each item below is **Medium**: it blocks the merge.

- [ ] A business rule about one entity is written in a handler, service or endpoint instead of the entity.
- [ ] A rule, predicate or status mapping already exists elsewhere and was copied, not reused.
- [ ] An EF Core mapping attribute was added to an entity (mapping lives in `XxxConfiguration`).
- [ ] A rule moved to or added on an entity has no pure `*.Spec.cs` test.
- [ ] A new layer project, repository or cross-module shortcut was introduced for "domain" reasons.
- [ ] A new domain word is used that is not in `glossary.md`, or an « Avoid » synonym is used (« Organization » / « organisation » on screen is fine: see the glossary).
