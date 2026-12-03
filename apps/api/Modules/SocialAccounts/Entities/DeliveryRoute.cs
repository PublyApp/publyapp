namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>Directly (<see cref="Native"/>) or through an aggregator (<see cref="Aggregator"/>).</summary>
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
