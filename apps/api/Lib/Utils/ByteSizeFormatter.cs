using System.Globalization;

namespace PublyApp.Api.Lib.Utils;

/// <summary>How a size is cut to a tenth of its unit.</summary>
public enum ByteRounding {
	/// <summary>Nearest tenth: a file's size (999 960 B reads "1 MB").</summary>
	Nearest,

	/// <summary>Floored tenth: a cap or a free amount never reads above the real one.</summary>
	Floor,
}

/// <summary>
/// The one byte-size text of the API (#2708): decimal units (1 KB = 1000 B),
/// "B/KB/MB/GB", invariant culture, one decimal at most. Mirrors the front's
/// <c>formatBytes</c> (English units) so a refusal text and a screen agree.
/// The rounding mode is <see cref="ByteRounding"/>; every refusal message goes through here.
/// </summary>
public static class ByteSizeFormatter {
	private static readonly string[] _Units = ["B", "KB", "MB", "GB"];

	public static string Format(long bytes, ByteRounding rounding = ByteRounding.Nearest) {
		var safe = Math.Max(0, bytes);
		var exponent = ByteSizeFormatter._UnitFor(safe);
		if (exponent == 0) {
			return $"{safe} B";
		}

		var value = ByteSizeFormatter._Round(safe, exponent, rounding);
		// A value that rounds up to 1000 carries into the next unit (999.96 KB -> 1 MB).
		while (value >= 1000 && exponent < ByteSizeFormatter._Units.Length - 1) {
			exponent++;
			value = ByteSizeFormatter._Round(safe, exponent, rounding);
		}

		return string.Create(
			CultureInfo.InvariantCulture, $"{value:0.#} {ByteSizeFormatter._Units[exponent]}"
		);
	}

	private static int _UnitFor(long bytes) {
		var exponent = 0;
		while (exponent < ByteSizeFormatter._Units.Length - 1 && bytes >= Math.Pow(1000, exponent + 1)) {
			exponent++;
		}

		return exponent;
	}

	private static double _Round(long bytes, int exponent, ByteRounding rounding) {
		var tenths = bytes / Math.Pow(1000, exponent) * 10;
		return rounding == ByteRounding.Floor
			? Math.Floor(tenths + 1e-9) / 10
			: Math.Round(tenths, MidpointRounding.AwayFromZero) / 10;
	}
}
