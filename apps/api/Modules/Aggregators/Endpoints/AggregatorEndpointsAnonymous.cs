using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Aggregators.Handlers.Anonymous;

namespace PublyApp.Api.Modules.Aggregators.Endpoints;

public static class AggregatorEndpointsAnonymous {
	// Zernio cuts a payload at about 125 KB.
	private const int _MaxBodyBytes = 256 * 1024;

	public static IEndpointRouteBuilder MapAggregatorEndpointsAnonymous(this IEndpointRouteBuilder app) {
		app.MapPost(Routes.Aggregators.Anonymous.Webhook, ReceiveAggregatorWebhook.Handle)
			.WithName("ReceiveAggregatorWebhook")
			.RequireRateLimiting(ApiRateLimitPolicies.AggregatorWebhook)
			.WithMetadata(new RequestSizeLimitAttribute(AggregatorEndpointsAnonymous._MaxBodyBytes))
			// Called by the aggregator, never by our own client.
			.ExcludeFromDescription();
		return app;
	}
}
