using System.Security.Cryptography;
using System.Text;

using Microsoft.AspNetCore.RateLimiting;

using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Lib.RateLimiting;

internal static class ApiRateLimitPartitionKeys {
	private static readonly object
		_ValidatedSessionFingerprintItemKey = new();
	private static readonly object
		_SessionValidationAttemptedItemKey = new();
	private static readonly object
		_ValidatedSessionItemKey = new();
	private static readonly object
		_VerifiedTenantItemKey = new();

	public static string GetSessionFingerprint(
		HttpContext context
	) {
		if (
			context.Items.TryGetValue(
				ApiRateLimitPartitionKeys._ValidatedSessionFingerprintItemKey,
				out var value
			)
			&& value is string fingerprint
		) {
			return fingerprint;
		}

		var clientIp =
			AnonymousAuthRateLimitPartitionKeys
				.GetClientIp(context);
		return $"unauthenticated:{ApiRateLimitPartitionKeys.Hash(clientIp)}";
	}

	/// <summary>
	/// One partition per validated user, whatever session carries the request.
	/// Falls back to the session fingerprint (client address) when no session
	/// was validated, which session authentication then refuses anyway.
	/// </summary>
	public static string GetValidatedUser(
		HttpContext context
	) {
		var sessionData = ApiRateLimitPartitionKeys.GetValidatedSessionData(context);
		// An impersonation session carries the target's user id: give it its own
		// bucket so a staff member cannot spend the owner's attempts.
		if (sessionData?.Session is { IsImpersonation: true, Id: Guid impersonationId }) {
			return $"impersonation:{ApiRateLimitPartitionKeys.Hash(impersonationId.ToString("D"))}";
		}

		var userId = sessionData?.User.Id;
		return userId is Guid id
			? $"user:{ApiRateLimitPartitionKeys.Hash(id.ToString("D"))}"
			: ApiRateLimitPartitionKeys.GetSessionFingerprint(context);
	}

	public static void SetValidatedSession(
		HttpContext context,
		Guid sessionId
	) {
		context.Items[
			ApiRateLimitPartitionKeys._ValidatedSessionFingerprintItemKey
		] = ApiRateLimitPartitionKeys.Hash(sessionId.ToString("D"));
	}

	public static void SetValidatedSessionData(
		HttpContext context,
		SessionData sessionData
	) {
		context.Items[
			ApiRateLimitPartitionKeys._ValidatedSessionItemKey
		] = sessionData;
	}

	public static SessionData? GetValidatedSessionData(
		HttpContext context
	) {
		return context.Items.TryGetValue(
			ApiRateLimitPartitionKeys._ValidatedSessionItemKey,
			out var value
		)
			? value as SessionData
			: null;
	}

	public static void MarkSessionValidationAttempted(
		HttpContext context
	) {
		context.Items[
			ApiRateLimitPartitionKeys._SessionValidationAttemptedItemKey
		] = true;
	}

	public static bool WasSessionValidationAttempted(
		HttpContext context
	) {
		return context.Items.ContainsKey(
			ApiRateLimitPartitionKeys._SessionValidationAttemptedItemKey
		);
	}

	/// <summary>
	/// The tenant half of a tenant policy's partition. Only a tenant the
	/// caller was verified against (see <see cref="TenantClaimVerifier"/>)
	/// is shared; a claimed tenant the caller does not belong to falls back
	/// to a bucket private to the caller, so a forged id never spends a real
	/// tenant's budget yet the forger is still limited.
	/// </summary>
	public static string GetTenant(
		HttpContext context
	) {
		return context.Items.TryGetValue(
			ApiRateLimitPartitionKeys._VerifiedTenantItemKey,
			out var value
		)
			&& value is string verified
			? verified
			: $"unverified:{ApiRateLimitPartitionKeys.GetSessionFingerprint(context)}";
	}

	public static void SetVerifiedTenant(
		HttpContext context,
		Guid tenantId
	) {
		context.Items[
			ApiRateLimitPartitionKeys._VerifiedTenantItemKey
		] = tenantId.ToString("D");
	}

	public static string Hash(string value) {
		var bytes = SHA256.HashData(
			Encoding.UTF8.GetBytes(value)
		);
		return Convert.ToHexString(bytes).ToLowerInvariant();
	}
}

internal sealed class
	ValidatedSessionRateLimitPartitionMiddleware {
	private readonly RequestDelegate _Next;

	public ValidatedSessionRateLimitPartitionMiddleware(
		RequestDelegate next
	) {
		this._Next = next;
	}

	public async Task InvokeAsync(HttpContext context) {
		var policyName = ValidatedSessionRateLimitPartitionMiddleware._GetSessionPartitionPolicy(context);
		if (policyName is null) {
			await this._Next(context);
			return;
		}

		var token = context.Request.Headers[
			AppEnvironment.Instance.SESSION_TOKEN_HEADER_KEY
		].FirstOrDefault();
		if (string.IsNullOrWhiteSpace(token)) {
			await this._Next(context);
			return;
		}

		ApiRateLimitPartitionKeys
			.MarkSessionValidationAttempted(context);
		var sessionService = context.RequestServices
			.GetRequiredService<ISessionService>();
		var sessionData =
			await sessionService.GetSessionByToken(
				token,
				context.RequestAborted
			);
		if (
			sessionData?.Session.Id is not Guid sessionId
			|| sessionData.User.Id is not Guid userId
		) {
			await this._Next(context);
			return;
		}

		var authContext = context.RequestServices
			.GetRequiredService<IRequestAuthContext>();
		authContext.SessionToken = token;
		authContext.UserId = userId;
		ApiRateLimitPartitionKeys.SetValidatedSession(
			context,
			sessionId
		);
		ApiRateLimitPartitionKeys.SetValidatedSessionData(
			context,
			sessionData
		);
		if (ApiRateLimitPolicies.UsesTenantPartition(policyName)) {
			await TenantClaimVerifier.VerifyAsync(
				context,
				sessionData
			);
		}

		await this._Next(context);
	}

	private static string?
		_GetSessionPartitionPolicy(
			HttpContext context
		) {
		var endpoint = context.GetEndpoint();
		if (
			endpoint?.Metadata
				.GetMetadata<
					DisableRateLimitingAttribute>()
				is not null
		) {
			return null;
		}

		var policyName = endpoint?.Metadata
			.GetMetadata<EnableRateLimitingAttribute>()
			?.PolicyName;
		return ApiRateLimitPolicies
			.UsesValidatedSessionPartition(policyName)
			? policyName
			: null;
	}
}

/// <summary>
/// Decides whether the tenant a request names (the explicit <c>{tenantId}</c>
/// route value on staff routes, else the tenant header) may key a shared
/// tenant bucket. The limiter runs before the endpoint filters that return
/// 403, so without this a caller could spend any tenant's budget by naming it.
/// Mirrors the filters' own checks: staff routes need a staff account (and
/// never an impersonation session), tenant routes need a usable membership
/// (and an impersonation session bound to that tenant).
/// </summary>
internal static class TenantClaimVerifier {
	public static async Task VerifyAsync(
		HttpContext context,
		SessionData sessionData
	) {
		var routeTenant = context.Request.RouteValues[
			"tenantId"
		]?.ToString();
		// Same single read as the auth filters (first header value), never the
		// comma-joined repeated header: a mismatch would let a real member
		// authorize on the first value while the limiter sees an unverified key.
		var claimed = string.IsNullOrWhiteSpace(routeTenant)
			? CheckRequiredHeaderFilter.ResolveValue(
				context,
				context.RequestServices.GetRequiredService<IRequestAuthContext>(),
				AppEnvironment.Instance.TENANT_ID_HEADER_KEY,
				auth => auth.TenantId
			)
			: routeTenant;
		if (
			!Guid.TryParse(claimed?.Trim(), out var tenantId)
			|| sessionData.User.Id is not Guid userId
		) {
			return;
		}

		var accounts = context.RequestServices
			.GetRequiredService<IAccountService>();
		var isVerified = string.IsNullOrWhiteSpace(routeTenant)
			? sessionData.Session.IsUsableForTenant(tenantId)
				&& await accounts.IsUserMemberOfTenantAsync(
					userId,
					tenantId,
					context.RequestAborted
				)
			: sessionData.Session.IsUsableOnStaffSurface()
				&& await accounts.IsUserStaffUserAsync(
					userId,
					context.RequestAborted
				);
		if (isVerified) {
			ApiRateLimitPartitionKeys.SetVerifiedTenant(
				context,
				tenantId
			);
		}
	}
}

public static class
	ValidatedSessionRateLimitPartitionExtensions {
	public static IApplicationBuilder
		UseValidatedSessionRateLimitPartitioning(
			this IApplicationBuilder app
		) {
		return app.UseMiddleware<
			ValidatedSessionRateLimitPartitionMiddleware>();
	}
}

internal sealed record RateLimitRejectionInfo(
	string PolicyName,
	string PartitionFingerprint
);

internal static class RateLimitRejectionContext {
	private static readonly object _ItemKey = new();
	private const int _FingerprintLength = 16;

	public static void Set(
		HttpContext context,
		string policyName,
		string partitionKey
	) {
		var hash = ApiRateLimitPartitionKeys.Hash(
			partitionKey
		);
		context.Items[RateLimitRejectionContext._ItemKey] = new RateLimitRejectionInfo(
			policyName,
			hash[..RateLimitRejectionContext._FingerprintLength]
		);
	}

	public static RateLimitRejectionInfo? Get(
		HttpContext context
	) {
		if (
			context.Items.TryGetValue(RateLimitRejectionContext._ItemKey, out var value)
			&& value is RateLimitRejectionInfo info
		) {
			return info;
		}

		return null;
	}
}
