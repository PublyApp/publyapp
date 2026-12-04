using System.Linq.Expressions;
using System.Text.Json;

using FluentValidation;

namespace PublyApp.Api.Lib.Validation;

/// <summary>
/// Template Method for the bulk endpoints' request validators: the skeleton is one
/// "required GUID array" rule, and the only varying step is the JSON property that
/// carries the ids. Each validator declares that selector once.
/// </summary>
public abstract class BulkGuidIdsValidator<TBody> : AbstractValidator<TBody> {
	/// <param name="selector">The body property holding the GUID array.</param>
	/// <param name="fieldName">Wire field name used in the messages.</param>
	/// <param name="itemName">Wire item name used in the messages.</param>
	/// <param name="maxCount">
	/// Bound shared with the frontend's BULK_ACTION_MAX_COUNT (packages/shared-ts).
	/// </param>
	/// <param name="cascadeMode">Stop on the first failing rule where the endpoint needs one message.</param>
	/// <param name="nameInvalidItems">Name the offending value per malformed item.</param>
	protected BulkGuidIdsValidator(
		Expression<Func<TBody, JsonElement>> selector,
		string fieldName,
		string itemName,
		int maxCount = 100,
		CascadeMode cascadeMode = CascadeMode.Continue,
		bool nameInvalidItems = false
	) {
		this.RuleFor(selector)
			.Cascade(cascadeMode)
			.MustBeRequiredGuidArray(
				fieldName,
				itemName,
				maxCount,
				nameInvalidItems
			);
	}
}
