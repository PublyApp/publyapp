using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Jobs.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Jobs.Services;

public sealed class JobQueryFiltersSpec {
	private static readonly Dictionary<string, JobQueueStatus> _QueueStatuses =
		new(StringComparer.OrdinalIgnoreCase) {
			["pending"] = JobQueueStatus.Pending,
			["processing"] = JobQueueStatus.Processing,
		};

	private static readonly Dictionary<string, int> _NumberedStatuses =
		new(StringComparer.Ordinal) {
			["0"] = 0,
			["1"] = 1,
		};

	private static AppDbContext _CreateContext() {
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql("Host=localhost;Database=job_query_filters_spec")
			.Options;
		return new AppDbContext(options);
	}

	// The SELECT list always names every column, so only the WHERE section can
	// prove a predicate was applied at all.
	private static string _WhereClause(IQueryable query) {
		var sql = query.ToQueryString();
		var where = sql.IndexOf("WHERE", StringComparison.Ordinal);
		where.Should().BeGreaterThanOrEqualTo(
			0,
			"an applied filter must reach SQL as a WHERE clause; SQL was: {0}",
			sql
		);
		return sql[where..];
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
	public void ItShouldFilterTheQueueByTenant() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();
		var tenantId = Guid.NewGuid();

		var query = JobQueryFilters.Apply<JobQueueItem, JobQueueStatus>(
			dbContext.JobQueue.AsNoTracking(),
			tenantId,
			statuses: null,
			jobType: null,
			item => item.TenantId,
			item => item.Status,
			item => item.JobType
		);

		var where = JobQueryFiltersSpec._WhereClause(query);

		where.Should().Contain("tenant_id");
		where.Should().NotContain("status");
		where.Should().NotContain("job_type");
		where.Should().Contain("@");
		where.Should().NotContain(tenantId.ToString());
	}

	[Fact]
	public void ItShouldFilterTheQueueByStatus() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();

		var query = JobQueryFilters.Apply<JobQueueItem, JobQueueStatus>(
			dbContext.JobQueue.AsNoTracking(),
			tenantId: null,
			statuses: [JobQueueStatus.Pending, JobQueueStatus.Processing],
			jobType: null,
			item => item.TenantId,
			item => item.Status,
			item => item.JobType
		);

		var where = JobQueryFiltersSpec._WhereClause(query);

		where.Should().Contain("status");
		where.Should().Contain("ANY");
		where.Should().NotContain("tenant_id");
		where.Should().NotContain("job_type");
		where.Should().Contain("@");
	}

	[Fact]
	public void ItShouldFilterTheQueueByJobType() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();
		const string jobType = "email.tenant-invitation.v1";

		var query = JobQueryFilters.Apply<JobQueueItem, JobQueueStatus>(
			dbContext.JobQueue.AsNoTracking(),
			tenantId: null,
			statuses: null,
			jobType,
			item => item.TenantId,
			item => item.Status,
			item => item.JobType
		);

		var where = JobQueryFiltersSpec._WhereClause(query);

		where.Should().Contain("job_type");
		where.Should().NotContain("tenant_id");
		where.Should().NotContain("status");
		where.Should().Contain("@");
		where.Should().NotContain(jobType);
	}

	[Fact]
	public void ItShouldFilterTheDeadLetterQueryByNumericStatus() {
		using var dbContext = JobQueryFiltersSpec._CreateContext();

		var query = JobQueryFilters.Apply<JobDeadLetter, int>(
			dbContext.JobDeadLetter.AsNoTracking(),
			tenantId: null,
			statuses: [0, 4],
			jobType: null,
			item => item.TenantId,
			item => item.ExternalStateStatus,
			item => item.JobType
		);

		var where = JobQueryFiltersSpec._WhereClause(query);

		where.Should().Contain("external_state_status");
		where.Should().Contain("ANY");
		where.Should().NotContain("tenant_id");
		where.Should().NotContain("job_type");
		where.Should().Contain("@");
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	[InlineData("   ")]
	public void ItShouldTreatABlankStatusCsvAsNoFilter(string? csv) {
		var statuses = JobQueryFilters.ParseStatusCsv(
			csv,
			JobQueryFiltersSpec._QueueStatuses,
			out var isValid
		);

		isValid.Should().BeTrue();
		statuses.Should().BeNull();
	}

	[Fact]
	public void ItShouldTrimEachStatusTokenAndUseTheDictionaryComparer() {
		var statuses = JobQueryFilters.ParseStatusCsv(
			" pending , Processing ",
			JobQueryFiltersSpec._QueueStatuses,
			out var isValid
		);

		isValid.Should().BeTrue();
		statuses.Should().Equal(JobQueueStatus.Pending, JobQueueStatus.Processing);
	}

	[Fact]
	public void ItShouldInvalidateTheWholeCsvOnAnUnknownToken() {
		var statuses = JobQueryFilters.ParseStatusCsv(
			"0, nope",
			JobQueryFiltersSpec._NumberedStatuses,
			out var isValid
		);

		isValid.Should().BeFalse();
		statuses.Should().BeNull();
	}

	[Fact]
	public void ItShouldHonourACaseSensitiveDictionary() {
		var statuses = JobQueryFilters.ParseStatusCsv(
			"Pending",
			JobQueryFiltersSpec._NumberedStatuses,
			out var isValid
		);

		isValid.Should().BeFalse();
		statuses.Should().BeNull();
	}
}
