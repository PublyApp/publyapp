using FluentAssertions;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #2701 guard: a file under <c>Modules/*/Entities/</c> declares its own entity and nothing
/// else. Wire formatters, query helpers and constant catalogues live in the module's
/// <c>Lib/</c> or <c>Services/</c> folder (see api-module-structure). The scan is syntactic
/// (Roslyn): a hit is any class, struct, record, interface or delegate (top-level or nested)
/// whose name is not the file name, and any static class even when it is named like the file
/// (a static class is a catalogue or helper, never an entity). Enums are allowed next to their
/// owning entity. <see cref="_AllowedExtraTypes"/> is a ratchet: it holds the seven catalogues
/// that predate the rule, is pinned to that exact set, and entries can only be removed.
/// </summary>
public sealed class EntityFileSingleTypeGuardSpec {
	private static readonly string[] _AllowedExtraTypes = [
		"Modules/AuditLogs/Entities/AuditActions.cs::AuditActions",
		"Modules/AuditLogs/Entities/AuditActionsRegistry.cs::AuditActionsRegistry",
		"Modules/Jobs/Entities/JobDeadLetterEvents.cs::JobDeadLetterEvents",
		"Modules/Messaging/Entities/EmailEvidenceSource.cs::EmailEvidenceSource",
		"Modules/Messaging/Entities/EmailLogActorKinds.cs::EmailLogActorKinds",
		"Modules/Messaging/Entities/EmailLogEvents.cs::EmailLogEvents",
		"Modules/Roles/Entities/SystemRoleNames.cs::SystemRoleNames",
	];

	[Fact]
	public void ItShouldFindNoForeignTypeInAnyEntityFile() {
		var unexpected = EntityFileSingleTypeGuardSpec._Hits(ApiSourceRoot.Find())
			.Where(entry => !EntityFileSingleTypeGuardSpec._AllowedExtraTypes.Contains(entry))
			.OrderBy(entry => entry, StringComparer.Ordinal);

		string.Join('\n', unexpected).Should().BeEmpty(
			"an entity file declares only its entity (enums aside); move other types and static catalogues to Lib/ or Services/ (#2701)"
		);
	}

	[Fact]
	public void ItShouldKeepTheAllowListToTheKnownSetAndOnlyForTypesThatStillExist() {
		// Pinned: adding an entry fails here. Remove an entry when its type moves out.
		EntityFileSingleTypeGuardSpec._AllowedExtraTypes.Should().HaveCount(7);
		EntityFileSingleTypeGuardSpec._AllowedExtraTypes.Should().OnlyHaveUniqueItems();

		var hits = EntityFileSingleTypeGuardSpec._Hits(ApiSourceRoot.Find()).ToHashSet(StringComparer.Ordinal);
		EntityFileSingleTypeGuardSpec._AllowedExtraTypes
			.Where(entry => !hits.Contains(entry))
			.Should().BeEmpty("a fixed exception must leave the allow-list");
	}

	[Fact]
	public void ItShouldReportNestedSiblingStaticAndDelegateTypesButNotEnums() {
		const string source = """
			public enum Status { A }
			public class Foo {
				public static class Prefix { }
			}
			public static class FooWire { }
			public record struct FooKey(int Id);
			public delegate void FooChanged(Foo foo);
			""";

		EntityFileSingleTypeGuardSpec.ForeignTypes(source, "Foo")
			.Should().BeEquivalentTo("Prefix", "FooWire", "FooKey", "FooChanged");
		EntityFileSingleTypeGuardSpec.ForeignTypes("public enum Only { A }", "Only").Should().BeEmpty();
		EntityFileSingleTypeGuardSpec.ForeignTypes("public static class Names { }", "Names")
			.Should().BeEquivalentTo("Names");
	}

	public static IReadOnlyList<string> ForeignTypes(string source, string fileStem) {
		var root = CSharpSyntaxTree.ParseText(source).GetRoot();

		var types = root.DescendantNodes().OfType<TypeDeclarationSyntax>()
			.Where(type => type.Identifier.ValueText != fileStem
				|| type.Modifiers.Any(modifier => modifier.IsKind(SyntaxKind.StaticKeyword)))
			.Select(type => type.Identifier.ValueText);
		var delegates = root.DescendantNodes().OfType<DelegateDeclarationSyntax>()
			.Select(declaration => declaration.Identifier.ValueText);

		return types.Concat(delegates).ToList();
	}

	private static IEnumerable<string> _Hits(string apiRoot) {
		return ApiSourceRoot.ModuleEntityFiles(apiRoot)
			.SelectMany(file => EntityFileSingleTypeGuardSpec
				.ForeignTypes(File.ReadAllText(file), Path.GetFileNameWithoutExtension(file))
				.Select(name => EntityFileSingleTypeGuardSpec._Key(apiRoot, file, name)));
	}

	private static string _Key(string apiRoot, string file, string typeName) {
		return Path.GetRelativePath(apiRoot, file).Replace('\\', '/') + "::" + typeName;
	}
}
