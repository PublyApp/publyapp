using System.Linq.Expressions;
using System.Runtime.CompilerServices;

namespace PublyApp.Api.Modules.Jobs.Services;

/// <summary>Shared job-dashboard filters and status-CSV parser.</summary>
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
				typeof(Enumerable), nameof(Enumerable.Contains), [typeof(TStatus)],
				JobQueryFilters._Boxed(statuses), statusSelector.Body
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

	/// <summary>Blank csv = no filter; an unknown token invalidates the list.</summary>
	internal static List<TStatus>? ParseStatusCsv<TStatus>(
		string? csv, IReadOnlyDictionary<string, TStatus> values, out bool isValid
	) {
		isValid = true;
		if (string.IsNullOrWhiteSpace(csv)) {
			return null;
		}
		var statuses = new List<TStatus>();
		foreach (var token in csv.Split(',')) {
			if (!values.TryGetValue(token.Trim(), out var status)) {
				isValid = false;
				return null;
			}
			statuses.Add(status);
		}
		return statuses;
	}

	private static Expression<Func<TItem, bool>> _Equals<TItem, TValue>(
		Expression<Func<TItem, TValue>> selector, TValue value
	) {
		return Expression.Lambda<Func<TItem, bool>>(
			Expression.Equal(selector.Body, JobQueryFilters._Boxed(value)), selector.Parameters
		);
	}

	// A boxed value is a closure member access, the shape EF turns into a SQL
	// parameter; Expression.Constant would inline a literal.
	private static MemberExpression _Boxed<TValue>(TValue value) {
		return Expression.Field(
			Expression.Constant(new StrongBox<TValue>(value)), nameof(StrongBox<TValue>.Value)
		);
	}
}
