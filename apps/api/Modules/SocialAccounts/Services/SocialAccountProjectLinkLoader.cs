using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.SocialAccounts.Services;

/// <summary>
/// Loads the junction rows onto the given accounts (the junction query itself is
/// <c>AsNoTracking</c>); no precondition on <c>accounts</c>.
/// </summary>
public static class SocialAccountProjectLinkLoader {
	public static async Task LoadAsync(
		AppDbContext dbContext,
		List<SocialAccount> accounts,
		CancellationToken cancellationToken
	) {
		if (accounts.Count == 0) {
			return;
		}

		var ids = accounts.Select(account => account.Id).ToList();
		var links = await (
			from link in dbContext.SocialAccountProject.AsNoTracking()
			where ids.Contains(link.SocialAccountId)
			select link
		).ToListAsync(cancellationToken);

		var byAccount = links.GroupBy(link => link.SocialAccountId)
			.ToDictionary(group => group.Key, group => group.ToList());
		foreach (var account in accounts) {
			account.Projects = byAccount.GetValueOrDefault(account.GetRequiredId()) ?? [];
		}
	}
}
