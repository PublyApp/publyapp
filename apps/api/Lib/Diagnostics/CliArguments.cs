namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// The one arg guard every in-assembly CLI probe dispatches through, so a convention change
/// (a flag spelling, a <c>--flag=value</c> form, a <c>--</c> terminator) has a single home.
/// Only the first argument selects a command, exactly as the probes have always behaved.
/// </summary>
public static class CliArguments {
	/// <summary>Returns true iff <paramref name="args"/> requests <paramref name="flag"/>.</summary>
	public static bool IsRequested(string[] args, string flag) {
		return args.Length > 0
			&& args[0].Equals(flag, StringComparison.Ordinal);
	}
}
