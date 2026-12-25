using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Aggregators.Webhooks;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Anonymous;

/// <summary>
/// Receives an aggregator's webhook. Every refusal is the same 404, so a caller without the
/// secret learns nothing, not even whether the connection exists.
/// </summary>
public sealed class ReceiveAggregatorWebhook {
	public static async Task<Results<Ok, AppNotFoundHttpResult>> Handle(
		[FromRoute] string kind,
		[FromRoute] string connectionId,
		HttpRequest request,
		[FromServices] AggregatorWebhookReceiver receiver,
		CancellationToken cancellationToken = default
	) {
		// The signature covers the raw bytes: read them before anything parses the body.
		using var body = new MemoryStream();
		await request.Body.CopyToAsync(body, cancellationToken);
		return await receiver.ReceiveAsync(
			kind, connectionId, body.ToArray(), request.Headers, cancellationToken
		)
			? TypedResults.Ok()
			: TypedProblems.NotFound("Aggregator not found", ResponseKeys.AggregatorNotFound);
	}
}
