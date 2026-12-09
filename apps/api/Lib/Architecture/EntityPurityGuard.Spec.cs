using FluentAssertions;

using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #2690 guard: an entity class under <c>Modules/*/Entities/</c> is a plain data type. Its
/// database mapping (table, column names, keys, indexes, foreign keys, ignored members)
/// lives in the <c>IEntityTypeConfiguration&lt;T&gt;</c> next to it, never in attributes or
/// in EF Core types on the entity. The scan is syntactic (Roslyn) over every non-spec,
/// non-configuration file of those folders and counts two kinds of hit: an attribute from
/// <see cref="_MappingAttributes"/> and a <c>using</c> of <c>Microsoft.EntityFrameworkCore*</c>
/// or <c>System.ComponentModel.DataAnnotations.Schema</c>.
/// Kept on purpose: pure validation attributes (<c>[EmailAddress]</c> on <c>User</c>) and the
/// <c>System.ComponentModel.DataAnnotations</c> namespace, because they describe input rules,
/// not the database; JSON attributes too. <c>BaseAttributes</c> (in <c>Data/</c>, not in an
/// <c>Entities/</c> folder) still carries its <c>[Key]</c>/<c>[Column]</c> attributes: it is the
/// shared base of every entity and moves with the last batch.
/// The allow-list is exact (file + hit count) and can only shrink: an entry whose file has fewer
/// or more hits than listed fails, a file with hits and no entry fails, a missing file fails.
/// Migrating a module means deleting its entries.
/// </summary>
public sealed class EntityPurityGuardSpec {
	private static readonly HashSet<string> _MappingAttributes = new(StringComparer.Ordinal) {
		"Table",
		"Index",
		"Column",
		"Key",
		"PrimaryKey",
		"ForeignKey",
		"Owned",
		"Precision",
		"NotMapped",
		"DatabaseGenerated",
		"InverseProperty",
		"Comment",
		"Keyless",
		"EntityTypeConfiguration"
	};

	private const string _SchemaNamespace = "System.ComponentModel.DataAnnotations.Schema";

	private const string _EfCoreNamespace = "Microsoft.EntityFrameworkCore";

	// Modules not migrated yet (#2690). Delete an entry when its file is clean; never add one.
	private static readonly Dictionary<string, int> _NotMigrated = new(StringComparer.Ordinal) {
		["Modules/Aggregators/Entities/AggregatorConnection.cs"] = 9,
		["Modules/Impersonations/Entities/ImpersonationSessionEnd.cs"] = 6,
		["Modules/Jobs/Entities/JobDeadLetter.cs"] = 28,
		["Modules/Jobs/Entities/JobDeadLetterEvent.cs"] = 10,
		["Modules/Jobs/Entities/JobQueueItem.cs"] = 21,
		["Modules/Jobs/Entities/SystemJobDefinition.cs"] = 8,
		["Modules/Jobs/Entities/SystemJobOccurrence.cs"] = 6,
		["Modules/Messaging/Entities/EmailLog.cs"] = 19,
		["Modules/Messaging/Entities/EmailLogEvidenceEvent.cs"] = 12,
		["Modules/Messaging/Entities/EmailPreparedSend.cs"] = 7,
		["Modules/Permissions/Entities/Permission.cs"] = 10,
		["Modules/Posts/Entities/Post.cs"] = 7,
		["Modules/Posts/Entities/PostMediaAsset.cs"] = 12,
		["Modules/Posts/Entities/PostSegment.cs"] = 6,
		["Modules/Posts/Entities/PostSegmentMediaAsset.cs"] = 13,
		["Modules/Projects/Entities/Project.cs"] = 9,
		["Modules/Publishing/Entities/Publication.cs"] = 19,
		["Modules/Publishing/Entities/PublicationSegmentResult.cs"] = 8,
		["Modules/Publishing/Entities/PublishAttempt.cs"] = 12,
		["Modules/Publishing/Entities/Rendition.cs"] = 6,
		["Modules/RateLimiting/Entities/RateLimitCounter.cs"] = 8,
		["Modules/Roles/Entities/Role.cs"] = 11,
		["Modules/Roles/Entities/RolePermission.cs"] = 6,
		["Modules/SocialAccounts/Entities/OAuthAppRegistration.cs"] = 12,
		["Modules/SocialAccounts/Entities/OAuthState.cs"] = 13,
		["Modules/SocialAccounts/Entities/SocialAccount.cs"] = 18,
		["Modules/SocialAccounts/Entities/SocialAccountProject.cs"] = 6,
		["Modules/SystemNotices/Entities/SystemNotice.cs"] = 11,
		["Modules/Tenants/Entities/Tenant.cs"] = 18,
		["Modules/Tenants/Entities/TenantStatusHistory.cs"] = 11,
		["Modules/Uploads/Entities/UploadAsset.cs"] = 10,
		["Modules/Uploads/Entities/UploadBudget.cs"] = 9,
		["Modules/Users/Entities/User.cs"] = 16,
		["Modules/Users/Entities/UserAccount.cs"] = 12,
		["Modules/Users/Entities/UserAccountRole.cs"] = 6
	};

	[Fact]
	public void ItShouldFindNoMappingAttributeOrEfCoreUsingOutsideTheAllowList() {
		var apiRoot = ApiSourceRoot.Find();
		var actual = EntityPurityGuardSpec._EntityFiles(apiRoot)
			.Select(file => (
				File: Path.GetRelativePath(apiRoot, file).Replace('\\', '/'),
				Hits: EntityPurityGuardSpec.CountHits(File.ReadAllText(file))
			))
			.Where(entry => entry.Hits > 0)
			.ToDictionary(entry => entry.File, entry => entry.Hits, StringComparer.Ordinal);

		var problems = new List<string>();
		foreach (var (file, hits) in actual.OrderBy(entry => entry.Key, StringComparer.Ordinal)) {
			if (!EntityPurityGuardSpec._NotMigrated.TryGetValue(file, out var allowed)) {
				problems.Add($"{file}: {hits} mapping attribute(s)/EF Core using(s); move them to its IEntityTypeConfiguration<T>");
			} else if (allowed != hits) {
				problems.Add($"{file}: allow-list says {allowed}, file has {hits}; update the entry (it may only go down) or delete it at 0");
			}
		}

		foreach (var file in EntityPurityGuardSpec._NotMigrated.Keys.Except(actual.Keys, StringComparer.Ordinal)) {
			problems.Add($"{file}: allow-listed but clean or missing; delete the entry");
		}

		string.Join('\n', problems).Should().BeEmpty(
			"entities under Modules/*/Entities must not carry EF Core mapping attributes or EF Core usings (#2690)"
		);
	}

	[Fact]
	public void ItShouldCountAttributesAndUsingsInASyntacticScan() {
		const string source = """
			using System.ComponentModel.DataAnnotations;
			using System.ComponentModel.DataAnnotations.Schema;
			using Microsoft.EntityFrameworkCore;
			using Microsoft.EntityFrameworkCore.Metadata.Builders;

			[Table("x")]
			[Microsoft.EntityFrameworkCore.IndexAttribute("a")]
			public class X {
				[Column("a"), EmailAddress]
				public string A { get; set; }
				[EmailAddress]
				[System.Text.Json.Serialization.JsonIgnore]
				public string B { get; set; }
			}
			""";

		// 3 usings (Schema, EFCore, EFCore.Metadata.Builders) + Table + Index + Column = 6.
		EntityPurityGuardSpec.CountHits(source).Should().Be(6);
		EntityPurityGuardSpec.CountHits("public class Y { public int Id { get; set; } }").Should().Be(0);
	}

	public static int CountHits(string source) {
		var root = CSharpSyntaxTree.ParseText(source).GetRoot();

		var usings = root.DescendantNodes().OfType<UsingDirectiveSyntax>()
			.Select(directive => directive.Name?.ToString() ?? string.Empty)
			.Count(name => name == EntityPurityGuardSpec._SchemaNamespace
				|| name == EntityPurityGuardSpec._EfCoreNamespace
				|| name.StartsWith(EntityPurityGuardSpec._EfCoreNamespace + ".", StringComparison.Ordinal));

		var attributes = root.DescendantNodes().OfType<AttributeSyntax>()
			.Select(attribute => EntityPurityGuardSpec._SimpleName(attribute.Name))
			.Count(name => EntityPurityGuardSpec._MappingAttributes.Contains(name));

		return usings + attributes;
	}

	private static string _SimpleName(NameSyntax name) {
		var simple = name switch {
			QualifiedNameSyntax qualified => qualified.Right.Identifier.ValueText,
			SimpleNameSyntax plain => plain.Identifier.ValueText,
			_ => name.ToString()
		};

		return simple.EndsWith("Attribute", StringComparison.Ordinal) && simple.Length > "Attribute".Length
			? simple[..^"Attribute".Length]
			: simple;
	}

	private static IEnumerable<string> _EntityFiles(string apiRoot) {
		var modulesRoot = Path.Combine(apiRoot, "Modules");

		return Directory.EnumerateFiles(modulesRoot, "*.cs", SearchOption.AllDirectories)
			.Where(file => Path.GetRelativePath(modulesRoot, file).Replace('\\', '/').Split('/') is [_, "Entities", ..])
			.Where(file => !file.EndsWith(".Spec.cs", StringComparison.Ordinal)
				&& !file.EndsWith("Configuration.cs", StringComparison.Ordinal));
	}
}
