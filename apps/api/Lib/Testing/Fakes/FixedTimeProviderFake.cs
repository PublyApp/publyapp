namespace PublyApp.Api.Lib.Testing.Fakes;

/// <summary>A clock stopped at one instant.</summary>
internal sealed class FixedTimeProviderFake : TimeProvider {
	private readonly DateTimeOffset _Now;

	public FixedTimeProviderFake(DateTimeOffset now) {
		this._Now = now;
	}

	public override DateTimeOffset GetUtcNow() {
		return this._Now;
	}
}
