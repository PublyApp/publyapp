using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Logging;

using Moq;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

/// <summary>
/// R131, second site: the bulk staff invitations and their email jobs are committed
/// before the audit write, so an audit failure must not answer 500 (a retry would then
/// be refused as "pending invitation exists"), and the audit must not be cancelled by
/// the request token.
/// </summary>
public sealed class BulkCreateStaffInvitationsAuditSpec {
	private static readonly Guid _ActorId = Guid.NewGuid();
	private static readonly Guid _RoleId = Guid.NewGuid();
	private const string _Email = "bulk-audit@example.com";

	[Fact]
	public async Task ItShouldReturnCreatedWhenTheAuditWriteFailsAfterInvitationsAreQueued() {
		var logger = new CapturingLogger<BulkCreateStaffInvitations>();
		var auditLogService = new ThrowingAuditLogService();
		var invitationService = BulkCreateStaffInvitationsAuditSpec._InvitationService();
		var accountService = BulkCreateStaffInvitationsAuditSpec._AccountService();
		var roleAssignmentGuard = BulkCreateStaffInvitationsAuditSpec._RoleAssignmentGuard();

		using var requestCancellation = new CancellationTokenSource();

		var result = await BulkCreateStaffInvitations.Handle(
			BulkCreateStaffInvitationsAuditSpec._Body(),
			BulkCreateStaffInvitationsAuditSpec._AuthContext(),
			roleAssignmentGuard.Object,
			invitationService.Object,
			accountService.Object,
			auditLogService,
			logger,
			requestCancellation.Token
		);

		result.Result.Should().BeOfType<Created<BulkStaffInvitationsCreated>>();

		var error = logger.Entries.Should()
			.ContainSingle(entry => entry.Level == LogLevel.Error)
			.Which;
		error.Exception.Should().BeOfType<InvalidOperationException>();

		if (auditLogService.CapturedToken is not CancellationToken capturedToken) {
			throw new InvalidOperationException("The audit service was never called");
		}

		capturedToken.CanBeCanceled.Should().BeFalse(
			"the invitations are already queued, so the audit must not depend on the request staying open"
		);
	}

	private static BulkCreateStaffInvitationsBody _Body() {
		var invitation = new {
			email = BulkCreateStaffInvitationsAuditSpec._Email,
			roleIds = new[] { BulkCreateStaffInvitationsAuditSpec._RoleId },
		};

		return new BulkCreateStaffInvitationsBody {
			Invitations = JsonSerializer.SerializeToElement(new[] { invitation }),
		};
	}

	private static RequestAuthContext _AuthContext() {
		return new RequestAuthContext {
			AccountStaff = UserAccount.CreateStaffAccount(
				BulkCreateStaffInvitationsAuditSpec._ActorId
			),
		};
	}

	private static Mock<IInvitationService> _InvitationService() {
		var invitationService = new Mock<IInvitationService>(MockBehavior.Strict);

		_ = invitationService
			.Setup(service => service.GetExistingUserEmailsAsync(
				It.IsAny<List<string>>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync([]);
		_ = invitationService
			.Setup(service => service.GetPendingInvitationEmailsAsync(
				It.IsAny<List<string>>(),
				It.IsAny<InvitationScope>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync([]);
		_ = invitationService
			.Setup(service => service.ValidateStaffRolesAsync(
				It.IsAny<List<Guid>>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync([BulkCreateStaffInvitationsAuditSpec._RoleId]);
		_ = invitationService
			.Setup(service => service.BulkCreateStaffInvitationsAsync(
				It.IsAny<BulkCreateStaffInvitationsArgs>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync([(BulkCreateStaffInvitationsAuditSpec._Email, "token")]);

		return invitationService;
	}

	private static Mock<IAccountService> _AccountService() {
		var accountService = new Mock<IAccountService>(MockBehavior.Strict);

		_ = accountService
			.Setup(service => service.GetEmailsWithTenantOrProjectAccountsAsync(
				It.IsAny<List<string>>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync([]);

		return accountService;
	}

	private static Mock<IRoleAssignmentGuard> _RoleAssignmentGuard() {
		var roleAssignmentGuard = new Mock<IRoleAssignmentGuard>(MockBehavior.Strict);

		_ = roleAssignmentGuard
			.Setup(guard => guard.CanAssignRolesAsync(
				It.IsAny<RoleAssignmentActor>(),
				It.IsAny<IReadOnlyCollection<Guid>>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync(true);

		_ = roleAssignmentGuard
			.Setup(guard => guard.HoldsRolePermissionsAsync(
				It.IsAny<StaffRoleGrantArgs>(),
				It.IsAny<CancellationToken>()
			))
			.ReturnsAsync(true);

		return roleAssignmentGuard;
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
