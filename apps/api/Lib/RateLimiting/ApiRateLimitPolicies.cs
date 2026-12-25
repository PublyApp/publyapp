using System.Threading.RateLimiting;

using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace PublyApp.Api.Lib.RateLimiting;

internal sealed class ApiRateLimiterStore
	: IAsyncDisposable {
	private readonly IReadOnlyDictionary<
		string,
		RateLimitWindowSettings
	> _Windows;
	private readonly IRateLimitCounterStore _CounterStore;

	public ApiRateLimiterStore(
		ApiRateLimitSettings settings,
		IRateLimitCounterStore counterStore
	) {
		this._CounterStore = counterStore;
		this._Windows = new Dictionary<
			string,
			RateLimitWindowSettings
		>(StringComparer.Ordinal) {
			[ApiRateLimitPolicies.GlobalSafetyNet] = settings.Global,
			[ApiRateLimitPolicies.AnonymousOther] = settings.AnonymousOther,
			// Same anonymous window, its own counter per connection.
			[ApiRateLimitPolicies.AggregatorWebhook] = settings.AnonymousOther,
			[ApiRateLimitPolicies.AuthenticatedDefault] = settings.Authenticated,
			[ApiRateLimitPolicies.HeavySearchList] = settings.HeavySearch,
			[ApiRateLimitPolicies.BulkOperation] = settings.Bulk,
			[ApiRateLimitPolicies.TenantBulkOperation] = settings.TenantBulk,
			[ApiRateLimitPolicies.EmailOperation] = settings.Email,
			[ApiRateLimitPolicies.TenantEmailOperation] = settings.TenantEmail,
			[ApiRateLimitPolicies.Export] = settings.Export,
			[ApiRateLimitPolicies.TenantExport] = settings.TenantExport,
			[ApiRateLimitPolicies.Upload] = settings.Upload,
			[ApiRateLimitPolicies.SocialConnect] = settings.SocialConnect,
			[ApiRateLimitPolicies.AggregatorSetup] = settings.AggregatorSetup,
			[ApiRateLimitPolicies.SystemJobTrigger] = settings.SystemJobTrigger,
			[ApiRateLimitPolicies.CredentialChange] = settings.CredentialChange,
		};
	}

	public RateLimiter CreateSingle(
		string policyName,
		string partitionKey
	) {
		var window = this._GetWindow(policyName);
		return new CounterBackedFixedWindowRateLimiter(
			this._CounterStore,
			policyName,
			partitionKey,
			window.PermitLimit,
			TimeSpan.FromSeconds(window.WindowSeconds)
		);
	}

	public RateLimiter CreateGlobal(
		string clientIp
	) {
		return this.CreateSingle(
			ApiRateLimitPolicies.GlobalSafetyNet,
			clientIp
		);
	}

	public RateLimiter CreateTenantChained(
		string sessionPolicyName,
		string sessionFingerprint,
		string tenantPolicyName,
		string tenantKey
	) {
		return RateLimiter.CreateChained(
			this.CreateSingle(
				sessionPolicyName,
				sessionFingerprint
			),
			this.CreateSingle(
				tenantPolicyName,
				tenantKey
			)
		);
	}

	public RateLimiter CreateRecipientWeighted(
		string policyName,
		HttpContext context
	) {
		var sessionFingerprint =
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint(context);
		if (
			policyName
				== ApiRateLimitPolicies.EmailOperation
		) {
			RateLimitRejectionContext.Set(
				context,
				policyName,
				sessionFingerprint
			);
			return this.CreateSingle(
				policyName,
				sessionFingerprint
			);
		}

		if (
			policyName
				== ApiRateLimitPolicies
					.TenantEmailOperation
		) {
			var tenantKey =
				ApiRateLimitPartitionKeys
					.GetTenant(context);
			var partitionKey =
				$"{sessionFingerprint}\n{tenantKey}";
			RateLimitRejectionContext.Set(
				context,
				policyName,
				partitionKey
			);
			return this.CreateTenantChained(
				ApiRateLimitPolicies.EmailOperation,
				sessionFingerprint,
				policyName,
				tenantKey
			);
		}

		throw new InvalidOperationException(
			$"Policy '{policyName}' does not support "
				+ "recipient weighting"
		);
	}

	public async ValueTask DisposeAsync() {
		await this._CounterStore.DisposeAsync();
	}

	private RateLimitWindowSettings _GetWindow(
		string policyName
	) {
		if (this._Windows.TryGetValue(policyName, out var window)) {
			return window;
		}

		throw new InvalidOperationException(
			$"Unknown API rate-limit policy '{policyName}'"
		);
	}
}

internal sealed class ApiRateLimiterOptionsSetup
	: IConfigureOptions<RateLimiterOptions> {
	private readonly ApiRateLimiterStore _Store;

	public ApiRateLimiterOptionsSetup(
		ApiRateLimiterStore store
	) {
		this._Store = store;
	}

	public void Configure(RateLimiterOptions options) {
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.AnonymousOther,
			ApiRateLimiterOptionsSetup._GetClientIp
		);
		// An aggregator sends for every organisation from the same addresses: one
		// organisation's deliveries must not spend another's.
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.AggregatorWebhook,
			context => ApiRateLimiterOptionsSetup._GetClientIp(context) + "\n"
				+ (Guid.TryParse(context.GetRouteValue("connectionId") as string, out var id)
					? id.ToString("D")
					: "invalid")
		);
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.AuthenticatedDefault,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.HeavySearchList,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.BulkOperation,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		this._AddTenantPolicy(
			options,
			ApiRateLimitPolicies.TenantBulkOperation,
			ApiRateLimitPolicies.BulkOperation
		);
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.EmailOperation,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		this._AddTenantPolicy(
			options,
			ApiRateLimitPolicies.TenantEmailOperation,
			ApiRateLimitPolicies.EmailOperation
		);
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.Export,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		this._AddTenantPolicy(
			options,
			ApiRateLimitPolicies.TenantExport,
			ApiRateLimitPolicies.Export
		);
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.Upload,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		// Stricter-than-read window (spec §4): connect/reconnect call Bluesky with
		// user-supplied credentials; partition per session like other authed policies.
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.SocialConnect,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		// Aggregator key setup: per validated USER, not per session: more sessions of one
		// account must not multiply the calls we send to the aggregator from our address.
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.AggregatorSetup,
			ApiRateLimitPartitionKeys.GetValidatedUser
		);
		// A5 (#636): trigger-now is a real enqueue; partition per validated session
		// fingerprint so two staff sessions have independent trigger budgets.
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.SystemJobTrigger,
			ApiRateLimitPartitionKeys
				.GetSessionFingerprint
		);
		// Partitioned per validated USER, not per session: opening more sessions
		// must not multiply the number of guesses at the current password.
		this._AddSinglePolicy(
			options,
			ApiRateLimitPolicies.CredentialChange,
			ApiRateLimitPartitionKeys.GetValidatedUser
		);
	}

	private void _AddSinglePolicy(
		RateLimiterOptions options,
		string policyName,
		Func<HttpContext, string> getPartitionKey
	) {
		options.AddPolicy(
			policyName,
			context => {
				var partitionKey = getPartitionKey(
					context
				);
				RateLimitRejectionContext.Set(
					context,
					policyName,
					partitionKey
				);
				return RateLimitPartition.Get(
					$"{policyName}\n{partitionKey}",
					_ => this._Store.CreateSingle(
						policyName,
						partitionKey
					)
				);
			}
		);
	}

	private void _AddTenantPolicy(
		RateLimiterOptions options,
		string policyName,
		string sessionPolicyName
	) {
		options.AddPolicy(
			policyName,
			context => {
				var sessionFingerprint =
					ApiRateLimitPartitionKeys
						.GetSessionFingerprint(context);
				var tenantKey =
					ApiRateLimitPartitionKeys
						.GetTenant(context);
				var partitionKey =
					$"{sessionFingerprint}\n{tenantKey}";
				RateLimitRejectionContext.Set(
					context,
					policyName,
					partitionKey
				);
				return RateLimitPartition.Get(
					$"{policyName}\n{partitionKey}",
					_ => this._Store.CreateTenantChained(
						sessionPolicyName,
						sessionFingerprint,
						policyName,
						tenantKey
					)
				);
			}
		);
	}

	private static string _GetClientIp(
		HttpContext context
	) {
		return AnonymousAuthRateLimitPartitionKeys
			.GetClientIp(context);
	}
}
