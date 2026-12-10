using System.Diagnostics.Metrics;

using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using OpenTelemetry;
using OpenTelemetry.Metrics;

using PublyApp.Api.Infrastructure.Jobs;

using Xunit;

namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// Issue #2788: custom meters named <c>PublyApp.*</c> must reach the metrics pipeline with no
/// per-meter wiring. The pipeline here subscribes with the same
/// <see cref="OpenTelemetryConfigExtensions.CustomTelemetryPattern"/> the production
/// composition uses, and an in-process exporter observes what leaves it.
/// </summary>
public sealed class OpenTelemetryMetricsExportSpec {
	[Fact]
	public void ItShouldExportTheJobMetricsThroughTheMetricsPipeline() {
		var exported = OpenTelemetryMetricsExportSpec._Collect(() => {
			var metrics = new JobsMetrics(new JobWorkerInstance(), NullLogger<JobsMetrics>.Instance);
			var monitor = new JobQueueMonitorService(
				new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(),
				NullLogger<JobQueueMonitorService>.Instance,
				new SchedulerSyncState()
			);
			metrics.Claimed("spec-job");
			metrics.HandlerDuration("spec-job", "succeeded", 0.5);
			return monitor;
		});

		exported.Should().Contain(
			["jobs.claimed", "jobs.handler_duration", "jobs.dlq_size"],
			"counters, histograms and the monitor's observable gauges all sit on a PublyApp.* meter"
		);
	}

	[Fact]
	public void ItShouldExportAnyNewMeterNamedUnderThePublyAppPrefix() {
		var exported = OpenTelemetryMetricsExportSpec._Collect(() => {
			var probe = new Meter("PublyApp.SpecProbe");
			probe.CreateCounter<long>("spec_probe.hits").Add(1);
			return probe;
		});

		exported.Should().Contain("spec_probe.hits");
	}

	// Builds the pipeline, runs the arrange step (which creates meters), flushes, disposes
	// whatever the step returned, and returns the exported instrument names.
	private static List<string> _Collect(Func<IDisposable> arrange) {
		var exported = new List<string>();
		using var provider = Sdk.CreateMeterProviderBuilder()
			.AddMeter(OpenTelemetryConfigExtensions.CustomTelemetryPattern)
			.AddReader(new BaseExportingMetricReader(new CollectingExporter(exported)))
			.Build();

		using var owner = arrange();
		provider.ForceFlush().Should().BeTrue();
		return exported;
	}

	private sealed class CollectingExporter : BaseExporter<Metric> {
		private readonly List<string> _Sink;

		public CollectingExporter(List<string> sink) {
			this._Sink = sink;
		}

		public override ExportResult Export(in Batch<Metric> batch) {
			foreach (var metric in batch) {
				this._Sink.Add(metric.Name);
			}

			return ExportResult.Success;
		}
	}
}
