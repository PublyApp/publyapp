using System.Linq.Expressions;
using System.Text.Json;

using FluentValidation;

namespace PublyApp.Api.Lib.Validation;

/// Template Method: one required-GUID-array rule, the JSON property varies per body.
public abstract class BulkGuidIdsValidator<TBody> : AbstractValidator<TBody> {
	/// Keep in sync with BULK_ACTION_MAX_COUNT in packages/shared-ts/src/lib/constants.ts.
	internal const int MaxCount = 100;

	protected BulkGuidIdsValidator(
		Expression<Func<TBody, JsonElement>> selector,
		string fieldName,
		string itemName,
		CascadeMode cascadeMode = CascadeMode.Continue
	) {
		this.RuleFor(selector)
			.Cascade(cascadeMode)
			.MustBeRequiredGuidArray(
				fieldName,
				itemName,
				BulkGuidIdsValidator<TBody>.MaxCount
			);
	}
}

/// Sibling that names each malformed item, free of a boolean option.
public abstract class BulkNamedGuidIdsValidator<TBody> : AbstractValidator<TBody> {
	protected BulkNamedGuidIdsValidator(
		Expression<Func<TBody, JsonElement>> selector,
		string fieldName,
		string itemName
	) {
		this.RuleFor(selector).MustBeRequiredGuidArray(
			fieldName,
			itemName,
			BulkGuidIdsValidator<TBody>.MaxCount,
			nameInvalidItems: true
		);
	}
}
