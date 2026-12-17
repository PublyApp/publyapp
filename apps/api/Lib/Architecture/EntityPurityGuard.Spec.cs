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
/// not the database; JSON attributes too. The shared bases in <c>Data/BaseAttributes.cs</c> are
/// scanned the same way (their mapping lives in <c>BaseAttributesMapping</c>).
/// There is no allow-list and no exception: any hit fails.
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

	[Fact]
	public void ItShouldFindNoMappingAttributeOrEfCoreUsingOnAnyEntity() {
		var apiRoot = ApiSourceRoot.Find();
		var actual = EntityPurityGuardSpec._EntityFiles(apiRoot)
			.Select(file => (
				File: Path.GetRelativePath(apiRoot, file).Replace('\\', '/'),
				Hits: EntityPurityGuardSpec.CountHits(File.ReadAllText(file))
			))
			.Where(entry => entry.Hits > 0)
			.ToDictionary(entry => entry.File, entry => entry.Hits, StringComparer.Ordinal);

		var problems = actual
			.OrderBy(entry => entry.Key, StringComparer.Ordinal)
			.Select(entry => $"{entry.Key}: {entry.Value} mapping attribute(s)/EF Core using(s); move them to its IEntityTypeConfiguration<T>");

		string.Join('\n', problems).Should().BeEmpty(
			"entities under Modules/*/Entities and the shared base classes must not carry EF Core mapping attributes or EF Core usings (#2690)"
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

		var moduleEntities = Directory.EnumerateFiles(modulesRoot, "*.cs", SearchOption.AllDirectories)
			.Where(file => Path.GetRelativePath(modulesRoot, file).Replace('\\', '/').Split('/') is [_, "Entities", ..])
			.Where(file => !file.EndsWith(".Spec.cs", StringComparison.Ordinal)
				&& !file.EndsWith("Configuration.cs", StringComparison.Ordinal));

		return moduleEntities.Append(Path.Combine(apiRoot, "Data", "BaseAttributes.cs"));
	}
}
