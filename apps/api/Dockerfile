FROM mcr.microsoft.com/dotnet/sdk:11.0@sha256:6a14ece77c00a311b43289dd63ba7ae5aec70242374648fb9c32e629a1434f7d AS sources

WORKDIR /src

# Cache order: everything the restore reads (project metadata, central package versions,
# the tool manifest and each per-project Directory.Build.props that chooses the .artifacts
# output root) is copied first, sources second. Editing a .cs file then invalidates only
# the source copy, the compile and the publish, not the tool/package restore.
COPY global.json Directory.Build.props Directory.Build.targets Directory.Packages.props ./
COPY .config ./.config
COPY apps/api/Directory.Build.props apps/api/PublyApp.Api.csproj ./apps/api/
COPY packages/lint-cs/Directory.Build.props packages/lint-cs/PublyApp.Analyzers.csproj ./packages/lint-cs/
COPY packages/scripts-cs/Directory.Build.props packages/scripts-cs/PublyApp.Scripts.csproj ./packages/scripts-cs/

RUN dotnet tool restore
# Restore the exact graph/RID the compile below uses; `dotnet build --no-restore` reuses it.
RUN dotnet restore apps/api/PublyApp.Api.csproj -p:Configuration=Release -p:SelfContained=false --runtime linux-x64

COPY apps/api ./apps/api
COPY packages/lint-cs ./packages/lint-cs
COPY packages/scripts-cs ./packages/scripts-cs
COPY packages/shared-ts/src/lib/i18n/json/response-message.en.json ./packages/shared-ts/src/lib/i18n/json/response-message.en.json
COPY packages/shared-ts/src/lib/i18n/json/common.en.json packages/shared-ts/src/lib/i18n/json/common.fr.json ./packages/shared-ts/src/lib/i18n/json/
COPY packages/shared-ts/src/lib/role-style/tenant-role-icons.json ./packages/shared-ts/src/lib/role-style/tenant-role-icons.json

# Build-time configuration for the `dotnet ef migrations bundle` step in the `migrations`
# stage below, which boots the app and calls AppEnvironment.Initialize() — the only stage
# that needs it (the `migrations` stage inherits it via FROM compiled, built FROM sources; the published image
# never does; OpenAPI generation and translation-key generation read no runtime config).
ENV ASPNETCORE_ENVIRONMENT=Production \
	DOTNET_ENVIRONMENT=Production \
	APP_ROLE=api \
	POSTGRES_CONNECTION_STRING="Host=localhost;Port=5432;Database=publyapp_build;Username=postgres;Password=password;" \
	FRONT_URL="http://localhost:5050" \
	RESEND_API_KEY="build-placeholder" \
	TRUSTED_PROXY_CIDRS="127.0.0.1/32,::1/128" \
	SOCIAL_ACCOUNTS_MASTER_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" \
	STAFF_OWNER_EMAIL="owner@publyapp.local" \
	STAFF_OWNER_BOOTSTRAP_CODE="build-placeholder" \
	APP_NAME="PublyApp" \
	DEFAULT_EMAIL_SENDER_EMAIL="support@publyapp.local" \
	DEFAULT_EMAIL_SENDER_NAME="PublyApp Support" \
	SESSION_TOKEN_HEADER_KEY="X-Session-Token" \
	TENANT_ID_HEADER_KEY="X-PublyApp-TenantId" \
	SESSION_EXPIRY_DAYS="7" \
	EMAIL_VERIFY_TOKEN_VALIDITY_DURATION="7" \
	PASSWORD_RESET_TOKEN_VALIDITY_DURATION="7" \
	PASSWORD_MIN_LENGTH="12" \
	EMAIL_VERIFY_TOKEN_LENGTH="25" \
	PASSWORD_RESET_TOKEN_LENGTH="25" \
	INVITATION_TOKEN_LENGTH="25"

# `build` (publish) and `migrations` (EF bundle) both start from `compiled` with --no-build,
# so EF no longer runs its own pre-build of the project (3 compiles down to 2). The bundle's
# generated project still compiles PublyApp.Api once more; that one is not shared yet.
# RID-specific, framework-dependent: the aspnet base carries the runtime, and a RID-less
# publish ships every platform's native assets (~450 MB, mostly Windows .pdb).
FROM sources AS compiled
RUN cd apps/api \
	&& dotnet build -c Release \
		--runtime linux-x64 \
		--self-contained false \
		--no-restore \
		-p:DebugType=None \
		-p:DebugSymbols=false

FROM compiled AS build
RUN cd apps/api \
	&& dotnet publish -c Release -o /publish \
		--runtime linux-x64 \
		--self-contained false \
		--no-build \
		-p:DebugType=None \
		-p:DebugSymbols=false

# The chiseled runtime and migrate stages have no shell, so the writable tree the
# non-root app needs at boot (.artifacts/logs, .artifacts/storage) is created here,
# in the build stage, and copied into those stages with its owner already set.
RUN mkdir -p /writable-artifacts/storage /writable-artifacts/logs

FROM compiled AS migrations
WORKDIR /src/apps/api

# Build-time configuration is inherited from `sources` through `compiled` (single ENV block above).
RUN dotnet tool run dotnet-ef migrations bundle --no-build --runtime linux-x64 --configuration Release --verbose --output /publish/efbundle

# Chiseled ASP.NET runtime: no shell, no package manager, no curl/wget, no ICU/tzdata in
# the plain variant. `-extra` is required, not optional: the app resolves IANA time zones
# (TimeZoneInfo.FindSystemTimeZoneById for tenant/publication scheduling), which the plain
# chiseled image cannot do (it sets DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=true and ships no
# /usr/share/zoneinfo). Npgsql's Kerberos support (libgssapi-krb5-2) is NOT installed and
# not needed: every connection string uses password auth, never Integrated Security.
FROM mcr.microsoft.com/dotnet/aspnet:11.0-resolute-chiseled-extra@sha256:62902a8f21a98ade71a906ba685357939da9c385528ca7b36a3708f04e676e7f AS migrate
LABEL org.opencontainers.image.source="https://github.com/PublyApp/publyapp"
LABEL org.opencontainers.image.description="PublyApp API migrator"

WORKDIR /app

# --chmod replaces the old `RUN test -x`: the bundle is executable in the image, and the
# chiseled stage could not run a shell to check it anyway.
COPY --from=migrations --chmod=0755 /publish/efbundle /app/efbundle

# The app configures its file log sinks under .artifacts for every role. The tree comes
# pre-owned by $APP_UID (built in the `build` stage) because this stage has no shell to
# mkdir/chown it.
COPY --from=build --chown=$APP_UID:$APP_UID /writable-artifacts /app/.artifacts

USER $APP_UID

ENTRYPOINT ["./efbundle"]

FROM mcr.microsoft.com/dotnet/aspnet:11.0-resolute-chiseled-extra@sha256:62902a8f21a98ade71a906ba685357939da9c385528ca7b36a3708f04e676e7f AS runtime
LABEL org.opencontainers.image.source="https://github.com/PublyApp/publyapp"
LABEL org.opencontainers.image.description="PublyApp API runtime"

WORKDIR /app

COPY --from=build /publish ./

# FILE_STORAGE_ROOT defaults to ".artifacts/storage" (relative to CWD, same
# convention as the Serilog file sink's ".artifacts/logs"). /app is root-owned
# after COPY, so the non-root $APP_UID below cannot create it at runtime —
# pre-create and chown it here, from the tree built in the `build` stage (the
# chiseled stage has no shell). In production, mount a persistent volume at
# this same path (or point FILE_STORAGE_ROOT at the mount) so uploads survive
# container replacement.
COPY --from=build --chown=$APP_UID:$APP_UID /writable-artifacts /app/.artifacts

EXPOSE 5000
ENV ASPNETCORE_URLS=http://+:5000

USER $APP_UID

ENTRYPOINT ["dotnet", "PublyApp.Api.dll"]
