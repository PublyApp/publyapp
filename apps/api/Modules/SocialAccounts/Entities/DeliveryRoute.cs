namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>Directly (<see cref="Native"/>) or through an aggregator (<see cref="Aggregator"/>).</summary>
public enum DeliveryRoute {
	Native = 0,
	Aggregator = 1,
}
