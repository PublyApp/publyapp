using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Logging;

using Moq;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// The company memberships are saved before the audit write, so an audit failure must
/// not answer 500 (a retry would then fail with "already assigned"), and the audit must
/// not be cancelled by the request token.
/// </summary>
public sealed class TenantUserCompanySharedAuditSpec {
	[Fact]
	public async Task ItShouldReturnOkWhenTheAuditWriteFailsAfterTheCompaniesAreSaved() {
		var userId = Guid.NewGuid();
		var logger = new CapturingLogger<AssignTenantUserCompaniesForStaff>();
		var auditLogService = new ThrowingAuditLogService();
		var queryService = new Mock<ITenantUserCompanyQueryService>(MockBehavior.Strict);
		_ = queryService
			.Setup(service => service.TenantUserExistsForCompanyActionsForStaffAsync(
				userId,
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync(true);
		using var requestCancellation = new CancellationTokenSource();

		var result = await TenantUserCompanyShared.RunAsync(
			userId.ToString(),
			new TenantUserCompanyIdsForStaffBody {
				TenantIds = JsonSerializer.SerializeToElement(new[] { Guid.NewGuid() }),
			},
			"test.companies.assigned",
			(_, ids, _) => Task.FromResult(
				new TenantUserCompanyBulkActionResult(ids.Count, 0, [])
			),
			queryService.Object,
			auditLogService,
			new RequestAuthContext {
				AccountStaff = UserAccount.CreateStaffAccount(Guid.NewGuid()),
			},
			logger,
			requestCancellation.Token
		);

		result.Result.Should().BeOfType<Ok<TenantUserCompanyBulkActionResult>>();
		logger.Entries.Should()
			.ContainSingle(entry => entry.Level == LogLevel.Error)
			.Which.Exception.Should().BeOfType<InvalidOperationException>();

		if (auditLogService.CapturedToken is not CancellationToken capturedToken) {
			throw new InvalidOperationException("The audit service was never called");
		}

		capturedToken.CanBeCanceled.Should().BeFalse(
			"the memberships are already saved, so the audit must not depend on the request staying open"
		);
	}

	private sealed class ThrowingAuditLogService : IAuditLogService {
		public CancellationToken? CapturedToken { get; private set; }

		public Task LogAsync(
			CreateAuditLogArgs args,
			CancellationToken cancellationToken = default
		) {
			this.CapturedToken = cancellationToken;
			throw new InvalidOperationException("audit write failed");
		}

		public Task LogManyAsync(
			IReadOnlyCollection<CreateAuditLogArgs> argsList,
			CancellationToken cancellationToken = default
		) {
			this.CapturedToken = cancellationToken;
			throw new InvalidOperationException("audit write failed");
		}
	}
}
