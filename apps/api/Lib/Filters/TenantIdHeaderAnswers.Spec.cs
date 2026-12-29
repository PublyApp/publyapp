using System.Reflection;
using System.Text;
using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// Characterisation (#3100): a tenant endpoint reads the tenant id of the request (the tenant
/// header, parsed once by <see cref="TenantAuthFilter"/>) and every handler used to re-parse it
/// by hand. This spec fixes what a caller sees on EVERY tenant handler for a missing, empty,
/// malformed, all-zero, upper-case and braced id, so that moving the parse into one place
/// cannot change an answer. Upper-case and braced must answer exactly like the plain id, whatever
/// the handler does with a dummy request, so the handler-side parse is exercised too.
/// </summary>
public sealed partial class TenantIdHeaderAnswersSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantIdHeaderAnswersSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldAnswerTheSameOnEveryTenantHandlerWhateverTheShapeOfTheTenantId() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			Data.Seeding.SeedConstants.Tenants.AcmeName
		);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var endpoints = this._TenantHandlerEndpoints();
		endpoints.Should().HaveCountGreaterThan(40, "the sweep must not be vacuous");

		var offenders = new List<string>();
		var swept = 0;
		foreach (var (method, path) in endpoints) {
			var plain = await this._SendAsync(method, path, token, tenantId.ToString());
			// A throttled endpoint (small per-user bucket, e.g. password change) answers 429 before any filter.
			// POST /account/password validates its body before the tenant filters and never reads the tenant id.
			if (plain.StartsWith("429", StringComparison.Ordinal) || path == "/account/password"
				|| plain.Contains("Route not found", StringComparison.Ordinal)) {
				continue;
			}

			swept++;
			offenders.AddRange(await this._Differences(method, path, token, tenantId, plain));
		}

		swept.Should().BeGreaterThan(40, "throttled endpoints are skipped, not the sweep");
		offenders.Should().BeEmpty();
	}

	private async Task<List<string>> _Differences(
		HttpMethod method, string path, string token, Guid tenantId, string plain
	) {
		var found = new List<string>();
		var expected = new (string Name, string? Header, string Answer)[] {
			("missing", null, "400|tenant-id-required"),
			("empty", string.Empty, "400|tenant-id-required"),
			("malformed", "not-a-guid", "400|bad-request"),
			("all-zero", Guid.Empty.ToString(), "403|forbidden"),
			("upper-case", tenantId.ToString().ToUpperInvariant(), plain),
			("braced", $"{{{tenantId}}}", plain),
		};
		foreach (var (name, header, answer) in expected) {
			var got = await this._SendAsync(method, path, token, header);
			if (got.StartsWith("429", StringComparison.Ordinal)) {
				continue;
			}

			// Some endpoints validate their body before the tenant filters: that answer stays as it was.
			var bodyFirst = got == plain && plain.StartsWith("422|request-body-validation-failed", StringComparison.Ordinal);
			if (!got.StartsWith(answer, StringComparison.Ordinal) && !bodyFirst) {
				found.Add($"{method} {path} [{name}]: expected {answer}, got {got}");
			}
		}

		return found;
	}

	private async Task<string> _SendAsync(HttpMethod method, string path, string token, string? tenantHeader) {
		using var request = new HttpRequestMessage(method, path).WithSessionToken(token);
		if (tenantHeader is not null) {
			request.Headers.TryAddWithoutValidation(TestConstants.TenantIdHeader, tenantHeader);
		}

		if (method != HttpMethod.Get && method != HttpMethod.Delete) {
			request.Content = new StringContent("{}", Encoding.UTF8, "application/json");
		}

		using var response = await this._Http.SendAsync(request);
		var status = (int)response.StatusCode;
		return $"{status}|{await TenantIdHeaderAnswersSpec._ProblemSignatureAsync(response)}";
	}

	// translationKey + title + detail of a problem body; empty for anything else, so a 2xx body
	// that carries a timestamp or an id never makes two answers differ.
	private static async Task<string> _ProblemSignatureAsync(HttpResponseMessage response) {
		if (response.Content.Headers.ContentType?.MediaType?.Contains("problem", StringComparison.Ordinal) != true) {
			return string.Empty;
		}

		using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		var root = document.RootElement;
		string Read(string name) {
			return root.TryGetProperty(name, out var value) ? value.ToString() : string.Empty;
		}

		return $"{Read("translationKey")}|{Read("title")}|{Read("detail")}";
	}

	// Every endpoint whose handler lives in a tenant-surface handler namespace, with a dummy id
	// in each route parameter.
	private List<(HttpMethod Method, string Path)> _TenantHandlerEndpoints() {
		var source = this._Fixture.Factory.Services.GetRequiredService<EndpointDataSource>();
		var found = new List<(HttpMethod Method, string Path)>();
		foreach (var endpoint in source.Endpoints.OfType<RouteEndpoint>()) {
			var handler = endpoint.Metadata.GetMetadata<MethodInfo>();
			var verb = endpoint.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.FirstOrDefault();
			if (verb is not null
				&& handler?.DeclaringType?.Namespace?.EndsWith(".Handlers.Tenant", StringComparison.Ordinal) == true) {
				found.Add((new HttpMethod(verb), TenantIdHeaderAnswersSpec._Fill(endpoint.RoutePattern.RawText ?? string.Empty)));
			}
		}

		return [.. found.OrderBy(e => e.Path, StringComparer.Ordinal).ThenBy(e => e.Method.Method, StringComparer.Ordinal)];
	}

	private static string _Fill(string template) {
		return TenantIdHeaderAnswersSpec._RouteParameter().Replace(template, "00000000-0000-4000-8000-000000000001");
	}

	[System.Text.RegularExpressions.GeneratedRegex(@"\{[^}]+\}")]
	private static partial System.Text.RegularExpressions.Regex _RouteParameter();
}
