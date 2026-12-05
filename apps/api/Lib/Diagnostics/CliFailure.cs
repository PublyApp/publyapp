namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// The one failure tail shared by the in-assembly CLI probes: report the cause on stderr
/// and fail. <see cref="Write"/> sets the process exit code to
/// <see cref="CliExitCodes.Failure"/> and reports the command as handled so
/// <c>Program.Main</c> returns without starting a host; <see cref="Exit"/> terminates
/// immediately for a probe whose refusal must stop the process before any host is built
/// (the boot-log probe's 78 = EX_CONFIG).
/// </summary>
public static class CliFailure {
	/// <summary>Writes <paramref name="cause"/> to stderr and returns true.</summary>
	public static bool Write(string cause) {
		Console.Error.WriteLine(cause);
		Environment.ExitCode = CliExitCodes.Failure;
		return true;
	}

	/// <summary>Writes <paramref name="cause"/> to stderr and terminates with the code.</summary>
	public static void Exit(string cause, int exitCode) {
		Console.Error.WriteLine(cause);
		Environment.Exit(exitCode);
	}
}
