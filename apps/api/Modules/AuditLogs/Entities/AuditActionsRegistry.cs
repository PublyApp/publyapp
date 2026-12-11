using System.Collections.Immutable;
using System.Reflection;

namespace PublyApp.Api.Modules.AuditLogs.Entities;

public static class AuditActionsRegistry {
	// Each module declares the audit actions it writes in a static class marked
	// [AuditActionsDeclaration] (Modules/<Module>/Audit/). The registry walks those
	// declarations once, so filter validation and the staff action-picker endpoint
	// follow the modules without a second manual registration step.
	private static readonly ImmutableArray<string> _CachedAll =
		[.. AuditActionsRegistry.Declared()
			.Select(entry => entry.Value)
			.Distinct()
			.Order()];

	private static readonly ImmutableHashSet<string> _CachedKnownSet =
		[.. AuditActionsRegistry._CachedAll];

	public static IReadOnlyList<string> All {
		get {
			return AuditActionsRegistry._CachedAll;
		}
	}

	// Audit action keys are canonical persisted values; keep
	// validation case-sensitive rather than accepting case
	// variants.
	public static bool IsKnown(string action) {
		return AuditActionsRegistry._CachedKnownSet.Contains(action);
	}

	/// <summary>
	/// The single walk over the module declarations: every <c>const string</c> of every
	/// marked class and of the classes nested in it, with the declaring class. Not
	/// de-duplicated, so a guard can see a value declared twice.
	/// </summary>
	public static IReadOnlyList<(Type Declaration, string Value)> Declared() {
		return [.. typeof(AuditActionsRegistry).Assembly
			.GetTypes()
			.Where(type => !type.IsNested
				&& type.GetCustomAttribute<AuditActionsDeclarationAttribute>() is not null)
			.SelectMany(declaration => AuditActionsRegistry._Constants(declaration)
				.Select(value => (declaration, value)))];
	}

	private static IEnumerable<string> _Constants(Type type) {
		var own = type
			.GetFields(BindingFlags.Public | BindingFlags.Static)
			.Where(field => field.IsLiteral && field.FieldType == typeof(string))
			.Select(field => field.GetRawConstantValue() as string)
			.OfType<string>();
		return own.Concat(type.GetNestedTypes(BindingFlags.Public)
			.SelectMany(AuditActionsRegistry._Constants));
	}
}
