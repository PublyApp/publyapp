using System.Globalization;
using System.Text;

using FluentValidation;

using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Health;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Modules.Aggregators.Adapters;
using PublyApp.Api.Modules.Aggregators.Adapters.Zernio;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Infrastructure;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Aggregators.Webhooks;
using PublyApp.Api.Modules.SocialAccounts.Adapters;
using PublyApp.Api.Modules.SocialAccounts.Infrastructure;
using PublyApp.Api.Modules.SocialAccounts.Providers.Bluesky;
using PublyApp.Api.Modules.SocialAccounts.Providers.Discord;
using PublyApp.Api.Modules.SocialAccounts.Providers.Mastodon;
using PublyApp.Api.Modules.SocialAccounts.Services;
using PublyApp.Api.Modules.Uploads;

using Resend;

namespace PublyApp.Api.Lib;

public static class ServiceRegistration {
	// The request's tenant from the header; the one place that rule lives (the test factory
	// calls it too). Staff routes are always unscoped here.
	public static Guid? GetCurrentTenantId(IHttpContextAccessor httpContextAccessor) {
		var httpContext = httpContextAccessor.HttpContext;
		if (httpContext is null) {
			return null;
		}

		// Staff routes never take their tenant from the header: they start unscoped, and
		// PermissionFilter scopes them from the {tenantId} route value after authorization.
		if (httpContext.Request.Path.StartsWithSegments(Routes.Routes.Staff.Root)) {
			return null;
		}

		var tenantIdHeader = httpContext.Request.Headers[AppEnvironment.Instance.TENANT_ID_HEADER_KEY]
			.FirstOrDefault();
		if (string.IsNullOrEmpty(tenantIdHeader)) {
			return null;
		}

		return Guid.TryParse(tenantIdHeader, out var tenantId) ? tenantId : null;
	}

	/// <summary>
	/// Registers Web/API surface services: ProblemDetails, OpenAPI, CORS, compression, etc.
	/// </summary>
	public static WebApplicationBuilder AddWebServices(this WebApplicationBuilder builder) {
		// Enable framework ProblemDetails services (RFC 7807)
		builder.Services.AddProblemDetails(options => {
			options.CustomizeProblemDetails = context => {
				context.ProblemDetails.Instance ??= context.HttpContext.Request.Path.Value;

				if (!context.ProblemDetails.Extensions.ContainsKey("traceId")) {
					context.ProblemDetails.Extensions["traceId"] = context.HttpContext.TraceIdentifier;
				}
			};
		});
		// A request whose JSON body omits a `required` member is rejected by the
		// request delegate BEFORE FluentValidation runs. RouteHandlerOptions'
		// default outside Development is ThrowOnBadRequest = false, which turns
		// that rejection into a silent, body-less 400 — nothing for the client to
		// render and no field name. Throw instead so the single global
		// CustomExceptionHandler answers it as RFC 7807 (422 + `errors`, #2261).
		builder.Services.Configure<Microsoft.AspNetCore.Routing.RouteHandlerOptions>(options => {
			options.ThrowOnBadRequest = true;
		});
		builder.Services.AddAnonymousAuthRateLimiting();

		// Add Response Compression
		builder.Services.AddResponseCompressionServices();

		// Add EndpointsApiExplorer and the shared OpenApi document registration
		builder.Services.AddEndpointsApiExplorer();
		builder.Services.AddAppOpenApi();

		// CORS configuration
		var env = AppEnvironment.Instance;
		builder.Services.AddCors(options => {
			options.AddDefaultPolicy(policy => {
				policy
					.WithOrigins(env.FRONT_URL)
					.AllowAnyMethod()
					.WithHeaders(
						"Content-Type",
						"Accept",
						env.SESSION_TOKEN_HEADER_KEY,
						env.TENANT_ID_HEADER_KEY
					)
					.WithExposedHeaders(
						env.SESSION_TOKEN_HEADER_KEY,
						"Retry-After"
					)
					.SetPreflightMaxAge(TimeSpan.FromMinutes(10));
			});
		});

		// Caps multipart form bodies (the upload endpoint) at a bound above
		// ConfiguredRequestSizeLimitMetadata's threshold on that endpoint (UPLOAD_MAX_BYTES + 8192).
		// Deliberately set higher, not equal: FormOptions' own limit is enforced by the
		// multipart reader during form binding and throws a 400 InvalidDataException,
		// which would otherwise race the endpoint-routing middleware's max-body-size check
		// (413, from that metadata) for a body sized right at the shared threshold —
		// ConfiguredRequestSizeLimitMetadata must be the one that trips first so oversize
		// uploads consistently get 413, not 400. This is purely defense-in-depth against
		// non-upload multipart abuse; the endpoint-level ConfiguredRequestSizeLimitMetadata
		// is the authoritative cap here.
		builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(options => {
			options.MultipartBodyLengthLimit =
				AppEnvironment.Instance.UPLOAD_MAX_BYTES + UploadLimits.FormOptionsHeadroomBytes;
		});

		return builder;
	}

	/// <summary>
	/// Registers Infrastructure services: DbContext, external SDK clients, email, etc.
	/// Targets IHostApplicationBuilder (design §3.2, F17) so BOTH host shapes — the
	/// api/all WebApplication and the worker Generic Host — share one infra composition.
	/// </summary>
	public static IHostApplicationBuilder AddInfraServices(this IHostApplicationBuilder builder) {
		// Shared DI prerequisite, deliberately NOT in AddWebServices (F17): the
		// AddDbContext tenant-resolution factory below requires IHttpContextAccessor, and
		// the worker Generic Host never calls AddWebServices. In the worker the accessor
		// simply yields a null HttpContext → tenant id resolves null — correct for
		// background execution.
		builder.Services.AddHttpContextAccessor();

		builder.Services.AddSingleton<IDatabaseMigrationReadiness, DatabaseMigrationReadiness>();
		builder.Services.AddSingleton<HealthCheckLogGate>();

		// The validated configuration is injected, not read through the static
		// Instance. Factory form: OpenAPI generation registers services before
		// AppEnvironment.Initialize() runs, and Instance throws until then.
		builder.Services.AddSingleton<AppEnvironment>(_ => AppEnvironment.Instance);
		builder.Services.AddHealthChecks()
			.AddCheck<DatabaseMigrationHealthCheck>(
				HealthCheckMessages.DatabaseMigrationRegistrationName,
				failureStatus: Microsoft.Extensions.Diagnostics.HealthChecks.HealthStatus.Unhealthy,
				tags: ["ready"]
			)
			.AddCheck<JobQueueDrainHealthCheck>(
				HealthCheckMessages.JobQueueDrainRegistrationName,
				// Deliberately NOT on the "ready" tag. Readiness gates ROUTING
				// (dokploy.yml probes /health/ready for the api service), and a
				// stalled job queue lives in the WORKER process — the api can
				// still serve every request while the worker is down. Tagging
				// the drain check "ready" turned a background publishing delay
				// into a TOTAL API OUTAGE: a due job past the stall threshold
				// flipped /health/ready to 503 and Traefik withheld ALL routing
				// to the api (issue #1716, review round 2). The check sits on
				// its own "drain" tag, surfaced at /health/drain, so an
				// operator or monitor can see the stall and its cause without
				// routing ever depending on it.
				failureStatus: Microsoft.Extensions.Diagnostics.HealthChecks.HealthStatus.Unhealthy,
				tags: ["drain"]
			);

		// Register scoped DbContext (for per-request instances)
		builder.Services.AddDbContext<AppDbContext>((serviceProvider, options) => {
			var httpContextAccessor = serviceProvider.GetRequiredService<IHttpContextAccessor>();
			var tenantId = ServiceRegistration.GetCurrentTenantId(httpContextAccessor);

			options.UseNpgsql(AppEnvironment.Instance.POSTGRES_CONNECTION_STRING);

			if (tenantId.HasValue) {
				options.UseTenantId(tenantId.Value);
			}
		}, ServiceLifetime.Scoped);

		// External SDK clients and adapters
		builder.Services.AddSingleton<IResend>((sp) => {
			return ResendClient.Create(AppEnvironment.Instance.RESEND_API_KEY);
		});
		// #2174: one session provider per network behind a routing seam, so the
		// publish job stays provider-blind.
		builder.Services.AddScoped<BlueskySessionAdapter>();
		builder.Services.AddScoped<MastodonSessionAdapter>();
		builder.Services.AddScoped<ISocialSessionProvider, RoutingSocialSessionAdapter>();
		builder.Services.AddScoped<MastodonOAuthService>();
		builder.Services.AddScoped<DiscordWebhookSessionAdapter>();
		builder.Services.AddScoped<DiscordWebhookClient>();
		builder.Services.AddScoped<DiscordWebhookConnectService>();
		// Aggregators (#2343): fixed host from code; the key rides in a header, so no
		// request/response log lines for this client.
		var aggregatorHttp = builder.Services
			.AddHttpClient(ZernioAggregatorAdapter.HttpClientName, client => {
				client.Timeout = TimeSpan.FromSeconds(30);
				client.MaxResponseContentBufferSize = 1024 * 1024;
			})
			.RemoveAllLoggers();
		// E2E seam: with PUBLISHING_FAKE_PROVIDER on a Development/Testing host the
		// aggregator answers from an in-process fake and never reaches the network.
		if (Modules.Publishing.Providers.Fakes.FakePublishingProviderEnabled.IsEnabled()) {
			aggregatorHttp.ConfigurePrimaryHttpMessageHandler(() => {
				var fake = new FakeAggregatorServer();
				fake.ValidKeys.Add(FakeAggregatorServer.E2eValidKey);
				// One healthy and one broken page, so the e2e screens can show both states.
				fake.Accounts.Add(new FakeAggregatorAccount("e2e-fb-healthy", "facebook", "E2E Healthy Page"));
				fake.Accounts.Add(new FakeAggregatorAccount("e2e-fb-broken", "facebook", "E2E Broken Page", Health: AggregatorAccountHealth.NeedsReconnection));
				return fake;
			});
		}
		// Aggregator adapters are STATELESS singletons (the scoped publisher above takes them).
		builder.Services.AddSingleton<IAggregatorAdapter, ZernioAggregatorAdapter>();
		builder.Services.AddScoped<AggregatorConnectionService>();
		builder.Services.AddScoped<AggregatorWebhookReceiver>();
		builder.Services.AddScoped<AggregatorWebhookRegistrar>();
		// The publish path's key seam (#2343), separate from the tenant CRUD service: a
		// worker reads/refuses one key without taking the drawer's actor surface.
		builder.Services.AddScoped<IAggregatorKeyStore, PostgresAggregatorKeyStoreAdapter>();
		builder.Services.AddSingleton<IEmailSender, ResendEmailAdapter>();
		// Business code depends on the domain email services; the job handlers also send
		// through the generic IEmailService. Everyone depends on interfaces only.
		builder.Services.AddSingleton<IEmailService, EmailService>();
		builder.Services.AddSingleton<IAuthEmailService, AuthEmailService>();
		builder.Services.AddSingleton<IStaffEmailService, StaffEmailService>();
		builder.Services.AddSingleton<ITenantEmailService, TenantEmailService>();
		builder.Services.AddSingleton<IFileStorage>(
			_ => new LocalDiskFileStorageAdapter(AppEnvironment.Instance.FILE_STORAGE_ROOT)
		);
		// Durable upload admission control (#807): SCOPED because it owns the
		// per-request AppDbContext transaction the reservation runs on. Budget
		// numbers are read from upload_budgets rows (seeded from env on first use),
		// not captured here — operators retune budgets without a redeploy.
		builder.Services.AddScoped<IUploadAdmissionService, UploadAdmissionService>();
		// Atomic reference-count transitions over upload_assets (#807 F5): SCOPED so
		// its ExecuteSqlAsync calls join the caller's ambient DbContext transaction.

		// Durable invitation email outbox — PRODUCER half only (design §3.2, C5/R2-6).
		// The signal is not a hosted service: it is the wake handle the invitation-writing
		// domain services ([Service]-registered, therefore resolved in EVERY role) inject
		// after committing outbox rows, so it stays in shared infra. The CONSUMER half
		// (InvitationEmailOutboxDispatcher, a BackgroundService and therefore a job hosted
		// service) is registered ONLY by JobsServiceRegistration.AddWorkerServices: shared
		// infra runs in the api role too, and registering it here made both deployed
		// containers double-claim invitation_email_outbox (D1 violation).
		builder.Services.AddSingleton<IInvitationEmailOutboxSignal, InvitationEmailOutboxSignal>();

		// Social account credential protection (C1-bis): key ring in Postgres, encrypted
		// with SOCIAL_ACCOUNTS_MASTER_KEY. No hosted service is added, so the
		// AppRoleCompositionSpec allowlist is unaffected.
		builder.Services
			.AddDataProtection()
			.SetApplicationName("publyapp-social-accounts")
			.PersistKeysToDbContext<AppDbContext>();
		// #2456: the key-ring repository must skip the master-key canary row (not XML).
		builder.Services.AddOptions<Microsoft.AspNetCore.DataProtection.KeyManagement.KeyManagementOptions>()
			.Configure<IServiceScopeFactory>((options, scopeFactory) => {
				options.XmlRepository = new Modules.SocialAccounts.Infrastructure.CanaryAwareKeyRingRepository(scopeFactory);
			});
		builder.Services.AddSingleton<Microsoft.AspNetCore.DataProtection.XmlEncryption.IXmlEncryptor, MasterKeyXmlEncryptor>();
		builder.Services.AddSingleton<Microsoft.AspNetCore.DataProtection.XmlEncryption.IXmlDecryptor, MasterKeyXmlDecryptor>();
		builder.Services.AddSingleton<ICredentialProtector, CredentialProtector>();
		builder.Services.AddScoped<SocialAccountService>();

		return builder;
	}

	/// <summary>
	/// Registers Application/business services from PublyApp.Api.Modules.*.Services.
	/// Targets IHostApplicationBuilder (design §3.2, F17): producers and domain services
	/// run in every role, including the worker Generic Host.
	/// </summary>
	public static IHostApplicationBuilder AddAppServices(
		this IHostApplicationBuilder builder,
		bool readDiManifestSetting = true
	) {
		// Validate [Service] attributed classes up front (fail-fast).
		var discoveredServices = ServiceRegistration.ValidateServiceAttributes();

		// Optional DI manifest logging (gated by config).
		// Important: do not build a temporary ServiceProvider here. We only capture the formatted manifest into DI;
		// the actual log write happens after builder.Build() via Program.cs so the configured logging pipeline is active.
		if (readDiManifestSetting && AppEnvironment.Instance.DI_MANIFEST_ENABLED) {
			var manifest = ServiceValidator.FormatManifest(discoveredServices);
			if (manifest is not null) {
				builder.Services.AddSingleton(new DiManifest(manifest));
			}
		}

		// Register FluentValidation (keep unchanged)
		builder.Services.AddValidatorsFromAssemblyContaining<Program>();

		// Register RequestAuthContext (unified auth + tenant context)
		builder.Services.AddScoped<IRequestAuthContext, RequestAuthContext>();

		// Social adapters (#2509): one publisher per network. The adapters only hold
		// IHttpClientFactory/ILogger, both singletons, so the singleton registrations
		// keep the lifetimes the publish providers already had.
		BlueskySocialAdapter.RegisterHttpClient(builder.Services);
		// The publish half of Bluesky keeps its own named client (#2509 review): the
		// PDS session client above pins a base address and no timeout, the publish
		// client deliberately has neither. The timeout is HttpClient's default made
		// explicit, so the registration is real for a future handler/proxy.
		builder.Services.AddHttpClient(
			BlueskySocialAdapter.HttpClientName,
			client => client.Timeout = TimeSpan.FromSeconds(100)
		);
		// Mastodon talks to user-entered hosts: every connection goes through the
		// SSRF-guarded handler (public addresses only, no redirects).
		builder.Services
			.AddHttpClient(MastodonHostGuard.HttpClientName, client => {
				client.Timeout = TimeSpan.FromSeconds(60);
				client.MaxResponseContentBufferSize = 4 * 1024 * 1024;
			})
			.ConfigurePrimaryHttpMessageHandler(() => MastodonHostGuard.CreateHandler());
		// Discord webhooks: the URL is validated against a host allowlist, and the
		// same guarded handler still refuses non-public addresses and redirects.
		builder.Services
			.AddHttpClient(DiscordWebhookClient.HttpClientName, client => {
				client.Timeout = TimeSpan.FromSeconds(60);
				client.MaxResponseContentBufferSize = 1024 * 1024;
			})
			// The webhook token is in the URL path: no request/response log lines for it.
			.RemoveAllLoggers()
			.ConfigurePrimaryHttpMessageHandler(() => MastodonHostGuard.CreateHandler());
		builder.Services.AddSocialAdapter<MastodonSocialAdapter>();
		builder.Services.AddSocialAdapter<BlueskySocialAdapter>();
		builder.Services.AddSocialAdapter<DiscordWebhookSocialAdapter>();
		// Facebook and Instagram have no native integration yet: the registry does not serve them
		// and SocialPublishService refuses them at lookup (#2739). An aggregated write skips the
		// table: SocialPublishService routes it to the aggregator publisher (#2343).
		// Scoped: it reads the key through the tenant-scoped IAggregatorKeyStore of the job's scope.
		builder.Services.AddScoped<Modules.Publishing.Providers.IAggregatedPublisher, AggregatorSocialPublisher>();
		builder.Services.AddScoped<Modules.Publishing.Jobs.AggregatedPublicationSettler>();
		builder.Services.AddSingleton<ISocialAdapterRegistry, SocialAdapterRegistry>();
		builder.Services.AddHostedService<SocialAdapterRegistryStartup>();

		// E2E publish-now seam (plan D2 reconciliation 4, round-2 blocker fix): ONLY
		// when PUBLISHING_FAKE_PROVIDER=true on a Development/Testing host do BOTH
		// delivery and session-open resolve to deterministic fakes, so the front-e2e
		// stack runs the full publish → history pipeline without any network. Real
		// deployments (and every spec host) keep the real providers; Production
		// refuses the flag entirely (fail closed in FakePublishingProviderEnabled).
		if (
			Modules.Publishing.Providers.Fakes.FakePublishingProviderEnabled.IsEnabled()
		) {
			// Bluesky and Mastodon/Pixelfed each get their own deterministic fake (#2186),
			// registered as the publisher the adapter registry holds for those networks, so
			// the real SocialPublishService still runs above them (#2528).
			builder.Services.RemoveAll<ISocialPublisher>();
			builder.Services.AddSingleton<ISocialPublisher, Modules.Publishing.Providers.Fakes.FakeBlueskyPublishAdapter>();
			builder.Services.AddSingleton<ISocialPublisher, Modules.Publishing.Providers.Fakes.FakeMastodonPublishAdapter>();
			builder.Services.AddScoped<ISocialSessionProvider>(
				_ => new Modules.SocialAccounts.Providers.Fakes.FakeBlueskySessionAdapter()
			);
		}

		// Register [Service] attributed classes after the explicit framework/app registrations above.
		// Fail fast if any explicit registration overlaps with a discovered [Service] mapping.
		ServiceRegistration._RegisterDiscoveredServices(builder.Services, discoveredServices);

		// Validate services at build time. ConfigureContainer with the default factory is
		// the IHostApplicationBuilder-portable equivalent of
		// Host.UseDefaultServiceProvider (which only exists on the web builder's
		// ConfigureHostBuilder), so both host shapes validate identically (F17).
		builder.ConfigureContainer(new DefaultServiceProviderFactory(new ServiceProviderOptions {
			ValidateScopes = true,
			ValidateOnBuild = true,
		}));

		return builder;
	}

	/// <summary>
	/// Scans and validates [Service] attributed classes.
	/// Fails fast if any validation rule is violated.
	/// Returns discovered services for registration and optional manifest logging.
	/// </summary>
	internal static List<DiscoveredService> ValidateServiceAttributes() {
		// Scan the PublyApp.Api assembly for [Service] attributed classes
		var discoveredServices = ServiceScanner.ScanAssembly<Program>();

		// Validate all discovered services (fail-fast on any violation)
		ServiceValidator.Validate(discoveredServices);

		return discoveredServices;
	}

	/// <summary>
	/// Registers discovered [Service] attributed classes with the DI container.
	/// Fails fast if any discovered service interface already has an explicit registration.
	/// </summary>
	private static void _RegisterDiscoveredServices(
		IServiceCollection services,
		List<DiscoveredService> discoveredServices
	) {
		// Build set of discovered service interfaces
		var discoveredInterfaces = discoveredServices
			.Select(s => s.ServiceInterface)
			.OfType<Type>()
			.ToHashSet();

		// Fail fast if an explicit registration overlaps with a discovered [Service] mapping.
		var conflictingDescriptors = services
			.Where(sd => discoveredInterfaces.Contains(sd.ServiceType))
			.ToList();

		if (conflictingDescriptors.Count > 0) {
			var message = new StringBuilder();
			message.AppendLine("[Service] attribute registration conflict detected:");
			message.AppendLine("The following service interfaces have both explicit registrations and [Service] attributes:");
			message.AppendLine();

			foreach (var group in conflictingDescriptors
				.GroupBy(sd => sd.ServiceType)
				.OrderBy(g => g.Key.FullName)) {
				message.AppendLine(CultureInfo.InvariantCulture, $"  - {group.Key.FullName}");
				foreach (var descriptor in group) {
					message.AppendLine(
						CultureInfo.InvariantCulture,
						$"      explicit: {ServiceRegistration._DescribeServiceDescriptor(descriptor)}"
					);
				}
			}
			message.AppendLine();
			message.AppendLine("Once a service is migrated to [Service], the explicit registration must be removed.");
			throw new InvalidOperationException(message.ToString());
		}

		// Register discovered services deterministically for stable IEnumerable<T> ordering and reproducible diagnostics
		var ordered = discoveredServices
			.Where(s => s.ServiceInterface is not null)
			.OrderBy(s => ServiceRegistration._GetRequiredServiceInterface(s).FullName, StringComparer.Ordinal)
			.ThenBy(s => s.Key ?? string.Empty, StringComparer.Ordinal)
			.ThenBy(s => s.ImplementationType.FullName, StringComparer.Ordinal)
			.ToList();

		foreach (var service in ordered) {
			var serviceInterface = ServiceRegistration._GetRequiredServiceInterface(service);

			if (service.Key is null) {
				services.Add(new ServiceDescriptor(
					serviceInterface,
					service.ImplementationType,
					service.Lifetime
				));
			} else {
				services.Add(new ServiceDescriptor(
					serviceInterface,
					service.Key,
					service.ImplementationType,
					service.Lifetime
				));
			}
		}
	}

	private static Type _GetRequiredServiceInterface(DiscoveredService service) {
		if (service.ServiceInterface is null) {
			throw new InvalidOperationException(
				$"Discovered service '{service.ImplementationType.FullName}' has no service interface."
			);
		}

		return service.ServiceInterface;
	}

	private static string _DescribeServiceDescriptor(ServiceDescriptor descriptor) {
		var lifetime = descriptor.Lifetime.ToString();

		if (descriptor.IsKeyedService) {
			var key = descriptor.ServiceKey is null ? "(null)" : descriptor.ServiceKey.ToString();

			var impl =
				descriptor.KeyedImplementationType?.FullName
				?? (descriptor.KeyedImplementationFactory is not null ? "(keyed factory)" : "(unknown)");

			return $"lifetime={lifetime}, keyed, key={key}, impl={impl}";
		}

#pragma warning disable IDE0031 // Null check can be simplified
		var implUnkeyed =
			descriptor.ImplementationType?.FullName
			?? (descriptor.ImplementationInstance is not null ? descriptor.ImplementationInstance.GetType().FullName : null)
			?? (descriptor.ImplementationFactory is not null ? "(factory)" : "(unknown)");
#pragma warning restore IDE0031

		return $"lifetime={lifetime}, unkeyed, impl={implUnkeyed}";
	}
}
