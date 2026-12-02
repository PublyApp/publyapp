namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>
/// How we reach a platform account: directly (<see cref="Native"/>) or through an
/// aggregator (<see cref="Aggregator"/>). Stored numerically; every existing row is
/// Native, and the route is a property of the account, not of the platform.
/// </summary>
public enum DeliveryRoute {
	Native = 0,
	Aggregator = 1,
}

public static class DeliveryRouteWire {
	public static string Format(DeliveryRoute route) {
		return route switch {
			DeliveryRoute.Native => "native",
			DeliveryRoute.Aggregator => "aggregator",
			_ => throw new ArgumentOutOfRangeException(nameof(route), route, "Unhandled DeliveryRoute"),
		};
	}
}
