using System.Reflection;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.AuditLogs.Entities;

/// <summary>
/// Guard for the per-module audit action declarations (#2702): the stored values never
/// change, a value is declared once, and an audit action constant only lives inside a
/// module declaration (<c>Modules/&lt;Module&gt;/Audit/</c>).
/// </summary>
public sealed class AuditActionsDeclarationsSpec {
	// Frozen copy of every stored audit action value: persisted rows and filters rely on it.
	private static readonly string[] _FrozenValues = [
		"account.password.changed",
		"account.session.others_revoked",
		"account.session.revoked",
		"aggregator.account.imported",
		"aggregator.connection.removed",
		"aggregator.connection.saved",
		"aggregator.connection.tested",
		"auth.login.failed",
		"auth.login.succeeded",
		"impersonation.ended",
		"impersonation.started",
		"invitation.accepted",
		"invitation.created",
		"invitation.link-read",
		"invitation.resent",
		"invitation.revoked",
		"job.dead_letter.requeued",
		"job.dead_letter.triage.resolved",
		"job.system_job.cron_updated",
		"job.system_job.disabled",
		"job.system_job.enabled",
		"job.system_job.triggered",
		"post.created",
		"post.deleted",
		"post.publish-now.started",
		"post.updated",
		"publication.marked-published",
		"publication.rendition_reset",
		"publication.rendition_updated",
		"publication.rescheduled",
		"publication.retried",
		"publication.schedule.cancelled",
		"publication.scheduled",
		"socialaccount.connected",
		"socialaccount.disconnected",
		"socialaccount.projects.set",
		"socialaccount.reconnected",
		"socialaccount.visibility.set",
		"staff.role.bulk.deleted",
		"staff.role.created",
		"staff.role.deleted",
		"staff.role.permissions.assigned",
		"staff.role.permissions.unassigned",
		"staff.role.updated",
		"staff.role.user.assigned",
		"staff.role.user.unassigned",
		"staff.user.bulk.deleted",
		"staff.user.bulk.reactivated",
		"staff.user.bulk.suspended",
		"staff.user.deleted",
		"staff.user.email.updated",
		"staff.user.reactivated",
		"staff.user.suspended",
		"system.notice.created",
		"system.notice.deleted",
		"system.notice.updated",
		"tenant.bulk.deleted",
		"tenant.bulk.reactivated",
		"tenant.bulk.restored",
		"tenant.bulk.suspended",
		"tenant.created",
		"tenant.deleted",
		"tenant.invitation.accepted",
		"tenant.reactivated",
		"tenant.restored",
		"tenant.role.bulk.deleted",
		"tenant.role.created",
		"tenant.role.deleted",
		"tenant.role.permissions.assigned",
		"tenant.role.permissions.unassigned",
		"tenant.role.updated",
		"tenant.role.user.assigned",
		"tenant.role.user.unassigned",
		"tenant.suspended",
		"tenant.updated",
		"tenant.user.bulk.removed",
		"tenant.user.companies.assigned",
		"tenant.user.companies.bulk.reactivated",
		"tenant.user.companies.bulk.removed",
		"tenant.user.companies.bulk.suspended",
		"tenant.user.email.updated",
		"tenant.user.exported",
		"tenant.user.identity.reactivated",
		"tenant.user.identity.suspended",
		"tenant.user.reactivated",
		"tenant.user.removed",
		"tenant.user.suspended",
		"tenant.user.updated",
		"upload.asset.deleted",
		"upload.created",
	];

	[Fact]
	public void ItShouldKeepEveryStoredValueByteIdentical() {
		// Set equality: the registry's display order is not what this spec freezes.
		AuditActionsRegistry.All.Should().BeEquivalentTo(
			AuditActionsDeclarationsSpec._FrozenValues
		);
	}

	[Fact]
	public void ItShouldDeclareEachValueOnlyOnce() {
		var duplicated = AuditActionsRegistry.Declared()
			.GroupBy(entry => entry.Value)
			.Where(group => group.Count() > 1)
			.Select(group => group.Key);

		duplicated.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldFindEveryAuditActionDeclarationInItsModuleAuditNamespace() {
		var declarations = AuditActionsRegistry.Declared()
			.Select(entry => entry.Declaration)
			.Distinct()
			.ToList();

		declarations.Should().NotBeEmpty();
		declarations.Where(type => !(type.Namespace ?? "").EndsWith(".Audit", StringComparison.Ordinal)
			|| !(type.Namespace ?? "").StartsWith("PublyApp.Api.Modules.", StringComparison.Ordinal))
			.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldRefuseAnAuditActionsClassOutsideTheDeclarations() {
		var strays = typeof(AuditActionsRegistry).Assembly.GetTypes()
			.Where(type => !type.IsNested
				&& type.Name.EndsWith("AuditActions", StringComparison.Ordinal)
				&& type.GetCustomAttribute<AuditActionsDeclarationAttribute>() is null)
			.Select(type => type.FullName);

		strays.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldRefuseAnAuditActionConstantOutsideTheDeclarations() {
		var known = AuditActionsRegistry.All.ToHashSet();
		var declared = AuditActionsRegistry.Declared()
			.Select(entry => entry.Declaration)
			.ToHashSet();

		var strays = typeof(AuditActionsRegistry).Assembly.GetTypes()
			.Where(type => !AuditActionsDeclarationsSpec._IsInside(type, declared))
			.SelectMany(type => type
				.GetFields(BindingFlags.Public | BindingFlags.NonPublic
					| BindingFlags.Static | BindingFlags.DeclaredOnly)
				.Where(field => field.IsLiteral && field.FieldType == typeof(string)
					&& known.Contains((field.GetRawConstantValue() as string ?? "")))
				.Select(field => type.FullName + "." + field.Name));

		strays.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldNameEachConstantAfterItsStoredValue() {
		var mismatched = AuditActionsRegistry.Declared()
			.SelectMany(entry => AuditActionsDeclarationsSpec._Paths(entry.Declaration, ""))
			.Where(pair => AuditActionsDeclarationsSpec._Normalize(pair.Path)
				!= AuditActionsDeclarationsSpec._Normalize(pair.Value))
			.Select(pair => pair.Path + " = " + pair.Value);

		mismatched.Should().BeEmpty();
	}

	private static bool _IsInside(Type type, HashSet<Type> declared) {
		for (var current = type; current is not null; current = current.DeclaringType) {
			if (declared.Contains(current)) {
				return true;
			}
		}

		return false;
	}

	private static string _Normalize(string text) {
		return text.Replace(".", "").Replace("_", "").Replace("-", "").ToLowerInvariant();
	}

	// Path of nested class and constant names under a declaration, next to the stored value.
	private static IEnumerable<(string Path, string Value)> _Paths(Type type, string prefix) {
		foreach (var field in type.GetFields(BindingFlags.Public | BindingFlags.Static)
			.Where(f => f.IsLiteral && f.FieldType == typeof(string))) {
			yield return (prefix + field.Name, (field.GetRawConstantValue() as string ?? ""));
		}

		foreach (var nested in type.GetNestedTypes(BindingFlags.Public)) {
			foreach (var entry in AuditActionsDeclarationsSpec._Paths(nested, prefix + nested.Name + ".")) {
				yield return entry;
			}
		}
	}
}
