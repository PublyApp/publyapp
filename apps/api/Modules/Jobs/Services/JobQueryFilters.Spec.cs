using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Jobs.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Jobs.Services;

public sealed class JobQueryFiltersSpec {
	private static AppDbContext _CreateContext() {
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql("Host=localhost;Database=job_query_filters_spec")
			.Options;
		return new AppDbContext(options);
	}

	[Fact]
	public void ItShouldLeaveTheQueueQueryUnfilteredWhenEveryFilterIsAbsent() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();

		var query = JobQueryFilters.Apply<JobQueueItem, JobQueueStatus>(
			dbContext.JobQueue.AsNoTracking(),
			tenantId: null,
			statuses: null,
			jobType: null,
			item => item.TenantId,
			item => item.Status,
			item => item.JobType
		);

		query.ToQueryString().Should().NotContain("WHERE");
	}

	[Fact]
	public void ItShouldTranslateEveryQueueFilterToSql() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();

		var query = JobQueryFilters.Apply<JobQueueItem, JobQueueStatus>(
			dbContext.JobQueue.AsNoTracking(),
			Guid.NewGuid(),
			[JobQueueStatus.Pending, JobQueueStatus.Processing],
			"email.tenant-invitation.v1",
			item => item.TenantId,
			item => item.Status,
			item => item.JobType
		);

		var sql = query.ToQueryString();

		sql.Should().Contain("tenant_id");
		sql.Should().Contain("status");
		sql.Should().Contain("job_type");
	}

	[Fact]
	public void ItShouldTranslateEveryDeadLetterFilterToSql() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();

		var query = JobQueryFilters.Apply<JobDeadLetter, int>(
			dbContext.JobDeadLetter.AsNoTracking(),
			Guid.NewGuid(),
			[0, 4],
			"email.tenant-invitation.v1",
			item => item.TenantId,
			item => item.ExternalStateStatus,
			item => item.JobType
		);

		var sql = query.ToQueryString();

		sql.Should().Contain("tenant_id");
		sql.Should().Contain("external_state_status");
		sql.Should().Contain("job_type");
	}
}
