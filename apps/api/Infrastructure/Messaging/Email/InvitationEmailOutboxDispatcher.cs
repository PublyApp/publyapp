using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Infrastructure.Messaging.Email;

/// <summary>
/// Delivers durable InvitationEmailOutbox rows written by invitation-creation handlers.
/// Runs on the host's own lifetime token (never a per-request CancellationToken), so a
/// client disconnect or request abort cannot lose a delivery — only a graceful host
/// shutdown pauses it, and any undelivered row is durably persisted and gets retried on
/// the next process start (round-5 API F3).
/// </summary>
public sealed class InvitationEmailOutboxDispatcher : BackgroundService {
	private static readonly TimeSpan _PollInterval = TimeSpan.FromSeconds(5);
	private const int _BatchSize = 20;

	// Public, not private: exercised directly by
	// InvitationEmailOutboxDispatcher.Spec.cs to prove retry/backoff/permanent-failure
	// behavior without depending on ExecuteAsync's poll timing (round-5 API F3, LAW 2).
	public const int MaxAttempts = 8;
	public const int MaxBackoffSeconds = 900;

	private readonly IServiceScopeFactory _ScopeFactory;
	private readonly IInvitationEmailOutboxSignal _Signal;
	private readonly ILogger<InvitationEmailOutboxDispatcher> _Logger;

	public InvitationEmailOutboxDispatcher(
		IServiceScopeFactory scopeFactory,
		IInvitationEmailOutboxSignal signal,
		ILogger<InvitationEmailOutboxDispatcher> logger
	) {
		this._ScopeFactory = scopeFactory;
		this._Signal = signal;
		this._Logger = logger;
	}

	protected override async Task ExecuteAsync(CancellationToken stoppingToken) {
		while (!stoppingToken.IsCancellationRequested) {
			try {
				await this.ProcessBatchAsync(stoppingToken);
			} catch (Exception ex) when (ex is not OperationCanceledException) {
				this._Logger.LogError(ex, "Invitation email outbox dispatch loop failed");
			}

			// Wakes early when a writer signals fresh rows; _PollInterval is only the
			// fallback that guarantees progress even if a signal is missed or a row
			// was left over from a process restart with nobody around to signal it.
			await this._Signal.WaitAsync(InvitationEmailOutboxDispatcher._PollInterval, stoppingToken);
		}
	}

	// A row claimed but never resolved (crashed process between claim and
	// send/save) becomes claimable again after this long (round-6 API F2).
	private static readonly TimeSpan _LeaseDuration = TimeSpan.FromMinutes(5);

	// Public: lets specs drive a single batch deterministically instead of racing
	// ExecuteAsync's poll loop (round-5 API F3, LAW 2).
	public async Task ProcessBatchAsync(CancellationToken stoppingToken) {
		using var scope = this._ScopeFactory.CreateScope();
		var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var staffEmails = scope.ServiceProvider.GetRequiredService<IStaffEmailService>();
		var tenantEmails = scope.ServiceProvider.GetRequiredService<ITenantEmailService>();

		var claimedIds = await InvitationEmailOutboxDispatcher.ClaimBatchAsync(dbContext, stoppingToken);
		if (claimedIds.Count == 0) {
			return;
		}

		var batch = await dbContext.InvitationEmailOutbox
			.Where(o => o.Id != null && claimedIds.Contains(o.Id.Value))
			.Include(o => o.Invitation)
			.OrderBy(o => o.CreatedAt)
			.ToListAsync(stoppingToken);

		foreach (var item in batch) {
			await this.SendOneAsync(dbContext, staffEmails, tenantEmails, item, stoppingToken);
		}
	}

	// Atomically claims up to _BatchSize rows in ONE statement — an UPDATE whose
	// WHERE targets a `SELECT ... FOR UPDATE SKIP LOCKED` subquery — so two
	// overlapping dispatcher instances (a rolling deployment's old and new
	// replicas, or two processes racing a poll tick) never both pick up the same
	// row and send a duplicate email (round-6 API F2). A single Postgres
	// statement is atomic on its own; no explicit transaction/second round trip
	// is needed, which also avoids any DateTime-precision ambiguity from trying
	// to re-read "the rows I just claimed" via a separate query. Also reclaims
	// rows abandoned by a dispatcher that crashed mid-lease.
	// Public: lets specs race concurrent claims directly (round-6 API F2, LAW 2).
	public static async Task<List<Guid>> ClaimBatchAsync(
		AppDbContext dbContext,
		CancellationToken stoppingToken
	) {
		var now = DateTime.UtcNow;
		var leaseCutoff = now - InvitationEmailOutboxDispatcher._LeaseDuration;
		const int pending = (int)InvitationEmailOutboxStatus.Pending;
		const int processing = (int)InvitationEmailOutboxStatus.Processing;

		return await dbContext.Database.SqlQuery<Guid>(
			$"""
			UPDATE invitation_email_outbox
			SET status = {processing}, claimed_at = {now}
			WHERE id IN (
				SELECT id FROM invitation_email_outbox
				WHERE (status = {pending} AND next_attempt_at <= {now})
					OR (status = {processing} AND claimed_at <= {leaseCutoff})
				ORDER BY created_at
				LIMIT {InvitationEmailOutboxDispatcher._BatchSize}
				FOR UPDATE SKIP LOCKED
			)
			RETURNING id AS "Value"
			"""
		).ToListAsync(stoppingToken);
	}

	// Public: lets specs exercise retry/backoff/permanent-failure behavior on a
	// single row directly, without depending on ExecuteAsync's poll timing
	// (round-5 API F3, LAW 2).
	public async Task SendOneAsync(
		AppDbContext dbContext,
		IStaffEmailService staffEmails,
		ITenantEmailService tenantEmails,
		InvitationEmailOutbox item,
		CancellationToken stoppingToken
	) {
		if (await this._CancelIfInvitationIneligibleAsync(dbContext, item, stoppingToken)) {
			return;
		}

		try {
			await InvitationEmailOutboxDispatcher._SendInvitationEmailAsync(staffEmails, tenantEmails, item);

			item.Status = InvitationEmailOutboxStatus.Sent;
			item.SentAt = DateTime.UtcNow;

			if (this._Logger.IsEnabled(LogLevel.Information)) {
				this._Logger.LogInformation(
					"Delivered invitation email {OutboxId} to {Email}",
					item.GetRequiredId(),
					item.Email
				);
			}
		} catch (Exception ex) {
			this._RecordFailedAttempt(item, ex);
		}

		await dbContext.SaveChangesAsync(stoppingToken);
	}

	// round-6 API F3: a row can sit Pending/Processing across a revoke or
	// accept that happened between when it was written and when it is finally
	// sent (e.g. the email provider was down and the row backed off). Revoke
	// and accept already cancel matching rows synchronously, but this recheck
	// closes the remaining gaps: rows written before this field existed
	// (Invitation is null — skip the check, unchanged legacy behavior),
	// expiry (no explicit state transition fires for it), and the narrow
	// claim-vs-cancel race window. A row whose invitation is no longer
	// eligible is cancelled here instead of sent.
	// Returns true when the row was cancelled (and saved) instead of being sent.
	private async Task<bool> _CancelIfInvitationIneligibleAsync(
		AppDbContext dbContext,
		InvitationEmailOutbox item,
		CancellationToken stoppingToken
	) {
		if (item.Invitation is not { } invitation
			|| !(invitation.IsRevoked()
				|| invitation.IsAccepted()
				|| invitation.IsExpired(DateTime.UtcNow))) {
			return false;
		}

		item.Status = InvitationEmailOutboxStatus.Cancelled;

		if (this._Logger.IsEnabled(LogLevel.Information)) {
			this._Logger.LogInformation(
				"Skipped invitation email {OutboxId} to {Email}: invitation {InvitationId} "
				+ "is no longer eligible (status {Status})",
				item.GetRequiredId(),
				item.Email,
				invitation.GetRequiredId(),
				invitation.Status
			);
		}

		await dbContext.SaveChangesAsync(stoppingToken);
		return true;
	}

	private static async Task _SendInvitationEmailAsync(
		IStaffEmailService staffEmails,
		ITenantEmailService tenantEmails,
		InvitationEmailOutbox item
	) {
		if (item.Kind != InvitationEmailKind.TenantInvitation) {
			await staffEmails.SendInvitationToJoinStaffEmailAsync(item.Email, item.Token);
			return;
		}

		if (item.TenantName is null) {
			throw new InvalidOperationException(
				$"Tenant invitation outbox row {item.GetRequiredId()} is missing TenantName"
			);
		}

		await tenantEmails.SendTenantInvitationEmailAsync(
			item.Email,
			item.TenantName,
			item.Token
		);
	}

	private void _RecordFailedAttempt(InvitationEmailOutbox item, Exception ex) {
		item.AttemptCount++;
		item.LastError = ex.Message;

		if (item.AttemptCount >= InvitationEmailOutboxDispatcher.MaxAttempts) {
			item.Status = InvitationEmailOutboxStatus.Failed;
			this._Logger.LogError(
				ex,
				"Invitation email {OutboxId} to {Email} permanently failed after {Attempts} attempts",
				item.GetRequiredId(),
				item.Email,
				item.AttemptCount
			);
			return;
		}

		var delaySeconds = Math.Min(Math.Pow(2, item.AttemptCount), InvitationEmailOutboxDispatcher.MaxBackoffSeconds);
		item.NextAttemptAt = DateTime.UtcNow.AddSeconds(delaySeconds);

		if (this._Logger.IsEnabled(LogLevel.Warning)) {
			this._Logger.LogWarning(
				ex,
				"Failed to deliver invitation email {OutboxId} to {Email} "
				+ "(attempt {Attempt}/{MaxAttempts}), retrying at {NextAttemptAt}",
				item.GetRequiredId(),
				item.Email,
				item.AttemptCount,
				InvitationEmailOutboxDispatcher.MaxAttempts,
				item.NextAttemptAt
			);
		}
	}
}
