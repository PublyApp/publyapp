using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.SocialAccounts.Lib;

public static class DeliveryRouteWire {
	public static string Format(DeliveryRoute route) {
		return route switch {
			DeliveryRoute.Native => "native",
			DeliveryRoute.Aggregator => "aggregator",
			_ => throw new ArgumentOutOfRangeException(nameof(route), route, "Unhandled DeliveryRoute"),
		};
	}
}
