using FluentAssertions;

using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #3100 guard: handlers and services in <c>Modules/</c> get the tenant id of the request from
/// <see cref="IRequestAuthContext.GetRequiredTenantId"/> and never read <c>authContext.TenantId</c>,
/// the raw header text, so they cannot parse or check it their own way. There is no allow-list.
/// Syntactic scan: any member access named <c>TenantId</c> on an identifier containing "auth".
/// Blind spot: a context under another name.
/// </summary>
public sealed class RequestTenantIdGuardSpec {
	[Fact]
	public void ItShouldFindNoReadOfTheRawTenantIdOfTheRequest() {
		var apiRoot = ApiSourceRoot.Find();
		var hits = Directory
			.EnumerateFiles(Path.Combine(apiRoot, "Modules"), "*.cs", SearchOption.AllDirectories)
			.Where(file => !file.EndsWith(".Spec.cs", StringComparison.Ordinal))
			.SelectMany(file => RequestTenantIdGuardSpec._Scan(
				Path.GetRelativePath(apiRoot, file).Replace('\\', '/'),
				File.ReadAllText(file)
			))
			.ToList();

		hits.Should().BeEmpty("read the tenant id of the request with authContext.GetRequiredTenantId()");
	}

	[Fact]
	public void ItShouldCatchAnyReadOfTheRawTenantIdAndIgnoreTheRest() {
		const string source = """
			class C {
				void M() {
					var a = Guid.TryParse(authContext.TenantId, out var t);
					var raw = requestAuthContext.TenantId;
					var c = tenantId;
					var d = authContext.UserId;
					var e = authContext.GetRequiredTenantId();
				}
			}
			""";

		RequestTenantIdGuardSpec._Scan("C.cs", source).Should().HaveCount(2);
	}

	private static List<string> _Scan(string file, string source) {
		return CSharpSyntaxTree.ParseText(source).GetRoot()
			.DescendantNodes()
			.OfType<MemberAccessExpressionSyntax>()
			.Where(access => access.Name.Identifier.Text == "TenantId"
				&& access.Expression is IdentifierNameSyntax identifier
				&& identifier.Identifier.Text.Contains("auth", StringComparison.OrdinalIgnoreCase))
			.Select(access => $"{file}:{access.GetLocation().GetLineSpan().StartLinePosition.Line + 1}")
			.ToList();
	}
}
