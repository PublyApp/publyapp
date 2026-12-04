FROM mcr.microsoft.com/dotnet/sdk:11.0@sha256:df45bb838cf806ad4436aac1bf2246187824dd6b87c7c6d08b35238a33a57112 AS build

WORKDIR /src

# Cache order: everything the restore reads (project metadata, central package versions,
# the tool manifest and each per-project Directory.Build.props that chooses the .artifacts
# output root) is copied first, sources second. Editing a .cs file then invalidates only
# the source copy and the publish, not the tool/package restore.
COPY global.json Directory.Build.props Directory.Build.targets Directory.Packages.props ./
COPY .config ./.config
COPY apps/api/Directory.Build.props apps/api/PublyApp.Api.csproj ./apps/api/
COPY packages/lint-cs/Directory.Build.props packages/lint-cs/PublyApp.Analyzers.csproj ./packages/lint-cs/
COPY packages/scripts-cs/Directory.Build.props packages/scripts-cs/PublyApp.Scripts.csproj ./packages/scripts-cs/

RUN dotnet tool restore
# Restore the exact graph/RID the publish below uses; `dotnet publish --no-restore` reuses it.
RUN dotnet restore apps/api/PublyApp.Api.csproj -p:Configuration=Release -p:SelfContained=false --runtime linux-x64

COPY apps/api ./apps/api
COPY packages/lint-cs ./packages/lint-cs
COPY packages/scripts-cs ./packages/scripts-cs
COPY packages/shared-ts/src/lib/i18n/json/response-message.en.json ./packages/shared-ts/src/lib/i18n/json/response-message.en.json
COPY packages/shared-ts/src/lib/role-style/tenant-role-icons.json ./packages/shared-ts/src/lib/role-style/tenant-role-icons.json

# Build-time configuration for the publish-time app boot (translation-key generation and
# OpenAPI document generation). Dummy values, never secrets. Declared once here; the
# `migrations` stage inherits it (FROM build) and the published image never does.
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

# RID-specific, framework-dependent publish: the aspnet base carries the runtime, and a
# RID-less publish ships every platform's native assets (~450 MB, mostly Windows .pdb).
RUN cd apps/api \
	&& dotnet publish -c Release -o /publish \
		--runtime linux-x64 \
		--self-contained false \
		--no-restore \
		-p:DebugType=None \
		-p:DebugSymbols=false

FROM build AS migrations
WORKDIR /src/apps/api

# Build-time configuration is inherited from `build` (single ENV block above).
RUN dotnet tool run dotnet-ef migrations bundle --configuration Release --verbose --output /publish/efbundle

FROM mcr.microsoft.com/dotnet/aspnet:11.0@sha256:529e320c926237e4e65460db697c580d8f83c0c573bb340e6846a7e8d46cb8bf AS migrate
LABEL org.opencontainers.image.source="https://github.com/PublyApp/publyapp"
LABEL org.opencontainers.image.description="PublyApp API migrator"

WORKDIR /app

RUN set -eu; \
	for attempt in 1 2 3; do \
		if apt-get update \
			&& apt-get install -y --no-install-recommends libgssapi-krb5-2; then \
			rm -rf /var/lib/apt/lists/*; \
			break; \
		fi; \
		rm -rf /var/lib/apt/lists/*; \
		if [ "$attempt" -eq 3 ]; then \
			exit 1; \
		fi; \
		sleep 5; \
	done

COPY --from=migrations /publish/efbundle /app/efbundle

# The migrator has no reason to be root: efbundle is built executable (mode 0755) and
# only reads its env at run time. The app configures its file log sinks under
# .artifacts for every role, so pre-create it for the non-root user (same as runtime).
RUN mkdir -p .artifacts && chown -R $APP_UID:$APP_UID .artifacts
USER $APP_UID
RUN test -x /app/efbundle

ENTRYPOINT ["./efbundle"]

FROM mcr.microsoft.com/dotnet/aspnet:11.0@sha256:529e320c926237e4e65460db697c580d8f83c0c573bb340e6846a7e8d46cb8bf AS runtime
LABEL org.opencontainers.image.source="https://github.com/PublyApp/publyapp"
LABEL org.opencontainers.image.description="PublyApp API runtime"

WORKDIR /app

RUN set -eu; \
	for attempt in 1 2 3; do \
		if apt-get update \
			&& apt-get install -y --no-install-recommends libgssapi-krb5-2 wget; then \
			rm -rf /var/lib/apt/lists/*; \
			break; \
		fi; \
		rm -rf /var/lib/apt/lists/*; \
		if [ "$attempt" -eq 3 ]; then \
			exit 1; \
		fi; \
		sleep 5; \
	done

COPY --from=build /publish ./

# FILE_STORAGE_ROOT defaults to ".artifacts/storage" (relative to CWD, same
# convention as the Serilog file sink's ".artifacts/logs"). /app is root-owned
# after COPY, so the non-root $APP_UID below cannot create it at runtime —
# pre-create and chown it here. In production, mount a persistent volume at
# this same path (or point FILE_STORAGE_ROOT at the mount) so uploads survive
# container replacement.
RUN mkdir -p .artifacts/storage && chown -R $APP_UID:$APP_UID .artifacts

EXPOSE 5000
ENV ASPNETCORE_URLS=http://+:5000

USER $APP_UID

ENTRYPOINT ["dotnet", "PublyApp.Api.dll"]
