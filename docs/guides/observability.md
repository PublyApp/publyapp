# Observability: custom meters and job metrics

## What is exported, and where

OpenTelemetry export is attached by `ConfigureOpenTelemetry()` (`apps/api/Lib/Diagnostics/OpenTelemetryConfigExtensions.cs`) **only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set**. Today only the local Aspire AppHost sets it, so the metrics below are visible in the local Aspire dashboard. **Production has no collector yet**: nothing sets the variable there, so nothing leaves the process in production. Choosing a backend or collector is an owner decision, tracked in [#2790](https://github.com/PublyApp/publyapp/issues/2790). Until then the job counters keep their structured-log twins for log-based alerting.

## Adding a custom meter

Name every custom `Meter` (and `ActivitySource`) `PublyApp.<Area>`. The metrics pipeline subscribes with one wildcard, `AddMeter("PublyApp.*")` (`OpenTelemetryConfigExtensions.CustomTelemetryPattern`, shared with traces), so a new meter is exported with no registration and no list to update. A meter named outside `PublyApp.*` is not exported. `OpenTelemetryMetricsExportSpec` proves the job instruments and a probe meter `PublyApp.SpecProbe` reach an in-process exporter through that same pattern.

## Exported job metrics (meter `PublyApp.Jobs`)

The `JobsMetrics` instruments (counters, histograms, `jobs.last_success_at`) carry `instance` (the worker replica id, same value as `job_queue.locked_by`). Because it is `{MachineName}:{Guid}` per process, every restart opens a new series set per `instance x tag combination`: mind this cardinality once a production backend exists (a View dropping `instance` is the likely answer). The `JobQueueMonitorService` gauges carry no `instance` tag; they are told apart by the resource `service.instance.id`.

| Instrument                            | Type             | Tags                          | Meaning                                                                                           |
| ------------------------------------- | ---------------- | ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `jobs.claimed`                        | counter          | `job_type`                    | Jobs claimed by a worker                                                                          |
| `jobs.succeeded`                      | counter          | `job_type`                    | Handler completed successfully                                                                    |
| `jobs.retried`                        | counter          | `job_type`                    | Attempt failed, rescheduled with backoff                                                          |
| `jobs.dead_lettered`                  | counter          | `job_type`                    | Job moved to the dead-letter queue                                                                |
| `jobs.cancelled`                      | counter          | `job_type`                    | Job cancelled                                                                                     |
| `jobs.lease_lost`                     | counter          | `job_type`                    | Lease expired mid-run (undersized lease or stuck handler)                                         |
| `jobs.email_submit_failure`           | counter          | `email_kind`, `failure_class` | Email provider submit failed                                                                      |
| `jobs.listener_reconnects`            | counter          | none                          | Queue LISTEN connection re-established                                                            |
| `jobs.handler_duration`               | histogram (s)    | `job_type`, `outcome`         | Handler run time                                                                                  |
| `jobs.attempts_at_terminal`           | histogram        | `job_type`                    | Attempts used when a job reached a terminal state                                                 |
| `jobs.last_success_at`                | gauge (unix s)   | `job_type`                    | Last success per type; a stale value means the type stopped flowing                               |
| `jobs.due_depth`                      | observable gauge | `priority_class`              | Pending jobs due now                                                                              |
| `jobs.oldest_due_age_seconds`         | observable gauge | `priority_class`              | Age of the oldest due job                                                                         |
| `jobs.processing_over_lease`          | observable gauge | none                          | Processing jobs past their lease                                                                  |
| `jobs.dlq_size`                       | observable gauge | none                          | Dead-letter queue size (approximate)                                                              |
| `jobs.dlq_growth_1h`                  | observable gauge | none                          | Dead letters added in the last hour                                                               |
| `jobs.dlq.untriaged_missing`          | observable gauge | none                          | Dead letters without a triage record                                                              |
| `email.log_failures_1h`               | observable gauge | none                          | Failed email log rows in the last hour                                                            |
| `jobs.queue_dead_tuples`              | observable gauge | none                          | PostgreSQL dead tuples in `job_queue`                                                             |
| `jobs.prepared_state_overdue_seconds` | observable gauge | none                          | Prepared-state sweep lag; no value before the first sample                                        |
| `scheduler.leader_present`            | observable gauge | none                          | 1 if a scheduler leader exists, 0 if not; every replica reports; no value before the first sample |
| `scheduler.last_sync_at`              | observable gauge | none                          | Last scheduler sync (leader only)                                                                 |

Observable gauges read the latest sample taken every 60 s by `JobQueueMonitorService`, except `scheduler.last_sync_at`, which is read live. Create one `Meter` per name: two live meters with the same name publish two series of the same instruments.
