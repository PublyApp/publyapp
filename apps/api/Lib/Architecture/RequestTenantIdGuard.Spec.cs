using FluentAssertions;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #3100 guard: the tenant id of the request is parsed in one place,
/// <see cref="IRequestAuthContext.GetRequiredTenantId"/>. A handler or service in <c>Modules/</c> that
/// parses <c>authContext.TenantId</c> by hand fails here. There is no allow-list: every copy was
/// moved, so the list of exceptions is empty and can only stay empty.
/// Syntactic scan: it reads a <c>Guid.TryParse</c> / <c>Guid.Parse</c> call whose first argument is a
/// member access named <c>TenantId</c> on an identifier containing "auth" (authContext,
/// requestAuthContext). Blind spots: another name for the context, and a copy through a local
/// (<c>var raw = authContext.TenantId; Guid.TryParse(raw, ...)</c>).
/// </summary>
public sealed class RequestTenantIdGuardSpec {
	[Fact]
	public void ItShouldFindNoHandWrittenParseOfTheRequestTenantId() {
		var apiRoot = ApiSourceRoot.Find();
		var hits = Directory
			.EnumerateFiles(Path.Combine(apiRoot, "Modules"), "*.cs", SearchOption.AllDirectories)
			.Where(file => !file.EndsWith(".Spec.cs", StringComparison.Ordinal))
			.SelectMany(file => RequestTenantIdGuardSpec._Scan(
				Path.GetRelativePath(apiRoot, file).Replace('\\', '/'),
				File.ReadAllText(file)
			))
			.ToList();

		hits.Should().BeEmpty(
			"the tenant id of the request is read with authContext.GetRequiredTenantId(); never parse it again"
		);
	}

	[Fact]
	public void ItShouldCatchAHandWrittenParseAndIgnoreTheRest() {
		const string source = """
			class C {
				void M() {
					var a = Guid.TryParse(authContext.TenantId, out var t);
					var b = Guid.Parse(requestAuthContext.TenantId);
					var c = Guid.TryParse(tenantId, out var r);
					var d = Guid.TryParse(authContext.UserId, out var u);
					var e = authContext.GetRequiredTenantId();
				}
			}
			""";

		RequestTenantIdGuardSpec._Scan("C.cs", source).Should().HaveCount(2);
	}

	private static List<string> _Scan(string file, string source) {
		return CSharpSyntaxTree.ParseText(source).GetRoot()
			.DescendantNodes()
			.OfType<InvocationExpressionSyntax>()
			.Where(call => call.Expression is MemberAccessExpressionSyntax {
				Expression: IdentifierNameSyntax { Identifier.Text: "Guid" },
				Name.Identifier.Text: "TryParse" or "Parse",
			})
			.Where(call => call.ArgumentList.Arguments.FirstOrDefault()?.Expression
				is MemberAccessExpressionSyntax {
					Expression: IdentifierNameSyntax identifier,
					Name.Identifier.Text: "TenantId",
				}
				&& identifier.Identifier.Text.Contains("auth", StringComparison.OrdinalIgnoreCase))
			.Select(call => $"{file}:{call.GetLocation().GetLineSpan().StartLinePosition.Line + 1}")
			.ToList();
	}
}
