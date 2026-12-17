using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

using Xunit;

namespace PublyApp.Api.Lib.Filters;

public sealed class CheckRequiredHeaderFilterSpec {
	private const string _HeaderName = "X-Test-Header";

	private static (TestHeaderFilter Filter, RequestAuthContext AuthContext, DefaultHttpContext Http)
		_Create() {
		var authContext = new RequestAuthContext();
		var services = new ServiceCollection()
			.AddSingleton<IRequestAuthContext>(authContext)
			.BuildServiceProvider();
		var httpContext = new DefaultHttpContext { RequestServices = services };
		return (new TestHeaderFilter(), authContext, httpContext);
	}

	[Fact]
	public async Task ItShouldPreferTheAuthContextValueOverTheHeader() {
		var (filter, authContext, httpContext) = CheckRequiredHeaderFilterSpec._Create();
		authContext.SessionToken = "from-context";
		httpContext.Request.Headers[CheckRequiredHeaderFilterSpec._HeaderName] = "from-header";
		var nextCalled = false;
		EndpointFilterDelegate next = _ => {
			nextCalled = true;
			return ValueTask.FromResult<object?>("next");
		};

		var result = await filter.InvokeAsync(
			new TestInvocationContext(httpContext),
			next
		);

		result.Should().Be("next");
		nextCalled.Should().BeTrue();
		authContext.SessionToken.Should().Be("from-context");
	}

	[Fact]
	public async Task ItShouldFallBackToTheHeaderAndWriteItBack() {
		var (filter, authContext, httpContext) = CheckRequiredHeaderFilterSpec._Create();
		httpContext.Request.Headers[CheckRequiredHeaderFilterSpec._HeaderName] = "from-header";

		var result = await filter.InvokeAsync(
			new TestInvocationContext(httpContext),
			_ => ValueTask.FromResult<object?>("next")
		);

		result.Should().Be("next");
		authContext.SessionToken.Should().Be("from-header");
	}

	[Fact]
	public async Task ItShouldRejectAnEmptyHeaderWithoutCallingNext() {
		var (filter, _, httpContext) = CheckRequiredHeaderFilterSpec._Create();
		httpContext.Request.Headers[CheckRequiredHeaderFilterSpec._HeaderName] = "";
		var nextCalled = false;

		var result = await filter.InvokeAsync(
			new TestInvocationContext(httpContext),
			_ => {
				nextCalled = true;
				return ValueTask.FromResult<object?>("next");
			}
		);

		result.Should().BeAssignableTo<AppProblemHttpResult>();
		nextCalled.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldRejectAnAbsentHeaderWithTheSubclassProblem() {
		var (filter, _, httpContext) = CheckRequiredHeaderFilterSpec._Create();

		var result = await filter.InvokeAsync(
			new TestInvocationContext(httpContext),
			_ => ValueTask.FromResult<object?>("next")
		);

		var problem = result.Should().BeAssignableTo<AppProblemHttpResult>().Subject;
		await problem.ExecuteAsync(httpContext);
		httpContext.Response.StatusCode.Should().Be(StatusCodes.Status401Unauthorized);
	}

	private sealed class TestHeaderFilter : CheckRequiredHeaderFilter {
		protected override string HeaderName {
			get { return CheckRequiredHeaderFilterSpec._HeaderName; }
		}

		protected override string? ReadAuthContext(IRequestAuthContext authContext) {
			return authContext.SessionToken;
		}

		protected override void WriteAuthContext(
			IRequestAuthContext authContext,
			string value
		) {
			authContext.SessionToken = value;
		}

		protected override AppProblemHttpResult MissingValueProblem() {
			return TypedProblems.Unauthorized(
				"Missing test header",
				ResponseKeys.Unauthorized
			);
		}
	}

	private sealed class TestInvocationContext : EndpointFilterInvocationContext {
		public TestInvocationContext(HttpContext httpContext) {
			this.HttpContext = httpContext;
		}

		public override HttpContext HttpContext { get; }

		public override IList<object?> Arguments { get; } = [];

		public override T GetArgument<T>(int index) {
			return this.Arguments[index] is T value
				? value
				: throw new InvalidOperationException("Argument is not the requested type");
		}
	}
}
