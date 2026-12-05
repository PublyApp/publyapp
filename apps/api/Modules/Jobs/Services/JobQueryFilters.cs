using System.Linq.Expressions;

namespace PublyApp.Api.Modules.Jobs.Services;

/// <summary>Shared tenant/status/job-type filters for the job dashboards.</summary>
internal static class JobQueryFilters {
	internal static IQueryable<TItem> Apply<TItem, TStatus>(
		IQueryable<TItem> query,
		Guid? tenantId,
		IReadOnlyCollection<TStatus>? statuses,
		string? jobType,
		Expression<Func<TItem, Guid?>> tenantSelector,
		Expression<Func<TItem, TStatus>> statusSelector,
		Expression<Func<TItem, string>> jobTypeSelector
	) {
		if (tenantId.HasValue) {
			query = query.Where(JobQueryFilters._Equals(tenantSelector, tenantId));
		}

		if (statuses is { Count: > 0 }) {
			var statusBody = Expression.Call(
				typeof(Enumerable),
				nameof(Enumerable.Contains),
				[typeof(TStatus)],
				Expression.Constant(statuses),
				statusSelector.Body
			);
			query = query.Where(Expression.Lambda<Func<TItem, bool>>(
				statusBody, statusSelector.Parameters
			));
		}

		if (!string.IsNullOrEmpty(jobType)) {
			query = query.Where(JobQueryFilters._Equals(jobTypeSelector, jobType));
		}

		return query;
	}

	private static Expression<Func<TItem, bool>> _Equals<TItem, TValue>(
		Expression<Func<TItem, TValue>> selector,
		TValue value
	) {
		var body = Expression.Equal(
			selector.Body,
			Expression.Constant(value, typeof(TValue))
		);
		return Expression.Lambda<Func<TItem, bool>>(body, selector.Parameters);
	}
}
