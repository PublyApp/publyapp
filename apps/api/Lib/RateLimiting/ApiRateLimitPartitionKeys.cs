using System.Security.Cryptography;
using System.Text;

using Microsoft.AspNetCore.RateLimiting;

using PublyApp.Api.Modules.Auth.Services;

namespace PublyApp.Api.Lib.RateLimiting;

internal static class ApiRateLimitPartitionKeys {
	private static readonly object
		_ValidatedSessionFingerprintItemKey = new();
	private static readonly object
		_SessionValidationAttemptedItemKey = new();
	private static readonly object
		_ValidatedSessionItemKey = new();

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

	public static string GetTenant(
		HttpContext context
	) {
		var routeTenant = context.Request.RouteValues[
			"tenantId"
		]?.ToString();
		if (!string.IsNullOrWhiteSpace(routeTenant)) {
			return ApiRateLimitPartitionKeys._NormalizeTenant(routeTenant);
		}

		var headerTenant = context.Request.Headers[
			AppEnvironment.Instance.TENANT_ID_HEADER_KEY
		].ToString();
		if (!string.IsNullOrWhiteSpace(headerTenant)) {
			return ApiRateLimitPartitionKeys._NormalizeTenant(headerTenant);
		}

		return $"missing:{ApiRateLimitPartitionKeys.GetSessionFingerprint(context)}";
	}

	public static string Hash(string value) {
		var bytes = SHA256.HashData(
			Encoding.UTF8.GetBytes(value)
		);
		return Convert.ToHexString(bytes).ToLowerInvariant();
	}

	private static string _NormalizeTenant(string value) {
		var trimmed = value.Trim();
		if (Guid.TryParse(trimmed, out var tenantId)) {
			return tenantId.ToString("D");
		}

		return trimmed;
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
		if (!ValidatedSessionRateLimitPartitionMiddleware._RequiresValidatedSessionPartition(context)) {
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

		await this._Next(context);
	}

	private static bool
		_RequiresValidatedSessionPartition(
			HttpContext context
		) {
		var endpoint = context.GetEndpoint();
		if (
			endpoint?.Metadata
				.GetMetadata<
					DisableRateLimitingAttribute>()
				is not null
		) {
			return false;
		}

		var policyName = endpoint?.Metadata
			.GetMetadata<EnableRateLimitingAttribute>()
			?.PolicyName;
		return ApiRateLimitPolicies
			.UsesValidatedSessionPartition(policyName);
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
