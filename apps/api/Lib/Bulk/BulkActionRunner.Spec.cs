using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Logging;

using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Lib.Bulk;

/// <summary>
/// R131: the bulk operation is already saved when its audit write runs, so an audit
/// failure must never turn the completed action into a 500, and the audit write must
/// not be cancelled by the request's token (a closed tab would drop the trace).
/// </summary>
public sealed class BulkActionRunnerSpec {
	private static readonly Guid _ActorId = Guid.NewGuid();

	[Fact]
	public async Task ItShouldReturnOkWhenTheAuditWriteFailsAfterTheBulkOperationSucceeded() {
		var logger = new CapturingLogger<BulkActionRunnerSpec>();
		var auditLogService = new ThrowingAuditLogService();

		var response = await BulkActionRunner.RunAsync(
			BulkActionRunnerSpec._IdsElement(),
			BulkActionRunnerSpec._Options(BulkActionRunnerSpec._SingleAudit()),
			auditLogService,
			BulkActionRunnerSpec._AuthContext(),
			logger,
			CancellationToken.None
		);

		_ = response.Should().BeOfType<Ok<TestResponse>>();

		var error = logger.Entries.Should()
			.ContainSingle(entry => entry.Level == LogLevel.Error)
			.Which;
		error.Exception.Should().BeOfType<InvalidOperationException>();
		error.Message.Should().Contain("audit");
	}

	[Fact]
	public async Task ItShouldWriteTheAuditWithANonCancellableToken() {
		using var requestCancellation = new CancellationTokenSource();
		var logger = new CapturingLogger<BulkActionRunnerSpec>();
		var auditLogService = new RecordingAuditLogService();

		await BulkActionRunner.RunAsync(
			BulkActionRunnerSpec._IdsElement(),
			BulkActionRunnerSpec._Options(BulkActionRunnerSpec._SingleAudit()),
			auditLogService,
			BulkActionRunnerSpec._AuthContext(),
			logger,
			requestCancellation.Token
		);

		if (auditLogService.CapturedToken is not CancellationToken capturedToken) {
			throw new InvalidOperationException("The audit service was never called");
		}

		capturedToken.CanBeCanceled.Should().BeFalse(
			"the bulk change is already saved, so the audit must not depend on the request staying open"
		);
	}

	private static JsonElement _IdsElement() {
		var userId = Guid.NewGuid();
		return JsonElement.Parse($"""["{userId}"]""");
	}

	private static BulkActionOptions<TestResult, TestResponse> _Options(
		Func<BulkActionContext<TestResult>, Task> writeAudit
	) {
		return new(
			Operation: (_, _) => Task.FromResult(new TestResult(2, 0)),
			CompletedLogTemplate: null,
			SelectSucceededIds: (_, requestedIds) => requestedIds,
			WriteAuditAsync: writeAudit,
			BuildResponse: result => new TestResponse(result.SucceededCount)
		);
	}

	private static Func<BulkActionContext<TestResult>, Task> _SingleAudit() {
		return BulkActionAudits.Single<TestResult>(
			"test.bulk.action",
			(_, _, _) => new { }
		);
	}

	private static RequestAuthContext _AuthContext() {
		return new RequestAuthContext {
			AccountStaff = UserAccount.CreateStaffAccount(BulkActionRunnerSpec._ActorId),
		};
	}

	private sealed record TestResult(int SucceededCount, int FailedCount) : IBulkActionResult;

	private sealed record TestResponse(int SucceededCount);

	private sealed class ThrowingAuditLogService : IAuditLogService {
		public Task LogAsync(
			CreateAuditLogArgs args,
			CancellationToken cancellationToken = default
		) {
			throw new InvalidOperationException("audit write failed");
		}

		public Task LogManyAsync(
			IReadOnlyCollection<CreateAuditLogArgs> argsList,
			CancellationToken cancellationToken = default
		) {
			throw new InvalidOperationException("audit write failed");
		}
	}

	private sealed class RecordingAuditLogService : IAuditLogService {
		public CancellationToken? CapturedToken { get; private set; }

		public Task LogAsync(
			CreateAuditLogArgs args,
			CancellationToken cancellationToken = default
		) {
			this.CapturedToken = cancellationToken;
			return Task.CompletedTask;
		}

		public Task LogManyAsync(
			IReadOnlyCollection<CreateAuditLogArgs> argsList,
			CancellationToken cancellationToken = default
		) {
			this.CapturedToken = cancellationToken;
			return Task.CompletedTask;
		}
	}
}
