using Microsoft.CodeAnalysis;

namespace PublyApp.Analyzers;

/// <summary>
/// Central registry for all <see cref="DiagnosticDescriptor"/> instances in this analyzer package.
/// One static field per rule keeps descriptor allocation at module-init time and makes it easy to
/// scan all rules at a glance.
/// </summary>
public static class DiagnosticCatalog {
	/// <summary>
	/// PUBLY0001 — disallow the null-forgiving operator (<c>x!</c>) in production C#. Per the repo
	/// C# standards, the null state must be handled explicitly (guard clauses or safe accessors like
	/// <c>GetRequiredId()</c>) instead of suppressing the nullable warning. <c>isEnabledByDefault:
	/// false</c> means Roslyn loads the analyzer and registers the action but never surfaces the
	/// diagnostic until it is turned on via <c>.editorconfig</c> — deferred until production code is
	/// clean.
	/// </summary>
	public static readonly DiagnosticDescriptor NullForgivingOperator = new(
		DiagnosticIds.PUBLY0001,
		"Avoid the null-forgiving operator",
		"Do not use the null-forgiving operator '!'; handle null explicitly with a guard clause or "
			+ "a safe accessor",
		"PublyApp.Nullability",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "The null-forgiving operator '!' suppresses nullable warnings without handling "
			+ "the null state. Use guard clauses or safe accessors (e.g. GetRequiredId()) instead.");

	/// <summary>
	/// PUBLY0002 — disallow null-coalescing throw expressions (<c>x ?? throw ...</c>) in
	/// production C#. Per the repo C# standards, null-then-throw paths must use explicit guard
	/// clauses instead of embedding a throw expression in a coalesce expression.
	/// <c>isEnabledByDefault: false</c> means Roslyn loads the analyzer and registers the action
	/// but never surfaces the diagnostic until it is turned on via <c>.editorconfig</c> — deferred
	/// until production code is clean.
	/// </summary>
	public static readonly DiagnosticDescriptor CoalesceThrow = new(
		DiagnosticIds.PUBLY0002,
		"Avoid null-coalescing throw expressions",
		"Do not use '?? throw'; use an explicit if guard clause for null-then-throw patterns",
		"PublyApp.Nullability",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "The '?? throw' pattern hides null handling inside an expression. Use "
			+ "explicit guard clauses for null-then-throw patterns instead.");

	/// <summary>
	/// PUBLY0003 - disallow ToLower()/ToLowerInvariant() in comparison or dispatch contexts. Per
	/// the repo C# standards, case-insensitive comparison should use StringComparison overloads or
	/// case-insensitive comparers instead of allocating a normalized string first. Disabled by
	/// default so the analyzer can ship dormant before enforcement is enabled in .editorconfig.
	/// </summary>
	public static readonly DiagnosticDescriptor ToLowerForComparison = new(
		DiagnosticIds.PUBLY0003,
		"Avoid ToLower() for comparison or dispatch",
		"Do not use ToLower()/ToLowerInvariant() for comparison or dispatch; use "
			+ "StringComparison overloads or case-insensitive comparers",
		"PublyApp.Comparison",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "Calling ToLower()/ToLowerInvariant() before comparison or dispatch can be "
			+ "culture-sensitive, allocate unnecessarily, and hide the intended comparison "
			+ "semantics. Use StringComparison overloads or case-insensitive comparers instead.");

	/// <summary>
	/// PUBLY0006 — flags request DTO getter calls in handler entrypoints that are repeated without
	/// local caching, or that return parsing-sensitive values (for ship phase, <c>PatchField&lt;T&gt;</c>).
	/// <c>isEnabledByDefault: false</c> keeps this rule opt-in until phase-4 enforcement.
	/// </summary>
	public static readonly DiagnosticDescriptor UncachedBodyGetter = new(
		DiagnosticIds.PUBLY0006,
		"Cache request DTO getter results",
		"Cache '{0}' to a local variable before reusing it",
		"PublyApp.Correctness",
		DiagnosticSeverity.Hidden,
		isEnabledByDefault: false,
		description: "In handler entrypoints, request DTO getters should be assigned to a local "
			+ "variable once and reused rather than repeatedly invoked, especially for parsing-sensitive "
			+ "returns such as PatchField<T>.");
	/// <summary>
	/// PUBLY0004 - disallow Dto-suffixed type declarations in handler contracts. Handler wire
	/// contracts should use suffixes like Body/Query/Result/Response/Item instead.
	/// </summary>
	public static readonly DiagnosticDescriptor DtoSuffixHandlerContract = new(
		DiagnosticIds.PUBLY0004,
		"Avoid Dto suffix on handler contract types",
		"Do not use the Dto suffix for handler contract types; use named contracts like "
			+ "Body, Query, Result, Response, or Item",
		"PublyApp.Naming",
		DiagnosticSeverity.Hidden,
		isEnabledByDefault: false,
		description: "Handler contract file types should use semantic suffixes such as "
			+ "Body, Query, Result, Response, or Item. A Dto suffix does not align with handler "
			+ "contract naming conventions.");
	/// <summary>
	/// PUBLY0005 — discourage inline FluentValidation chains against JsonElement getters in
	/// validator types and prefer shared <c>JsonElementRules</c> helpers. Disabled by default
	/// because this ship rule requires rollout across existing validators.
	/// </summary>
	public static readonly DiagnosticDescriptor InlineFluentValidationChain = new(
		DiagnosticIds.PUBLY0005,
		"Use shared JsonElementRules helpers",
		"Replace inline FluentValidation chains on JsonElement getters with JsonElementRules "
			+ "helpers",
		"PublyApp.Validation",
		DiagnosticSeverity.Hidden,
		isEnabledByDefault: false,
		description: "Inline FluentValidation rule chains that call built-in validation "
			+ "operators directly on JsonElement getters duplicate shared logic and should "
			+ "use JsonElementRules extension methods instead.");
	/// <summary>
	/// PUBLY0007 — enforce staff-handler authorization invariants by requiring service calls in staff
	/// handlers to use *ForStaff service variants when available. Staff variants are defined as
	/// sibling methods suffixed with <c>ForStaff</c>, usually by inserting it before <c>Async</c>.
	/// <c>isEnabledByDefault: false</c> keeps this rule dormant until enabled in configuration.
	/// </summary>
	public static readonly DiagnosticDescriptor StaffHandlerServiceVariant = new(
		DiagnosticIds.PUBLY0007,
		"Use the staff service variant in staff handlers",
		"Call the staff service variant when available in staff handlers",
		"PublyApp.Authorization",
		DiagnosticSeverity.Hidden,
		isEnabledByDefault: false,
		description: "Staff handler code paths should call service methods suffixed with "
			+ "ForStaff when present (for example, GetTenantByIdForStaffAsync) so tenant-scoped "
			+ "filtering in the base variant is not reused in staff contexts.");
	/// <summary>
	/// PUBLY0008 — disallow direct null equality checks and require pattern matching null checks
	/// (<c>x == null</c>/<c>x != null</c> -> <c>x is null</c>/<c>x is not null</c>) to enforce
	/// explicit nullability semantics.
	/// </summary>
	public static readonly DiagnosticDescriptor EqualityNullCheck = new(
		DiagnosticIds.PUBLY0008,
		"Use pattern matching for null checks",
		"Use 'is null' / 'is not null' pattern matching instead of direct null equality checks",
		"PublyApp.Nullability",
		DiagnosticSeverity.Hidden,
		isEnabledByDefault: false,
		description: "Prefer pattern-matching null checks to direct equality checks so null checks are "
			+ "explicit and aligned with the project's nullability conventions."
	);

	/// <summary>
	/// PUBLY0009 — disallow <c>TypedResults.Forbid()</c> in error paths. Per the repo RFC 7807
	/// conventions, all errors must be returned via <c>TypedProblems.*</c> (RFC 7807
	/// <c>application/problem+json</c>) rather than the framework <c>Forbid</c> result.
	/// <c>isEnabledByDefault: false</c> keeps this rule dormant until enabled in configuration.
	/// </summary>
	public static readonly DiagnosticDescriptor TypedResultsForbid = new(
		DiagnosticIds.PUBLY0009,
		"Avoid TypedResults.Forbid()",
		"Do not use 'TypedResults.Forbid()'; use 'TypedProblems.*' (RFC 7807) instead",
		"PublyApp.ErrorHandling",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "Error responses must be RFC 7807 'application/problem+json' returned via "
			+ "TypedProblems.* helpers. TypedResults.Forbid() bypasses the RFC 7807 contract and the "
			+ "frontend logout semantics tied to 401/403 handling.");

	/// <summary>
	/// PUBLY0010 — security regression guard: never pass a session-token value to a logger in any log
	/// level. Per the AGENTS.md "Do Not Regress" invariant, the <c>X-Session-Token</c> value (and any
	/// session-token value) must never be logged. Matching is deliberately conservative: it fires only
	/// on a logging call (<c>Log*</c>/<c>BeginScope</c> on an <c>*logger*</c>-shaped receiver) whose
	/// arguments reference the <c>SessionToken</c> identifier/member vocabulary or the literal
	/// <c>X-Session-Token</c> header name. It does NOT fire on generic terms like "token",
	/// "Authorization", or "csrf". <c>isEnabledByDefault: false</c> ships the analyzer dormant; the
	/// repo-root <c>.editorconfig</c> flips it to <c>warning</c> for enforcement.
	/// </summary>
	public static readonly DiagnosticDescriptor SessionTokenLogging = new(
		DiagnosticIds.PUBLY0010,
		"Do not log session-token values",
		"Do not pass a session-token value ('{0}') to a logger; session tokens must never be logged "
			+ "in any log level",
		"PublyApp.Security",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "Session tokens are secrets. Logging the X-Session-Token header value (or any "
			+ "value referenced via SessionToken identifiers/members) leaks credentials. Never pass a "
			+ "session-token value to a logger in any log level; log a non-sensitive identifier "
			+ "instead."
	);

	/// <summary>
	/// PUBLY0011 — requires every mapped Minimal API endpoint to have an
	/// explicit rate-limit disposition. Named policies may be declared on
	/// the endpoint or inherited from a local route group. Global-only and
	/// reason-bearing opt-out markers are the only alternatives.
	/// </summary>
	public static readonly DiagnosticDescriptor EndpointRateLimit = new(
		DiagnosticIds.PUBLY0011,
		"Declare endpoint rate limiting",
		"Endpoint mapping '{0}' must declare or inherit a named "
			+ "rate-limit policy, use WithGlobalRateLimitOnly(), "
			+ "or use WithRateLimitOptOut(\"reason\")",
		"PublyApp.Security",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "Every API endpoint must be protected by a named "
			+ "rate-limit policy or explicitly marked as global-only. "
			+ "Infrastructure opt-outs require a non-empty reason."
	);

	/// <summary>
	/// PUBLY0012 — requires eligible references to members of the nearest containing type to use
	/// an explicit instance or containing-type receiver. The descriptor is disabled by default; the root
	/// .editorconfig enables it as a warning (a build error under TreatWarningsAsErrors).
	/// </summary>
	public static readonly DiagnosticDescriptor ExplicitMemberAccess = new(
		DiagnosticIds.PUBLY0012,
		"Use explicit member access",
		"Qualify member access '{0}' with 'this.' or its containing type",
		"PublyApp.Style",
		DiagnosticSeverity.Hidden,
		isEnabledByDefault: false,
		description: "Eligible instance members should use this.Member and eligible static members "
			+ "should use the nearest containing type as an explicit receiver."
	);

	/// <summary>
	/// PUBLY0013 — a type marked with <c>[OnlyInjectedInto(...)]</c> may only be requested by the
	/// classes the attribute names. A port that several adapters implement is otherwise reachable
	/// from business code, which bypasses the registry that owns them. Unlike the other PUBLY
	/// rules this one is enabled by default at error severity: bypassing the registry is a
	/// correctness bug, not a style preference.
	/// </summary>
	public static readonly DiagnosticDescriptor OnlyInjectedInto = new(
		DiagnosticIds.PUBLY0013,
		"Restrict port injection to its registry",
		"'{0}' may only be injected into {1}",
		"PublyApp.Architecture",
		DiagnosticSeverity.Error,
		isEnabledByDefault: true,
		description: "A port implemented by several adapters must only be injected into the "
			+ "class(es) listed in [OnlyInjectedInto]; resolving it elsewhere bypasses the "
			+ "registry that routes networks to their adapter."
	);

	/// <summary>
	/// PUBLY0014 — an enum guard chain must not fall through on values it has not handled. The
	/// guide's « Prefer Guard Clauses Over Switch on Error Enums » shape ends with a guard that
	/// exits on the remaining values, so a refusal added later cannot be mistaken for success.
	/// <c>isEnabledByDefault: false</c> keeps the rule dormant until the repo-root .editorconfig
	/// opts in.
	/// </summary>
	public static readonly DiagnosticDescriptor GuardChain = new(
		DiagnosticIds.PUBLY0014,
		"Close enum guard chains on the remaining values",
		"Guard chain on '{0}' leaves enum values unhandled and falls through; add a final guard "
			+ "that exits on the rest",
		"PublyApp.Correctness",
		DiagnosticSeverity.Warning,
		isEnabledByDefault: false,
		description: "A chain of guard clauses on an enum value must either compare every declared "
			+ "member or end with a guard that exits for the remaining values. Otherwise a refusal "
			+ "added later silently takes the success path."
	);
}
