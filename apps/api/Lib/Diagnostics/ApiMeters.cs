using OpenTelemetry.Metrics;

namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// The single catalogue of every custom <see cref="System.Diagnostics.Metrics.Meter"/> the
/// API defines (issue #2788). A meter only leaves the process if the OpenTelemetry metrics
/// pipeline subscribes to its name, so the names live here once: the meters take their name
/// from these constants and <see cref="AddApiMeters"/> registers <see cref="All"/>, so there
/// is no per-meter wiring to forget.
/// </summary>
/// <remarks>
/// Adding a meter: add a constant, list it in <see cref="All"/>, and create the meter with
/// that constant. <c>ApiMetersRegistrationSpec</c> fails when a <c>PublyApp.*</c> meter is
/// created without being listed.
/// </remarks>
public static class ApiMeters {
	/// <summary>Job engine signals (<c>JobsMetrics</c>, <c>JobQueueMonitorService</c>).</summary>
	public const string Jobs = "PublyApp.Jobs";

	/// <summary>Every meter name registered with the OpenTelemetry metrics pipeline.</summary>
	public static IReadOnlyList<string> All { get; } = [ApiMeters.Jobs];

	/// <summary>Subscribes the metrics pipeline to every meter in <see cref="All"/>.</summary>
	public static MeterProviderBuilder AddApiMeters(this MeterProviderBuilder metrics) {
		return metrics.AddMeter([.. ApiMeters.All]);
	}
}
