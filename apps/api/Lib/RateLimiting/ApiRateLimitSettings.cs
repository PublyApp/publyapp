namespace PublyApp.Api.Lib.RateLimiting;

public sealed record ApiRateLimitSettings(
	RateLimitWindowSettings Global,
	RateLimitWindowSettings AnonymousOther,
	RateLimitWindowSettings Authenticated,
	RateLimitWindowSettings HeavySearch,
	RateLimitWindowSettings Bulk,
	RateLimitWindowSettings TenantBulk,
	RateLimitWindowSettings Email,
	RateLimitWindowSettings TenantEmail,
	RateLimitWindowSettings Export,
	RateLimitWindowSettings TenantExport,
	RateLimitWindowSettings Upload,
	RateLimitWindowSettings SocialConnect,
	// Aggregator key setup has its own per-minute window: it must not share the
	// hourly social-connect budget (a typing mistake would lock the owner out).
	RateLimitWindowSettings AggregatorSetup,
	// A5 (#636): trigger-now produces a real job_queue enqueue, so it gets its
	// own window instead of sharing a general bucket.
	RateLimitWindowSettings SystemJobTrigger,
	// Changing one's own password asks for the current one: a stolen session must
	// not be able to guess it at the general authenticated speed.
	RateLimitWindowSettings CredentialChange
) {
	public static ApiRateLimitSettings FromEnvironment(
		AppEnvironment environment
	) {
		return new(
			Global: new RateLimitWindowSettings(
				environment.GLOBAL_RATE_LIMIT_PERMIT_LIMIT,
				environment.GLOBAL_RATE_LIMIT_WINDOW_SECONDS
			),
			AnonymousOther: new RateLimitWindowSettings(
				environment
					.ANONYMOUS_OTHER_RATE_LIMIT_PERMIT_LIMIT,
				environment
					.ANONYMOUS_OTHER_RATE_LIMIT_WINDOW_SECONDS
			),
			Authenticated: new RateLimitWindowSettings(
				environment
					.AUTHENTICATED_RATE_LIMIT_PERMIT_LIMIT,
				environment
					.AUTHENTICATED_RATE_LIMIT_WINDOW_SECONDS
			),
			HeavySearch: new RateLimitWindowSettings(
				environment
					.HEAVY_SEARCH_RATE_LIMIT_PERMIT_LIMIT,
				environment
					.HEAVY_SEARCH_RATE_LIMIT_WINDOW_SECONDS
			),
			Bulk: new RateLimitWindowSettings(
				environment.BULK_RATE_LIMIT_PERMIT_LIMIT,
				environment.BULK_RATE_LIMIT_WINDOW_SECONDS
			),
			TenantBulk: new RateLimitWindowSettings(
				environment
					.TENANT_BULK_RATE_LIMIT_PERMIT_LIMIT,
				environment
					.TENANT_BULK_RATE_LIMIT_WINDOW_SECONDS
			),
			Email: new RateLimitWindowSettings(
				environment.EMAIL_RATE_LIMIT_PERMIT_LIMIT,
				environment.EMAIL_RATE_LIMIT_WINDOW_SECONDS
			),
			TenantEmail: new RateLimitWindowSettings(
				environment
					.TENANT_EMAIL_RATE_LIMIT_PERMIT_LIMIT,
				environment
					.TENANT_EMAIL_RATE_LIMIT_WINDOW_SECONDS
			),
			Export: new RateLimitWindowSettings(
				environment.EXPORT_RATE_LIMIT_PERMIT_LIMIT,
				environment.EXPORT_RATE_LIMIT_WINDOW_SECONDS
			),
			TenantExport: new RateLimitWindowSettings(
				environment
					.TENANT_EXPORT_RATE_LIMIT_PERMIT_LIMIT,
				environment
					.TENANT_EXPORT_RATE_LIMIT_WINDOW_SECONDS
			),
			Upload: new RateLimitWindowSettings(
				environment.UPLOAD_RATE_LIMIT_PERMIT_LIMIT,
				environment.UPLOAD_RATE_LIMIT_WINDOW_SECONDS
			),
			SocialConnect: new RateLimitWindowSettings(
				environment.SOCIAL_CONNECT_RATE_LIMIT_PERMIT_LIMIT,
				environment.SOCIAL_CONNECT_RATE_LIMIT_WINDOW_SECONDS
			),
			AggregatorSetup: new RateLimitWindowSettings(
				environment.AGGREGATOR_SETUP_RATE_LIMIT_PERMIT_LIMIT,
				environment.AGGREGATOR_SETUP_RATE_LIMIT_WINDOW_SECONDS
			),
			SystemJobTrigger: new RateLimitWindowSettings(
				environment.SYSTEM_JOB_TRIGGER_RATE_LIMIT_PERMIT_LIMIT,
				environment.SYSTEM_JOB_TRIGGER_RATE_LIMIT_WINDOW_SECONDS
			),
			CredentialChange: new RateLimitWindowSettings(
				environment.CREDENTIAL_CHANGE_RATE_LIMIT_PERMIT_LIMIT,
				environment.CREDENTIAL_CHANGE_RATE_LIMIT_WINDOW_SECONDS
			)
		);
	}

}

public static class ApiRateLimitPolicies {
	public const string GlobalSafetyNet = "global-safety-net";
	public const string AnonymousOther = "anonymous-other";
	public const string AuthenticatedDefault = "authenticated-default";
	public const string HeavySearchList = "heavy-search-list";
	public const string BulkOperation = "bulk-operation";
	public const string TenantBulkOperation = "tenant-bulk-operation";
	public const string EmailOperation = "email-operation";
	public const string TenantEmailOperation = "tenant-email-operation";
	public const string Export = "export";
	public const string TenantExport = "tenant-export";
	public const string Upload = "upload";
	public const string SocialConnect = "social-connect";
	public const string AggregatorSetup = "aggregator-setup";
	public const string AggregatorWebhook = "aggregator-webhook";
	// A5 (#636): trigger-now is a real enqueue into job_queue; it must not share
	// the general authenticated bucket.
	public const string SystemJobTrigger = "system-job-trigger";
	public const string CredentialChange = "credential-change";

	public static bool IsKnown(string? policyName) {
		return policyName is ApiRateLimitPolicies.AnonymousOther
			or ApiRateLimitPolicies.AggregatorWebhook
			or ApiRateLimitPolicies.AuthenticatedDefault
			or ApiRateLimitPolicies.HeavySearchList
			or ApiRateLimitPolicies.BulkOperation
			or ApiRateLimitPolicies.TenantBulkOperation
			or ApiRateLimitPolicies.EmailOperation
			or ApiRateLimitPolicies.TenantEmailOperation
			or ApiRateLimitPolicies.Export
			or ApiRateLimitPolicies.TenantExport
			or ApiRateLimitPolicies.Upload
			or ApiRateLimitPolicies.SocialConnect
			or ApiRateLimitPolicies.AggregatorSetup
			or ApiRateLimitPolicies.SystemJobTrigger
			or ApiRateLimitPolicies.CredentialChange;
	}

	public static bool UsesTenantPartition(
		string? policyName
	) {
		return policyName is ApiRateLimitPolicies.TenantBulkOperation
			or ApiRateLimitPolicies.TenantEmailOperation
			or ApiRateLimitPolicies.TenantExport;
	}

	public static bool UsesValidatedSessionPartition(
		string? policyName
	) {
		return policyName is ApiRateLimitPolicies.AuthenticatedDefault
			or ApiRateLimitPolicies.HeavySearchList
			or ApiRateLimitPolicies.BulkOperation
			or ApiRateLimitPolicies.TenantBulkOperation
			or ApiRateLimitPolicies.EmailOperation
			or ApiRateLimitPolicies.TenantEmailOperation
			or ApiRateLimitPolicies.Export
			or ApiRateLimitPolicies.TenantExport
			or ApiRateLimitPolicies.Upload
			or ApiRateLimitPolicies.SocialConnect
			or ApiRateLimitPolicies.AggregatorSetup
			or ApiRateLimitPolicies.SystemJobTrigger
			or ApiRateLimitPolicies.CredentialChange;
	}
}
