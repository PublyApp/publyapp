using System.Linq.Expressions;

using Microsoft.EntityFrameworkCore;

namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// The one search rule for every list of people: the text is cut into words and EACH word must
/// match the first name, the last name or the e-mail (substring, case-insensitive, <c>%</c> and
/// <c>_</c> literal, see <see cref="LikePatternUtils"/>). So the full name as a row shows it
/// finds the person in either order, and a one-word search is exactly the old substring match.
/// The database does the filtering: one <c>ILIKE</c> group per word, AND-ed.
/// </summary>
public static class PersonNameSearch {
	/// <summary>
	/// Words beyond this many are ignored: a long text cannot build an unbounded predicate.
	/// </summary>
	public const int MaxWords = 6;

	private static readonly Expression<Func<string?, string, bool>> _Like =
		(value, pattern) => value != null && EF.Functions.ILike(value, pattern, LikePatternUtils.LikeEscapeChar);

	public static IReadOnlyList<string> Words(string? search) {
		return search is null
			? []
			: [.. search
				.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
				.Distinct(StringComparer.OrdinalIgnoreCase)
				.Take(PersonNameSearch.MaxWords)];
	}

	public static IQueryable<T> Apply<T>(
		IQueryable<T> query,
		string? search,
		Expression<Func<T, string?>> firstName,
		Expression<Func<T, string?>> lastName,
		Expression<Func<T, string>>? email = null
	) {
		var row = Expression.Parameter(typeof(T), "row");
		var columns = new List<Expression> {
			PersonNameSearch._Bind(firstName, row),
			PersonNameSearch._Bind(lastName, row),
		};
		// Optional: a search that never matched the e-mail must not start to.
		if (email is not null) {
			columns.Add(PersonNameSearch._Bind(email, row));
		}

		foreach (var word in PersonNameSearch.Words(search)) {
			// A member of a captured object, so EF sends the word as a parameter, not as SQL text.
			var pattern = Expression.Property(
				Expression.Constant(new Pattern($"%{LikePatternUtils.EscapeLikePattern(word)}%")),
				nameof(Pattern.Value)
			);
			var anyColumn = columns
				.Select(column => PersonNameSearch._Bind(PersonNameSearch._Like, column, pattern))
				.Aggregate(Expression.OrElse);
			query = query.Where(Expression.Lambda<Func<T, bool>>(anyColumn, row));
		}

		return query;
	}

	private static Expression _Bind(LambdaExpression lambda, params Expression[] arguments) {
		return new ParameterReplacer(lambda.Parameters, arguments).Visit(lambda.Body);
	}

	private sealed record Pattern(string Value);

	private sealed class ParameterReplacer : ExpressionVisitor {
		private readonly Dictionary<ParameterExpression, Expression> _Map;

		public ParameterReplacer(
			IReadOnlyList<ParameterExpression> parameters,
			IReadOnlyList<Expression> arguments
		) {
			this._Map = parameters
				.Zip(arguments)
				.ToDictionary(pair => pair.First, pair => pair.Second);
		}

		protected override Expression VisitParameter(ParameterExpression node) {
			return this._Map.TryGetValue(node, out var replacement) ? replacement : node;
		}
	}
}
