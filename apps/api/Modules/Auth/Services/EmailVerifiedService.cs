using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Auth.Services;

public interface IEmailVerifiedService {
	/// <summary>
	/// Saves the user, already marked verified by the caller, and queues the
	/// "email verified" notice in the same transaction: both commit or neither does.
	/// </summary>
	Task SaveVerifiedAsync(User user, CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public sealed class EmailVerifiedService : IEmailVerifiedService {
	private readonly AppDbContext _DbContext;
	private readonly IJobEnqueuer _JobEnqueuer;

	public EmailVerifiedService(AppDbContext dbContext, IJobEnqueuer jobEnqueuer) {
		this._DbContext = dbContext;
		this._JobEnqueuer = jobEnqueuer;
	}

	public async Task SaveVerifiedAsync(User user, CancellationToken cancellationToken = default) {
		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(cancellationToken);

		_ = this._DbContext.User.Update(user);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		await this._JobEnqueuer.EnqueueAsync(
			AuthEmailJobs.EmailVerifiedNotificationV1,
			new AccountNotificationEmailPayload { UserId = user.GetRequiredId() },
			cancellationToken: cancellationToken
		);

		await transaction.CommitAsync(cancellationToken);
	}
}
