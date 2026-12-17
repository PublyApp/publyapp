using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>Who acts on which invitation of which tenant (tenant id from the auth context only).</summary>
public sealed record TenantInvitationActionArgs(Guid TenantId, Guid ActorUserId, Guid InvitationId);

/// <summary>Answer of a tenant self-service action on an invitation (revoke or resend).</summary>
public abstract record TenantInvitationActionResult {
	public sealed record Success : TenantInvitationActionResult;

	/// <summary>Unknown id, or an invitation of another tenant (never told apart).</summary>
	public sealed record NotFound : TenantInvitationActionResult;

	/// <summary>The invitation grants the full-access role and the actor does not hold it.</summary>
	public sealed record Forbidden : TenantInvitationActionResult;

	public sealed record NotPending(InvitationNotPendingReason Reason) : TenantInvitationActionResult;
}
