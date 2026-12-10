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
/// Issue #2788: the job-engine metrics must actually leave the process. Behavioural proof
/// in two halves: (1) a real metrics pipeline built with <see cref="ApiMeters.AddApiMeters"/>
/// exports the job instruments; (2) every <c>PublyApp.*</c> meter that exists in the
/// process is listed in <see cref="ApiMeters.All"/>, so a new meter created without being
/// catalogued turns this spec red (no source scanning involved).
/// </summary>
public sealed class ApiMetersRegistrationSpec {
	private const string _OwnMeterPrefix = "PublyApp.";

	[Fact]
	public void ItShouldExportTheJobMetricsThroughTheMetricsPipeline() {
		var exported = new List<string>();
		using var provider = Sdk.CreateMeterProviderBuilder()
			.AddApiMeters()
			.AddReader(new BaseExportingMetricReader(new CollectingExporter(exported)))
			.Build();

		var metrics = new JobsMetrics(new JobWorkerInstance(), NullLogger<JobsMetrics>.Instance);
		using var monitor = new JobQueueMonitorService(
			new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(),
			NullLogger<JobQueueMonitorService>.Instance,
			new SchedulerSyncState()
		);
		metrics.Claimed("spec-job");
		metrics.HandlerDuration("spec-job", "succeeded", 0.5);

		provider.ForceFlush().Should().BeTrue();

		exported.Should().Contain(
			["jobs.claimed", "jobs.handler_duration", "jobs.dlq_size"],
			"counters, histograms and the monitor's observable gauges all live on the registered PublyApp.Jobs meter"
		);
	}

	[Fact]
	public void ItShouldCatalogueEveryCustomMeterCreatedInTheProcess() {
		// Touch the meter owners so their meters exist, then ask the runtime which meters
		// are alive: a meter missing from the catalogue is silently never exported.
		_ = new JobsMetrics(new JobWorkerInstance(), NullLogger<JobsMetrics>.Instance);

		var live = new HashSet<string>();
		using var listener = new MeterListener();
		listener.InstrumentPublished = (instrument, _) => {
			if (instrument.Meter.Name.StartsWith(ApiMetersRegistrationSpec._OwnMeterPrefix, StringComparison.Ordinal)) {
				live.Add(instrument.Meter.Name);
			}
		};
		listener.Start();

		live.Should().NotBeEmpty();
		live.Should().BeSubsetOf(
			ApiMeters.All,
			"every custom meter must be listed in ApiMeters.All or its metrics never reach OpenTelemetry"
		);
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
