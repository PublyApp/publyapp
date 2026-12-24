using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public static class UserAccountQueries {
	/// <summary>
	/// The single normalisation of an e-mail address: surrounding whitespace is
	/// removed and the address is lowercased. The check and the write must use the
	/// same values, so both go through this method.
	/// </summary>
	public static string NormalizeEmail(string email) {
		return email.Trim().ToLowerInvariant();
	}

	/// <summary>
	/// The single rule for "may this e-mail own a staff account": it must have no
	/// tenant or project account, suspended ones included, deleted ones excluded.
	/// Takes raw addresses and normalises them itself so a caller cannot compare
	/// differently from the values it writes.
	/// </summary>
	public static async Task<List<string>> FindEmailsWithTenantOrProjectAccountsAsync(
		AppDbContext dbContext,
		IReadOnlyList<string> emails,
		CancellationToken cancellationToken = default
	) {
		if (emails.Count == 0) {
			return [];
		}

		var normalizedEmails = emails
			.Select(UserAccountQueries.NormalizeEmail)
			.ToList();

		return await (
			from u in dbContext.User
			join ua in dbContext.UserAccount on u.Id equals ua.UserId
			where normalizedEmails.Contains(u.Email)
				&& (ua.Scope == AccountScope.Tenant || ua.Scope == AccountScope.Project)
				&& !u.IsDeleted
				&& !ua.IsDeleted
			select u.Email
		).Distinct().ToListAsync(cancellationToken);
	}

	/// <summary>
	/// The single rule for "this user may act in a tenant": a live tenant
	/// membership whose account and user are both usable. Shared by the
	/// per-request tenant check and the impersonation target selection.
	/// </summary>
	public static IQueryable<UserAccount> WhereUsableTenantMembership(this IQueryable<UserAccount> source) {
		return source
			.Where(UserAccount.IsLiveTenantMembership)
			.Where(UserAccount.IsUsable);
	}

	/// <summary>
	/// The single rule for "may this email be invited to this tenant": resolves the
	/// existing identity (if any) and whether it blocks the invitation. Shared by
	/// <see cref="IAccountService"/> and the invitation issuance entry.
	/// </summary>
	public static async Task<ResolveTenantInvitationTargetByEmailResult>
	ResolveTenantInvitationTargetAsync(
		AppDbContext dbContext,
		string email,
		Guid tenantId,
		CancellationToken cancellationToken = default
	) {
		var normalizedEmail = email.ToLowerInvariant();

		// Resolve the invitation target in one database roundtrip.
		// We first locate the existing user by normalized email, then project the two
		// business-rule checks the handler cares about:
		// 1. does this identity already have a staff account?
		// 2. is this identity already a member of the target tenant?
		//
		// Keeping this in one query makes the handler branch on one explicit result
		// instead of orchestrating several separate existence checks.
		var result = await (
			from u in dbContext.User
			where u.Email == normalizedEmail
				&& !u.IsDeleted
			select new {
				User = u,
				HasStaffAccount = (
					from ua in dbContext.UserAccount
					where ua.UserId == u.Id
						&& ua.Scope == AccountScope.Staff
						&& !ua.IsDeleted
					select ua
				).Any(),
				IsAlreadyMemberOfTenant = (
					from ua in dbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
					where ua.UserId == u.Id
						&& ua.TenantId == tenantId
					select ua
				).Any(),
			}
		).FirstOrDefaultAsync(cancellationToken);

		// No user with that email exists yet, so the invitation can proceed as a
		// brand-new tenant invitation target.
		if (result is null) {
			return new ResolveTenantInvitationTargetByEmailResult.UserNotFound();
		}

		// Staff and tenant/project identities are mutually exclusive.
		if (result.HasStaffAccount) {
			return new ResolveTenantInvitationTargetByEmailResult.UserHasStaffAccount();
		}

		// Prevent creating a duplicate membership invitation for the same tenant.
		if (result.IsAlreadyMemberOfTenant) {
			return new ResolveTenantInvitationTargetByEmailResult.UserAlreadyMemberOfTenant();
		}

		// Existing non-staff users from another tenant are valid invitation targets.
		return new ResolveTenantInvitationTargetByEmailResult.EligibleExistingUser(result.User);
	}
}
