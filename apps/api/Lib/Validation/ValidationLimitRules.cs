using FluentValidation;

using PublyApp.Api.Lib.ProblemResults;

namespace PublyApp.Api.Lib.Validation;

public static class ValidationLimitRules {
	/// <summary>
	/// A predicate rule that reports the limit it enforces: the failure carries
	/// <paramref name="code"/> and the limit under FluentValidation's
	/// <paramref name="placeholder"/> name (the way its own length validators do), so
	/// <see cref="ValidationErrorCodes.From"/> can hand both to the client.
	/// </summary>
	public static IRuleBuilderOptions<T, TProperty> MustRespectLimit<T, TProperty>(
		this IRuleBuilder<T, TProperty> ruleBuilder,
		Func<TProperty, bool> isValid,
		string code,
		string placeholder,
		int limit
	) {
		return ruleBuilder
			.Must((_, value, context) => {
				context.MessageFormatter.AppendArgument(placeholder, limit);
				return isValid(value);
			})
			.WithErrorCode(code);
	}
}
