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
/// header, checked by <see cref="TenantAuthFilter"/>) and the handlers used to parse it again by
/// hand. This spec calls every tenant handler endpoint except the named skips with a missing,
/// empty, malformed, all-zero, upper-case and braced id, so that moving the read into one place
/// cannot change an answer. Upper-case and braced must answer like the plain id. Limits: the
/// requests carry a dummy id in each route parameter and an empty JSON object, so a handler that
/// answers 422 or 404 before the line under test is not exercised past it, and where the 422
/// comes for every shape of the id the test proves nothing about the id.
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

	// Skipped, with the reason. The first three never run; the others only when the bucket they share
	// has answered 429, which depends on timing, so the list is a ceiling: a skip outside it fails.
	// - POST /account/password: its own small rate bucket, and it needs a real body.
	// - the two image uploads: they take a multipart body, so the JSON request is not routed.
	// - the POST /social-accounts/... routes but /disconnect: they share a small rate bucket.
	private static readonly string[] _AlwaysSkipped = [
		"POST /account/password",
		"POST /posts/00000000-0000-4000-8000-000000000001/image",
		"POST /posts/00000000-0000-4000-8000-000000000001/segments/00000000-0000-4000-8000-000000000001/images",
	];

	[Fact]
	public async Task ItShouldAnswerTheSameOnTheTenantHandlerEndpointsWhateverTheShapeOfTheTenantId() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			Data.Seeding.SeedConstants.Tenants.AcmeName
		);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var endpoints = this._TenantHandlerEndpoints();
		endpoints.Should().HaveCountGreaterThan(40, "the sweep must not be vacuous");

		var offenders = new List<string>();
		var skipped = new List<string>();
		foreach (var (method, path) in endpoints) {
			var plain = await this._SendAsync(method, path, token, tenantId.ToString());
			if (plain.StartsWith("429", StringComparison.Ordinal)
				|| plain.Contains("Route not found", StringComparison.Ordinal)
				|| path == "/account/password") {
				skipped.Add($"{method} {path}");
				continue;
			}

			offenders.AddRange(await this._Differences(method, path, token, tenantId, plain, skipped));
		}

		// A new skip must be a decision.
		skipped.Should().Contain(TenantIdHeaderAnswersSpec._AlwaysSkipped);
		skipped.Except(TenantIdHeaderAnswersSpec._AlwaysSkipped)
			.Should().OnlyContain(skip => skip.StartsWith("POST /social-accounts/", StringComparison.Ordinal)
				&& !skip.EndsWith("/disconnect", StringComparison.Ordinal));
		offenders.Should().BeEmpty();
	}

	private async Task<List<string>> _Differences(
		HttpMethod method, string path, string token, Guid tenantId, string plain, List<string> skipped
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
				skipped.Add($"{method} {path}");
				continue;
			}

			// The framework binds the JSON body before any filter: a body without a required member is
			// answered 422 whatever the tenant id, and that answer stays as it was.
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
