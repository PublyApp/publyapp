using System.Data;
using System.Security.Cryptography;
using System.Text;

using Microsoft.EntityFrameworkCore;

using Npgsql;

using PublyApp.Api.Data.DbContext;

namespace PublyApp.Api.Lib.RateLimiting;

/// <summary>
/// Postgres-backed fixed-window counters (#953). Every acquisition is one atomic
/// conditional UPSERT on a row keyed by (policy_name, partition_key_hash,
/// window_started_at); the row-level lock on the conflicting tuple serialises
/// concurrent replicas, so N processes share exactly one budget per partition and
/// over-admission is impossible by construction — the same argument the upload
/// byte budgets use (<c>upload_budgets</c>, #807). Connections are borrowed from
/// the scoped <see cref="AppDbContext"/> (never from POSTGRES_CONNECTION_STRING
/// directly) so integration-test hosts automatically see their per-class test
/// database.
///
/// Failure handling: five consecutive store failures for one policy open its
/// circuit breaker for 30 s; while open, acquisitions for that policy do not dial
/// Postgres at all (no timeout amplification during an outage). Partitions within
/// one policy share its breaker, while unrelated policies have independent
/// breakers. After the cooldown a single probe request is let through (half-open):
/// a success closes the breaker, a failure re-opens it immediately. Every failed
/// acquisition applies its policy's fail mode —
/// <see cref="CounterFailModes.MustFailClosed"/> policies reject, the rest admit.
///
/// Housekeeping: touching a key deletes that key's superseded window rows; a
/// process-wide sweep runs at most once per minute and deletes rows older than
/// the largest configured window. No hosted service, no Quartz job.
/// </summary>
internal sealed partial class PostgresRateLimitCounterAdapter
	: IRateLimitCounterStore {
	private const int _CommandTimeoutSeconds = 5;
	internal const int BreakerFailureThreshold = 5;
	internal static readonly TimeSpan BreakerCooldown =
		TimeSpan.FromSeconds(30);
	internal static readonly TimeSpan SweepInterval =
		TimeSpan.FromMinutes(1);

	private enum BreakerState {
		Closed,
		Open,
		HalfOpen,
	}

	private sealed class BreakerStateData {
		public BreakerState State { get; set; } = BreakerState.Closed;
		public int ConsecutiveFailures { get; set; }
		public DateTimeOffset OpenedAt { get; set; }
	}

	private readonly IServiceScopeFactory _ScopeFactory;
	private readonly TimeProvider _TimeProvider;
	private readonly ILogger<PostgresRateLimitCounterAdapter> _Logger;
	private readonly TimeSpan _MaxWindow;

	private readonly object _Guard = new();
	// Policy names are route-owned and finite. Deliberately do not key breaker
	// state by attacker-controlled partition keys, which could grow this map
	// without bound and weaken the outage protection net.
	private readonly Dictionary<string, BreakerStateData> _BreakerStates =
		new(StringComparer.Ordinal);
	private DateTimeOffset _LastSweepAt;

	public PostgresRateLimitCounterAdapter(
		IServiceScopeFactory scopeFactory,
		ILogger<PostgresRateLimitCounterAdapter> logger,
		ApiRateLimitSettings apiSettings,
		AnonymousAuthRateLimitSettings anonymousAuthSettings,
		TimeProvider? timeProvider = null
	) {
		this._ScopeFactory = scopeFactory;
		this._TimeProvider = timeProvider ?? TimeProvider.System;
		this._Logger = logger;
		this._MaxWindow = Enumerable
			.Empty<TimeSpan>()
			.Append(TimeSpan.FromSeconds(apiSettings.Global.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.AnonymousOther.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.Authenticated.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.HeavySearch.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.Bulk.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.TenantBulk.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.Email.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.TenantEmail.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.Export.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.TenantExport.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.Upload.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.SocialConnect.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.AggregatorSetup.WindowSeconds))
			.Append(TimeSpan.FromSeconds(apiSettings.CredentialChange.WindowSeconds))
			.Append(TimeSpan.FromSeconds(anonymousAuthSettings.PerIp.WindowSeconds))
			.Append(TimeSpan.FromSeconds(anonymousAuthSettings.PerEmail.WindowSeconds))
			.Append(TimeSpan.FromSeconds(
				anonymousAuthSettings.PasswordResetPerEmail.WindowSeconds
			))
			.Max();
	}

	public async Task<CounterLeaseResult> AcquireAsync(
		string policyName,
		string partitionKey,
		int permitLimit,
		TimeSpan window,
		int permitCount,
		DateTimeOffset utcNow
	) {
		if (!this._TryEnterClosedBreaker(policyName)) {
			return PostgresRateLimitCounterAdapter._ApplyFailMode(policyName);
		}

		try {
			await using var scope = this._ScopeFactory.CreateAsyncScope();
			var dbContext = scope.ServiceProvider
				.GetRequiredService<AppDbContext>();
			// Borrow only the scoped context's connection (test hosts override its
			// provider); every command auto-commits so the accounting UPSERT persists
			// immediately — a wrapping transaction would let a later rollback undo
			// permits other replicas already observed.
			var connection = dbContext.Database.GetDbConnection()
				is not NpgsqlConnection npgsql
				? throw new NotSupportedException(
					"PostgresRateLimitCounterAdapter requires an "
						+ "Npgsql-backed AppDbContext; "
						+ "the configured provider is "
						+ dbContext.Database.ProviderName
				)
				: npgsql;
			if (connection.State != ConnectionState.Open) {
				await connection.OpenAsync();
			}

			// #1546: Window start is computed by Postgres from its own clock
			// (floor(EXTRACT(EPOCH FROM now())) truncated to the window boundary),
			// not from the app's clock. Two replicas with NTP drift therefore land
			// in the same aligned window and share one budget row.
			var upsert = await PostgresRateLimitCounterAdapter._UpsertCounterAsync(
				connection,
				policyName,
				partitionKey,
				window,
				permitCount,
				permitLimit
			);

			if (upsert is not null) {
				await PostgresRateLimitCounterAdapter._DeleteSupersededWindowsAsync(
					connection,
					policyName,
					partitionKey,
					upsert.Value.WindowStartedAt
				);
			}
			await this._MaybeSweepExpiredAsync(connection, utcNow);

			this._RecordSuccess(policyName);
			return upsert is not null
				? CounterLeaseResult.Granted(upsert.Value.PermitCount)
				: CounterLeaseResult.Rejected();
		} catch (Exception exception) when (
			exception is NpgsqlException
				or DbUpdateException
				or InvalidOperationException
				or NotSupportedException
		) {
			this._RecordFailure(policyName);
			this._LogAcquisitionFailed(exception, policyName);
			return PostgresRateLimitCounterAdapter._ApplyFailMode(policyName);
		}
	}

	public ValueTask DisposeAsync() {
		return ValueTask.CompletedTask;
	}

	/// <summary>
	/// Aligns the timestamp down to a whole multiple of the window length, giving
	/// every replica the identical window start for rollover without shared clocks
	/// beyond normal NTP.
	/// </summary>
	internal static DateTimeOffset GetWindowStart(
		DateTimeOffset utcNow,
		TimeSpan window
	) {
		var ticksInWindow = window.Ticks;
		var windowIndex = utcNow.UtcTicks / ticksInWindow;
		return new DateTimeOffset(
			windowIndex * ticksInWindow,
			TimeSpan.Zero
		);
	}

	/// <summary>
	/// Partition keys embed resolved client IPs, normalised emails, session-ID
	/// fingerprints and tenant IDs; they are stored only as truncated SHA-256
	/// hashes so the table never becomes a PII side-channel (same stance as the
	/// throttle logs).
	/// </summary>
	internal static string HashPartitionKey(string partitionKey) {
		var hash = SHA256.HashData(
			Encoding.UTF8.GetBytes(partitionKey)
		);
		return Convert.ToHexString(hash)[..32];
	}

	private readonly record struct UpsertResult(
		long PermitCount,
		DateTimeOffset WindowStartedAt
	);

	private static async Task<UpsertResult?> _UpsertCounterAsync(
		NpgsqlConnection connection,
		string policyName,
		string partitionKey,
		TimeSpan window,
		int permitCount,
		int permitLimit
	) {
		await using var command = connection.CreateCommand();
		command.CommandTimeout = PostgresRateLimitCounterAdapter._CommandTimeoutSeconds;
		var windowSeconds = (long)window.TotalSeconds;
		// #1546: window_started_at is computed by Postgres from its own clock
		// (floor(EXTRACT(EPOCH FROM now())) truncated to the window boundary), not from the app clock. This guarantees every
		// replica — even with NTP drift — lands in the same aligned window and
		// shares exactly one counter row, eliminating silent budget splitting.
		command.CommandText = """
			INSERT INTO rate_limit_counters
				(policy_name, partition_key_hash, window_started_at, permit_count)
			VALUES (
				$1, $2,
				to_timestamp(floor(EXTRACT(EPOCH FROM now()) / $4::double precision) * $4::double precision),
				$3
			)
			ON CONFLICT (policy_name, partition_key_hash, window_started_at) DO UPDATE
				SET permit_count = rate_limit_counters.permit_count + EXCLUDED.permit_count
				WHERE rate_limit_counters.permit_count + EXCLUDED.permit_count <= $5
			RETURNING permit_count, window_started_at
			""";
		PostgresRateLimitCounterAdapter._AddParameter(command, policyName);
		PostgresRateLimitCounterAdapter._AddParameter(command, PostgresRateLimitCounterAdapter.HashPartitionKey(partitionKey));
		PostgresRateLimitCounterAdapter._AddParameter(command, (long)permitCount);
		PostgresRateLimitCounterAdapter._AddParameter(command, windowSeconds);
		PostgresRateLimitCounterAdapter._AddParameter(command, (long)permitLimit);

		await using var reader = await command.ExecuteReaderAsync();
		if (await reader.ReadAsync()) {
			return new UpsertResult(
				reader.GetInt64(0),
				reader.GetFieldValue<DateTimeOffset>(1)
			);
		}

		return null;
	}

	private static void _AddParameter(
		NpgsqlCommand command,
		object value
	) {
		var parameter = command.CreateParameter();
		parameter.Value = value;
		command.Parameters.Add(parameter);
	}

	private static async Task _DeleteSupersededWindowsAsync(
		NpgsqlConnection connection,
		string policyName,
		string partitionKey,
		DateTimeOffset currentWindowStart
	) {
		await using var command = connection.CreateCommand();
		command.CommandTimeout = PostgresRateLimitCounterAdapter._CommandTimeoutSeconds;
		command.CommandText = """
			DELETE FROM rate_limit_counters
			WHERE policy_name = $1
				AND partition_key_hash = $2
				AND window_started_at < $3
			""";
		PostgresRateLimitCounterAdapter._AddParameter(command, policyName);
		PostgresRateLimitCounterAdapter._AddParameter(command, PostgresRateLimitCounterAdapter.HashPartitionKey(partitionKey));
		PostgresRateLimitCounterAdapter._AddParameter(command, currentWindowStart.UtcDateTime);

		await command.ExecuteNonQueryAsync();
	}

	private async Task _MaybeSweepExpiredAsync(
		NpgsqlConnection connection,
		DateTimeOffset utcNow
	) {
		lock (this._Guard) {
			if (
				this._LastSweepAt != default
				&& utcNow - this._LastSweepAt < PostgresRateLimitCounterAdapter.SweepInterval
			) {
				return;
			}

			this._LastSweepAt = utcNow;
		}

		try {
			await using var command = connection.CreateCommand();
			command.CommandTimeout = PostgresRateLimitCounterAdapter._CommandTimeoutSeconds;
			command.CommandText = """
				DELETE FROM rate_limit_counters
				WHERE window_started_at < $1
				""";
			PostgresRateLimitCounterAdapter._AddParameter(command, utcNow.UtcDateTime - this._MaxWindow);

			await command.ExecuteNonQueryAsync();
		} catch (Exception exception) when (
			exception is NpgsqlException or InvalidOperationException
		) {
			// The acquisition itself succeeded; a lapsed-housekeeping miss must not
			// flip the breaker or fail the request. The next sweep retries.
			this._LogSweepFailed(exception);
		}
	}

	private static CounterLeaseResult _ApplyFailMode(string policyName) {
		return CounterFailModes.MustFailClosed(policyName)
			? CounterLeaseResult.Rejected()
			: CounterLeaseResult.FailedStore();
	}

	private bool _TryEnterClosedBreaker(string policyName) {
		lock (this._Guard) {
			if (!this._BreakerStates.TryGetValue(policyName, out var breaker)) {
				breaker = new BreakerStateData();
				this._BreakerStates.Add(policyName, breaker);
			}

			switch (breaker.State) {
				case BreakerState.Closed:
					return true;
				case BreakerState.HalfOpen:
					// One probe at a time; everyone else rides the fail modes.
					return false;
				case BreakerState.Open:
				default:
					break;
			}

			if (
				this._TimeProvider.GetUtcNow() - breaker.OpenedAt
				< PostgresRateLimitCounterAdapter.BreakerCooldown
			) {
				return false;
			}

			breaker.State = BreakerState.HalfOpen;
			this._LogBreakerProbing(policyName);
			return true;
		}
	}

	private void _RecordSuccess(string policyName) {
		lock (this._Guard) {
			if (this._BreakerStates.TryGetValue(policyName, out var breaker)) {
				breaker.State = BreakerState.Closed;
				breaker.ConsecutiveFailures = 0;
			}
		}
	}

	private void _RecordFailure(string policyName) {
		lock (this._Guard) {
			if (!this._BreakerStates.TryGetValue(policyName, out var breaker)) {
				breaker = new BreakerStateData();
				this._BreakerStates.Add(policyName, breaker);
			}

			breaker.ConsecutiveFailures++;
			if (
				breaker.State == BreakerState.HalfOpen
				|| breaker.ConsecutiveFailures >= PostgresRateLimitCounterAdapter.BreakerFailureThreshold
			) {
				breaker.State = BreakerState.Open;
				breaker.OpenedAt = this._TimeProvider.GetUtcNow();
				this._LogBreakerOpened(
					policyName,
					breaker.ConsecutiveFailures,
					(int)PostgresRateLimitCounterAdapter.BreakerCooldown.TotalSeconds
				);
			}
		}
	}

	private void _LogAcquisitionFailed(
		Exception exception,
		string policyName
	) {
		LoggerMessages.LogAcquisitionFailed(this._Logger, exception, policyName);
	}

	private void _LogBreakerOpened(
		string policyName,
		int failureCount,
		int cooldownSeconds
	) {
		LoggerMessages.LogBreakerOpened(this._Logger, policyName, failureCount, cooldownSeconds);
	}

	private void _LogBreakerProbing(string policyName) {
		LoggerMessages.LogBreakerProbing(this._Logger, policyName);
	}

	private void _LogSweepFailed(Exception exception) {
		LoggerMessages.LogSweepFailed(this._Logger, exception);
	}

	private static partial class LoggerMessages {
		[LoggerMessage(
			Level = LogLevel.Error,
			Message = "Rate-limit counter store acquisition failed; applying policy fail mode for {PolicyName}"
		)]
		internal static partial void LogAcquisitionFailed(
			ILogger logger,
			Exception exception,
			string policyName
		);

		[LoggerMessage(
			Level = LogLevel.Warning,
			Message = "Rate-limit counter store circuit breaker opened for {PolicyName} after {FailureCount} consecutive failures; acquisitions stop dialling Postgres for {CooldownSeconds}s"
		)]
		internal static partial void LogBreakerOpened(
			ILogger logger,
			string policyName,
			int failureCount,
			int cooldownSeconds
		);

		[LoggerMessage(
			Level = LogLevel.Information,
			Message = "Rate-limit counter store breaker cooldown elapsed for {PolicyName}; probing with one request"
		)]
		internal static partial void LogBreakerProbing(ILogger logger, string policyName);

		[LoggerMessage(
			Level = LogLevel.Warning,
			Message = "Rate-limit counter store housekeeping sweep failed; will retry next interval"
		)]
		internal static partial void LogSweepFailed(ILogger logger, Exception exception);
	}
}
