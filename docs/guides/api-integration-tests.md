# API Integration Tests Guide

How to run, write, and debug integration tests for the PublyApp API.

---

## Prerequisites

### 1. Docker

Testcontainers requires a Docker-compatible runtime. Install **one** of:

| Runtime             | Platform                | Install                                                                               |
| ------------------- | ----------------------- | ------------------------------------------------------------------------------------- |
| **Docker Desktop**  | Windows / macOS         | [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) |
| **Docker Engine**   | Linux                   | `sudo apt install docker.io` (or distro equivalent)                                   |
| **Rancher Desktop** | Windows / macOS / Linux | [rancherdesktop.io](https://rancherdesktop.io/)                                       |
| **Podman**          | Linux / macOS           | [podman.io](https://podman.io/) (needs Testcontainers config)                         |

**Verify Docker is running:**

```bash
docker info
```

If this fails, start Docker Desktop (or your chosen runtime) and try again.

> **Windows users:** Docker Desktop must be running before you execute tests. WSL2 backend is recommended.

### 2. .NET 11 SDK

The test project targets `net11.0`. Verify:

```bash
dotnet --version
# Should show 10.x.x
```

### 3. No Database Required

You do **not** need a local PostgreSQL install. Testcontainers spins up a fresh Postgres 18 container automatically.

---

## Running the Tests

### Quick Start

```bash
# From the repository root:
make test-api
```

This runs:

```bash
cd apps/api && dotnet test Tests/PublyApp.Api.Tests.csproj -c Test
```

### First Run

The first run will be slower because:

1. Docker pulls the `postgres:18-alpine` image (~80MB)
2. The template database is created (migrations + seeding)

Subsequent runs reuse the cached Docker image.

### Reusing the template database locally

`just test-api` (and every local recipe) exports `PUBLYAPP_TEST_REUSE_DB=1`.
With it, the fixture keeps one long-lived Postgres container per clone and
caches the migrated + seeded template database under a name derived from a
fingerprint of `apps/api/Migrations/**`, the seeders, `Lib/Testing/**`, the
permission definitions those seeders read (`Lib/AppPermissions.cs`,
`Modules/**/Permissions/**`, `Modules/Roles/Entities/SystemRoleNames.cs`) and
the package/build files that pin EF Core and Npgsql. A warm run skips
migrations and seeding and clones the cached template directly; touching any
of those inputs selects a new name and rebuilds the template from scratch. The
fixture logs `[test-db] template cache HIT|MISS ...` on stderr and in
`apps/api/.artifacts/logs/test-db.log`.

CI keeps the disposable Testcontainers container: reuse is disabled whenever
`CI` or `GITHUB_ACTIONS` is set, whatever the variable says. For a bare
`dotnet test --filter` outside `just`, export the variable yourself:

```bash
cd apps/api && PUBLYAPP_TEST_REUSE_DB=1 dotnet test Tests/PublyApp.Api.Tests.csproj -c Test --filter "FullyQualifiedName~PasswordLoginSpec"
```

Remove the reusable containers (and their anonymous volumes) with:

```bash
just test-db-down
```

### Test database timing and tuning

At test-process exit the fixtures print one line with the measured costs:

```
[test-db] timings classes=42 clone=3400ms/44 (77ms each) host=41000ms/42 (976ms each) drop=2600ms/42 (62ms each) total=47000ms
```

The throwaway Testcontainers container (CI, or a bare `dotnet test`) runs from
tmpfs with `fsync`, `synchronous_commit` and `full_page_writes` off, autovacuum
off and `initdb --nosync`; the long-lived reused container keeps its volume so
the cached template survives between runs. Because the throwaway container is
destroyed with the test process, its per-class `DROP DATABASE` is skipped; the
reused local container still drops each clone, so clones never accumulate
across runs.

### Expected Output

```
Starting test execution, please wait...
A total of 7 test(s) in 1 test sources...

Passed!  - Failed:     0, Passed:     7, Skipped:     0, Total:     7
```

### Verbose Output

```bash
cd apps/api && dotnet test Tests/PublyApp.Api.Tests.csproj -c Test -v normal
```

### Running a Single Test Class

```bash
cd apps/api && dotnet test Tests/PublyApp.Api.Tests.csproj -c Test --filter "FullyQualifiedName~PasswordLoginSpec"
```

### Running a Single Test Method

```bash
cd apps/api && dotnet test Tests/PublyApp.Api.Tests.csproj -c Test --filter "ItShouldReturnSessionTokenWithValidCredentials"
```

---

## How It Works

### Architecture

```
xUnit Test Runner
│
├── PostgresContainerFixture (static singleton, once per process)
│   ├── Starts Postgres 18 container via Testcontainers
│   ├── Creates template database (migrations + seeding)
│   ├── Shared across ALL test classes via GetSharedAsync()
│   └── No xUnit collection — test classes run in parallel
│
├── ApiFixture (once per test class)
│   ├── Clones template DB → unique test database
│   ├── Creates ApiFactory (WebApplicationFactory)
│   ├── Creates HttpClient wired to test server
│   └── Drops test DB on dispose
│
└── Test Classes (run in parallel)
    ├── HealthSpec                → own DB clone
    ├── PasswordLoginSpec         → own DB clone
    └── FindStaffPermissionsSpec  → own DB clone
```

### Key Design Decisions

1. **Real PostgreSQL** (not in-memory) — catches actual DB behavior (uuidv7, JSONB, query filters)
2. **Template DB cloning** — seed once, clone per test class (~20-100ms per clone)
3. **Parallel test classes** — each class gets its own DB clone, no `[Collection]` attribute (which would serialize), up to 4 threads
4. **Real auth flow** — tests use the actual `/auth/login` endpoint with seeded users
5. **Per-request headers** — no shared `DefaultRequestHeaders`, preventing cross-test contamination

### How Environment Configuration Works

Tests need the same environment variables as the real API (database URL, header names, token lengths, etc.). Instead of duplicating all ~17 values, `TestEnvironment.cs` loads `.env.development` as a baseline and overrides only what differs:

```
TestEnvironment.InitializeOnce(postgresConnectionString)
│
├─ 1. Set ASPNETCORE_ENVIRONMENT=Testing
│     (prevents AppEnvironment from loading .env.development again)
│
├─ 2. Load .env.development via DotNetEnv
│     (provides APP_NAME, headers, token lengths, email settings, etc.)
│
├─ 3. Override 5 vars that differ from development:
│     ├─ POSTGRES_CONNECTION_STRING → Testcontainer connection
│     ├─ FRONT_URL → http://localhost (no port)
│     ├─ RESEND_API_KEY → "test" (fake)
│     ├─ STAFF_OWNER_EMAIL → owner@example.com
│     └─ STAFF_OWNER_BOOTSTRAP_CODE → test-bootstrap-code
│
└─ 4. Call AppEnvironment.Initialize()
      (validates all vars, creates the singleton)
```

This means `.env.development` is the single source of truth for shared config. If you add a new required env var to `AppEnvironment`, just add it to `.env.development` — tests will pick it up automatically.

### Seeded Test Data

Tests use data from the EF Core seeders. The seed values have a two-layer structure:

```
SeedConstants (Data/Seeding/SeedConstants.cs)
│  Single source of truth for ALL seed data
│  Used by production seeders at runtime
│
└─► TestConstants (Lib/Testing/Fixtures/TestConstants.cs)
    Convenience facade for test code
    Delegates to SeedConstants (const = compile-time resolution)
    Also defines test-only headers (X-Session-Token, X-PublyApp-TenantId)
```

Key credentials:

| User        | Email                     | Password             | Scope  |
| ----------- | ------------------------- | -------------------- | ------ |
| Staff Admin | `staff-admin@example.com` | `ChangeMe123!@3#lol` | Staff  |
| Staff User  | `staff-user@example.com`  | `ChangeMe123!@3#lol` | Staff  |
| Acme Admin  | `admin-acme@example.com`  | `ChangeMe123!@3#lol` | Tenant |
| Acme User   | `user-acme@example.com`   | `ChangeMe123!@3#lol` | Tenant |

If you need to change seed data, update `SeedConstants.cs` — seeders and `TestConstants` both reference it.

### DI Overrides (ApiFactory)

`ApiFactory` extends `WebApplicationFactory<Program>` and overrides two DI registrations:

1. **DbContext connection string** — points to the per-class test database (cloned from template), not the admin/template DB
2. **IEmailSender** — replaced with `FakeEmailSender` (captures sent emails in memory instead of calling Resend API)

It also removes worker-role hosted services from the integration host. Specs exercise
background processors explicitly through their public methods so a live loop cannot race
the per-class database or carry work across test methods. Everything else (middleware,
auth, routing, services) runs exactly as in production.

### Fixture Lifecycle and Mutable Test State

`ApiFixture` is created once per test class when injected via `IClassFixture<ApiFixture>`,
not once per test method. The database, `ApiFactory`, and singleton test doubles such as
`FakeEmailSender` therefore persist across every method in that class — a test method that
asserts on the complete state of a shared singleton fake (e.g. "the queue contains exactly
these emails") depends on what every other method in the class did to that same instance,
including methods added later by someone who doesn't know this fixture is shared.

**Ownership, not resetting, is what makes a test independent of run order.** A shared fake
that everyone diligently resets stays correct only as long as every future author
remembers to reset it; a fake nothing else can reach cannot be contaminated by
construction. Prefer ownership:

- If a test needs to observe complete/exact state on a fake like `FakeEmailSender` (send
  counts, exact recipient sets), give it a fixture instance nothing else can write to.
  Don't take `ApiFixture` through `IClassFixture<ApiFixture>` in that spec class — instead
  implement `IAsyncLifetime` directly on the spec class and construct
  `private readonly ApiFixture _Fixture = new();`, calling `this._Fixture.InitializeAsync()` /
  `this._Fixture.DisposeAsync()` from the class's own `InitializeAsync`/`DisposeAsync`. xUnit
  instantiates a test class fresh per test method, so this gives every method — present or
  future — its own database and its own singleton fakes, with nothing to reset. See
  `CreateTenantAsStaffEmailSpec` and `EmailJobHandlersDispatchSpec` for the pattern.
- Reserve `IClassFixture<ApiFixture>` (one database/factory shared across the class's
  methods) for specs that don't assert on a shared mutable fake's complete state — most
  handler specs, which only assert on their own durable DB rows by id/email, fall here.
- Do not enable hosted worker loops in `ApiFactory`. A background operation racing the
  shared test DB or a shared fake would defeat ownership just as badly as sharing the
  fixture across methods.
- Drive asynchronous infrastructure explicitly and await it in the test that owns the
  assertion. Select only that test's durable rows before invoking a dispatcher directly.
- Test classes remain isolated from one another through separate `ApiFixture` instances
  and database clones; no suite-wide collection serialization is needed. The per-method
  ownership pattern above simply extends that same isolation down to the method level for
  the specs that need it.

### Why FakeEmailSender Lives in Testing/Fakes/

`FakeEmailSender` is in `Lib/Testing/Fakes/` rather than alongside `ResendEmailAdapter` in `Infrastructure/Messaging/Email/` because of how the build system works:

- `PublyApp.Api.csproj` **excludes** `Lib/Testing/**/*.cs` from production builds
- The test project **includes** them via `<Compile Include>`
- If `FakeEmailSender` lived in `Infrastructure/`, it would compile into the **production binary**

All test doubles follow this pattern: they live in `Lib/Testing/Fakes/` so they're only compiled into the test assembly.

---

## Writing New Tests

### Step-by-Step

1. **Create the test file** next to the handler it tests:

```
apps/api/Modules/<Domain>/Handlers/<Scope>/
├── MyHandler.cs
└── MyHandler.Spec.cs   ← new file
```

2. **Use the correct namespace** (must match folder path — `IDE0130`):

```csharp
namespace PublyApp.Api.Modules.<Domain>.Handlers.<Scope>;
```

3. **Follow this template:**

```csharp
namespace PublyApp.Api.Modules.MyDomain.Handlers.Staff;

using System.Net;
using FluentAssertions;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using Xunit;

public sealed class MyHandlerSpec
  : IClassFixture<ApiFixture> {
  private readonly HttpClient _Http;
  private readonly TestAuthClient _AuthClient;

  public MyHandlerSpec(ApiFixture fixture) {
    this._Http = fixture.HttpClient;
    this._AuthClient = new TestAuthClient(this._Http);
  }

  [Fact]
  public async Task
  ItShouldReturnExpectedResultWhenValid() {
    // 1. Login (if endpoint requires auth)
    var token =
      await this._AuthClient.LoginAsStaffAdminAsync();

    // 2. Build request with per-request headers
    var request = new HttpRequestMessage(
      HttpMethod.Get,
      "/staff/my-endpoint/"
    ).WithSessionToken(token);

    // 3. Send and assert
    using var response =
      await this._Http.SendAsync(request);
    response.StatusCode.Should().Be(HttpStatusCode.OK);
  }
}
```

> **Do NOT use `[Collection("Database")]`.** Test classes run in parallel
> by default — each gets its own DB clone via `ApiFixture`. Adding an
> xUnit collection would serialize all test classes, defeating the
> parallel design.

### File Naming Convention

- **Spec files:** `*.Spec.cs`
- The `PublyApp.Api.csproj` excludes `**/*.Spec.cs` from production builds
- The test project includes them via `Compile Include`

### Test Method Naming (BDD)

Use the `ItShould{Expected}When{Scenario}` format:

- Always start with `ItShould`
- No underscores in method names
- Examples: `ItShouldReturnOkWithValidData`, `ItShouldReturnUnauthorizedWithoutAuth`

### Setting Auth Headers (Per-Request)

Always use `HttpRequestMessage` with extension methods — **never** use `DefaultRequestHeaders`:

```csharp
// Staff endpoint (session token only)
var request = new HttpRequestMessage(HttpMethod.Get, "/staff/users/")
  .WithSessionToken(token);

// Tenant endpoint (session token + tenant ID)
var request = new HttpRequestMessage(HttpMethod.Get, "/users/")
  .WithSessionToken(token)
  .WithTenantId(tenantGuid);
```

### Testing Email Sending

A spec that asserts on `FakeEmailSender`'s complete state owns its `ApiFixture` per test
method rather than sharing one via `IClassFixture<ApiFixture>` (see "Fixture Lifecycle and
Mutable Test State" above) — no `Clear()` needed, because nothing else can have written to
this method's fake:

```csharp
public sealed class InviteEmailSpec : IAsyncLifetime {
  private readonly ApiFixture _Fixture = new();

  public Task InitializeAsync() {
    return this._Fixture.InitializeAsync();
  }

  public Task DisposeAsync() {
    return this._Fixture.DisposeAsync();
  }

  [Fact]
  public async Task ItShouldSendEmailOnInvite() {
    var emailSender = this._Fixture.GetFakeEmailSender();

    // ... trigger endpoint that sends email ...
    // ... explicitly dispatch and await this test's durable email row ...

    emailSender.SentEmails.Should().HaveCount(1);
    emailSender.SentEmails.First().To
      .Should().Be("invited@example.com");
  }
}
```

### Coverage Matrix: Bulk-Action Endpoints

When testing a bulk endpoint (revoke many, delete many, etc.), aim for at
minimum these scenarios:

- Happy path with a small, valid array
- Empty array → `422` from the validator
- Duplicate IDs in the array (handler should de-dupe, not double-act)
- Over-limit array (size > `maxCount`) → `422`
- Items already in the terminal state (no-op success **or** failure,
  whichever the contract specifies — be explicit)
- Expired / inactive / soft-deleted items mixed in
- Auth rejections: tenant user hitting a staff endpoint → `403`;
  unauthenticated → `401`
- Audit-log assertion: one audit row per affected entity, with the
  expected actor, action key, and target IDs

### Coverage Matrix: Find Filter Validators

For Find endpoints with filter + cursor pagination, cover:

- Single filter value
- Multi-filter combination
- All-values / no-filter baseline
- Invalid filter token → `422`
- Duplicate filter values accepted (idempotent)
- Mixed-case filter values accepted (case-insensitive parsing)
- Invalid `sort_id` → `400`
- Invalid `cursor` → `400`
- Pagination + filter combined (cursor round-trip with the filter still
  applied)

### Testing Tenant-Scoped Endpoints

```csharp
[Fact]
public async Task ItShouldReturnDataForTenantEndpoint() {
  // Login as a tenant user
  var token = await this._AuthClient.LoginAsync(
    TestConstants.AcmeAdminEmail,
    TestConstants.SeedPassword
  );

  // Include both session token and tenant ID
  var request = new HttpRequestMessage(
    HttpMethod.Get, "/users/"
  )
    .WithSessionToken(token)
    .WithTenantId(acmeTenantId);

  var response = await this._Http.SendAsync(request);
  response.StatusCode.Should().Be(HttpStatusCode.OK);
}
```

---

## Troubleshooting

### "Cannot connect to the Docker daemon"

Docker is not running. Start Docker Desktop and wait for it to be ready.

### Tests hang on first run

The `postgres:18-alpine` image is being pulled. Check `docker pull postgres:18-alpine` progress.

### "database is being accessed by other users" on cleanup

This usually means pooled connections are lingering. The `DatabaseTemplateManager` already handles this by calling `NpgsqlConnection.ClearAllPools()` and terminating backends. If it persists, ensure `Pooling=false` is set on test DB connection strings.

### "Environment validation failed" at startup

`TestEnvironment.InitializeOnce()` sets required env vars, but if `AppEnvironment.Initialize()` runs before the test fixture, it may pick up your local `.env.development` values. This is normal — the test factory overrides the DbContext connection string regardless.

### Build fails with test code in API project

Ensure `PublyApp.Api.csproj` has these exclusions:

```xml
<Compile Remove="**/*.Spec.cs" />
<Compile Remove="Lib/Testing/**/*.cs" />
```

### Tests fail with 401/403 unexpectedly

Check that `SeedConstants.cs` matches the actual seeded data. Both seeders and `TestConstants` reference `SeedConstants` as the single source of truth. If seed data changes, update `SeedConstants.cs`.

### No autocompletion for `[Fact]`, `.Should()`, `FluentAssertions`, etc.

This is expected when editing `*.Spec.cs` files. The test files live physically under `apps/api/` (colocated with handlers), but they are **compiled by the test project** (`Tests/PublyApp.Api.Tests.csproj`), not the main API project. The main project explicitly excludes them:

```xml
<!-- PublyApp.Api.csproj -->
<Compile Remove="**/*.Spec.cs" />
<Compile Remove="Lib/Testing/**/*.cs" />
```

Your editor sees the file under `PublyApp.Api.csproj`'s directory and resolves it against that project, which has no reference to FluentAssertions, xunit, or any test packages. **The build and test runner work correctly** — this is only an editor/IntelliSense issue.

**Workarounds by editor:**

- **Visual Studio / Rider:** Navigate to test files through the `PublyApp.Api.Tests` project node in Solution Explorer (the files appear there via `Link`). Opening from the file system tree will use the wrong project context.
- **VS Code (C# Dev Kit):** Open the `.slnx` solution file so both projects are loaded. If the language server still picks the wrong project, check the status bar for a "Select Project" option.

---

## Project Structure

```
apps/api/
├── Data/
│   └── Seeding/
│       └── SeedConstants.cs              ← Single source of truth for seed data
├── Lib/
│   └── Testing/                          ← Test infrastructure (NO test cases here)
│       ├── Fixtures/                     ← Test environment setup
│       │   ├── ApiFixture.cs             ← Per-class fixture
│       │   ├── PostgresContainerFixture.cs ← Starts Postgres container (singleton)
│       │   ├── ApiFactory.cs         ← WebApplicationFactory override
│       │   ├── DatabaseTemplateManager.cs ← Template DB create/clone/drop
│       │   ├── TestEnvironment.cs        ← Loads .env.development + overrides
│       │   └── TestConstants.cs          ← Facade over SeedConstants + headers
│       ├── Helpers/                      ← Test utility methods
│       │   ├── TestAuthClient.cs         ← Login helper
│       │   ├── TenantTestHelper.cs       ← Tenant suspend/reactivate helpers
│       │   ├── SystemNoticeTestHelper.cs ← SystemNotice CRUD helpers
│       │   └── HttpRequestMessageExtensions.cs ← Header helpers
│       └── Fakes/                        ← Test doubles
│           └── FakeEmailSender.cs        ← Captures sent emails
├── Modules/
│   ├── Auth/Handlers/
│   │   ├── PassWordLogin.cs
│   │   └── PassWordLogin.Spec.cs         ← Colocated spec
│   ├── Permissions/Handlers/Staff/
│   │   ├── FindStaffPermissions.cs
│   │   └── FindStaffPermissions.Spec.cs
│   └── Health/
│       └── Health.Spec.cs
└── Tests/
    ├── PublyApp.Api.Tests.csproj       ← Test project
    └── AssemblyInfo.cs                       ← Parallel config
```

---

## Quick Reference

| Task                    | Command                                                               |
| ----------------------- | --------------------------------------------------------------------- |
| Run all tests           | `make test-api`                                                       |
| Run specific class      | `dotnet test ... --filter "FullyQualifiedName~ClassName"`             |
| Run specific method     | `dotnet test ... --filter "MethodName"`                               |
| Build test project only | `cd apps/api && dotnet build Tests/PublyApp.Api.Tests.csproj -c Test` |
| Pull Postgres image     | `docker pull postgres:18-alpine`                                      |

For the phase-1 upload-admission and budget-configuration matrix, run the storage,
handler-failure, and environment-security specs together:

```bash
dotnet test apps/api/Tests/PublyApp.Api.Tests.csproj -c Test --filter "FullyQualifiedName~PublyApp.Api.Infrastructure.Storage.UploadAdmissionServiceSpec|FullyQualifiedName~PublyApp.Api.Modules.Uploads.Handlers.Staff.CreateStaffUploadFailureSpec|FullyQualifiedName~PublyApp.Api.Lib.AppEnvironmentRateLimitSecuritySpec"
```

This covers reservation release after a failed write whose cleanup is confirmed by a
successful deletion, retention when cleanup cannot be confirmed, and absent/blank,
invalid, non-numeric, overflowing, and cross-budget configuration values.
