using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>Answer of a tenant self-service action on an invitation (revoke or resend).</summary>
public abstract record TenantInvitationActionResult {
	public sealed record Success : TenantInvitationActionResult;

	/// <summary>Unknown id, or an invitation of another tenant (never told apart).</summary>
	public sealed record NotFound : TenantInvitationActionResult;

	public sealed record NotPending(InvitationNotPendingReason Reason) : TenantInvitationActionResult;
}
