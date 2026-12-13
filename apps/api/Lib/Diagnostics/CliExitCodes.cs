namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// The exit-code contract shared by the in-assembly CLI probes (Docker healthcheck
/// convention: 0 healthy/success, 1 not healthy/failure).
/// </summary>
public static class CliExitCodes {
	public const int Success = 0;
	public const int Failure = 1;
}
