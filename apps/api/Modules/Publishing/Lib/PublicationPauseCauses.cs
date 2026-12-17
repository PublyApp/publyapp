namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>
/// Plain-words causes stored on a Paused publication when the pause is not about the
/// provider or the account (#1488). Shown as-is: a Paused row with no reason code falls
/// back to its cause, and the category is RetryLater so the member can retry after the
/// organisation is back (the late post then goes out only on their decision).
/// </summary>
public static class PublicationPauseCauses {
	public const string OrganisationUnusable = "Organisation suspended or deleted";
}
