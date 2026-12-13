using FluentAssertions;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// Runs a CLI entrypoint exactly as <c>Program.Main</c> dispatches it and returns the exit
/// code it set, restoring <see cref="Environment.ExitCode"/> so a probe result never leaks
/// into the test runner's own exit status.
/// </summary>
internal static class CliExitCode {
	public static int Run(Func<bool> run) {
		var originalExitCode = Environment.ExitCode;
		try {
			run().Should().BeTrue("the CLI must handle its own command");
			return Environment.ExitCode;
		} finally {
			Environment.ExitCode = originalExitCode;
		}
	}
}
