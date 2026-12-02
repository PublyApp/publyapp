using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Tenant;

public sealed class ListAggregatorAccountsForTenantResponse {
	public required IReadOnlyList<AggregatorAccountItem> Accounts { get; init; }
}

/// <summary>
/// The « Importer depuis {aggregator} » listing: the organisation's platform accounts as
/// the aggregator sees them. A platform missing from
/// <see cref="EnabledAggregatedPlatforms"/> is returned unsupported, never importable.
/// </summary>
public sealed class ListAggregatorAccountsForTenant {
	public static async Task<Results<
		Ok<ListAggregatorAccountsForTenantResponse>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppProviderUnavailableHttpResult
	>> Handle(
		[FromRoute] string kind,
		[FromServices] AggregatorConnectionService connectionService,
		CancellationToken cancellationToken = default
	) {
		var parsedKind = AggregatorKindWire.Parse(kind);
		if (parsedKind is not { } aggregatorKind || !connectionService.IsKnown(aggregatorKind)) {
			return TypedProblems.NotFound("Aggregator not found", ResponseKeys.AggregatorNotFound);
		}

		var result = await connectionService.ListAccountsAsync(aggregatorKind, cancellationToken);
		switch (result) {
			case ListAggregatorAccountsResult.NotFound:
				return TypedProblems.NotFound(
					"No key saved for this aggregator", ResponseKeys.AggregatorConnectionNotFound
				);
			case ListAggregatorAccountsResult.Rejected rejected:
				return TypedProblems.BadRequest(rejected.Cause, ResponseKeys.AggregatorKeyRefused);
			case ListAggregatorAccountsResult.Unreachable unreachable:
				return TypedProblems.ProviderUnavailable(
					unreachable.Cause, ResponseKeys.ProviderUnreachable
				);
			case ListAggregatorAccountsResult.Success success:
				return TypedResults.Ok(new ListAggregatorAccountsForTenantResponse {
					Accounts = success.Accounts,
				});
			default:
				throw new InvalidOperationException(
					$"Unhandled ListAggregatorAccountsResult kind '{result.GetType().Name}'."
				);
		}
	}
}
