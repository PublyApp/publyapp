using FluentAssertions;

using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #2701 guard: a file under <c>Modules/*/Entities/</c> declares its own type and nothing
/// else. Wire formatters, constant catalogues, query helpers and value records live in their
/// own file in the module's <c>Lib/</c> or <c>Services/</c> folder (see api-module-structure).
/// The scan is syntactic (Roslyn) over every non-spec file of those folders: any class,
/// struct, record or interface (top-level or nested) whose name is not the file name is a hit.
/// Enums are allowed next to their owning entity. <see cref="_AllowedExtraTypes"/> is an exact
/// allow-list that may only shrink; it is empty today.
/// </summary>
public sealed class EntityFileSingleTypeGuardSpec {
	private static readonly HashSet<string> _AllowedExtraTypes = new(StringComparer.Ordinal);

	[Fact]
	public void ItShouldFindNoForeignTypeInAnyEntityFile() {
		var apiRoot = ApiSourceRoot.Find();
		var actual = EntityFileSingleTypeGuardSpec._EntityFiles(apiRoot)
			.SelectMany(file => EntityFileSingleTypeGuardSpec.ForeignTypes(File.ReadAllText(file), Path.GetFileNameWithoutExtension(file))
				.Select(name => Path.GetRelativePath(apiRoot, file).Replace('\\', '/') + "::" + name))
			.Where(entry => !EntityFileSingleTypeGuardSpec._AllowedExtraTypes.Contains(entry))
			.OrderBy(entry => entry, StringComparer.Ordinal);

		string.Join('\n', actual).Should().BeEmpty(
			"an entity file declares only its entity (enums aside); move other types to their own file in Lib/ or Services/ (#2701)"
		);
	}

	[Fact]
	public void ItShouldReportNestedAndSiblingTypesButNotEnums() {
		const string source = """
			public enum Status { A }
			public class Foo {
				public static class Prefix { }
			}
			public static class FooWire { }
			public record struct FooKey(int Id);
			""";

		EntityFileSingleTypeGuardSpec.ForeignTypes(source, "Foo")
			.Should().BeEquivalentTo("Prefix", "FooWire", "FooKey");
		EntityFileSingleTypeGuardSpec.ForeignTypes("public enum Only { A }", "Only").Should().BeEmpty();
	}

	[Fact]
	public void ItShouldNotListAnAllowedTypeThatNoLongerExists() {
		var apiRoot = ApiSourceRoot.Find();
		var stale = EntityFileSingleTypeGuardSpec._AllowedExtraTypes
			.Where(entry => !EntityFileSingleTypeGuardSpec._EntityFiles(apiRoot)
				.Any(file => EntityFileSingleTypeGuardSpec.ForeignTypes(File.ReadAllText(file), Path.GetFileNameWithoutExtension(file))
					.Any(name => entry == Path.GetRelativePath(apiRoot, file).Replace('\\', '/') + "::" + name)));

		stale.Should().BeEmpty("a fixed exception must leave the allow-list");
	}

	public static IReadOnlyList<string> ForeignTypes(string source, string fileStem) {
		return CSharpSyntaxTree.ParseText(source).GetRoot()
			.DescendantNodes()
			.OfType<TypeDeclarationSyntax>()
			.Select(type => type.Identifier.ValueText)
			.Where(name => name != fileStem)
			.ToList();
	}

	private static IEnumerable<string> _EntityFiles(string apiRoot) {
		var modulesRoot = Path.Combine(apiRoot, "Modules");

		return Directory.EnumerateFiles(modulesRoot, "*.cs", SearchOption.AllDirectories)
			.Where(file => Path.GetRelativePath(modulesRoot, file).Replace('\\', '/').Split('/') is [_, "Entities", ..])
			.Where(file => !file.EndsWith(".Spec.cs", StringComparison.Ordinal));
	}
}
