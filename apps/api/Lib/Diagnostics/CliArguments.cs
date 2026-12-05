namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// First-argument dispatch guard shared by the in-assembly CLI probes, so a convention change
/// (a flag spelling, a <c>--flag=value</c> form, a <c>--</c> terminator) has a single home for
/// them. Only the first argument selects a command, exactly as those probes have always
/// behaved. Deliberate exception: <see cref="CanaryBootLogProbe"/> honours its flag in ANY
/// position and scans <c>args</c> itself, because it is an opt-in test hook the shipped
/// <c>Program.Main</c> must recognise wherever the harness places it.
/// </summary>
public static class CliArguments {
	/// <summary>Returns true iff <paramref name="args"/> requests <paramref name="flag"/>.</summary>
	public static bool IsRequested(string[] args, string flag) {
		return args.Length > 0
			&& args[0].Equals(flag, StringComparison.Ordinal);
	}
}
