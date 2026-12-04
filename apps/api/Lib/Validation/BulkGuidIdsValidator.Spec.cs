using System.Text.Json;

using FluentAssertions;

using FluentValidation;

using Xunit;

namespace PublyApp.Api.Lib.Validation;

public sealed class BulkGuidIdsValidatorSpec {
	private sealed class IdsBody {
		public JsonElement Ids { get; init; }
	}

	private sealed class IdsValidator : BulkGuidIdsValidator<IdsBody> {
		public IdsValidator(
			CascadeMode cascadeMode = CascadeMode.Continue,
			bool nameInvalidItems = false
		)
			: base(
				x => x.Ids,
				"ids",
				"id",
				maxCount: 2,
				cascadeMode: cascadeMode,
				nameInvalidItems: nameInvalidItems
			) {
		}
	}

	private static IdsBody _Body(string json) {
		return new IdsBody {
			Ids = JsonDocument.Parse(json).RootElement,
		};
	}

	[Fact]
	public void ItShouldAcceptAValidGuidArray() {
		var result = new IdsValidator().Validate(
			BulkGuidIdsValidatorSpec._Body($"[\"{Guid.NewGuid()}\",\"{Guid.NewGuid()}\"]")
		);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldRequireTheArray() {
		var result = new IdsValidator().Validate(BulkGuidIdsValidatorSpec._Body("null"));
		_ = result.Errors.Should()
			.Contain(failure => failure.ErrorMessage == "ids is required");
	}

	[Fact]
	public void ItShouldRequireAnArrayKind() {
		var result = new IdsValidator().Validate(BulkGuidIdsValidatorSpec._Body("{}"));
		_ = result.Errors.Should()
			.Contain(failure => failure.ErrorMessage == "ids must be an array");
	}

	[Fact]
	public void ItShouldRequireAtLeastOneItem() {
		var result = new IdsValidator().Validate(BulkGuidIdsValidatorSpec._Body("[]"));
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("At least one id is required");
	}

	[Fact]
	public void ItShouldEnforceTheMaximum() {
		var json = $"[\"{Guid.NewGuid()}\",\"{Guid.NewGuid()}\",\"{Guid.NewGuid()}\"]";
		var result = new IdsValidator().Validate(BulkGuidIdsValidatorSpec._Body(json));
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("Maximum 2 ids allowed");
	}

	[Fact]
	public void ItShouldRejectMalformedItemsWithTheBlanketMessage() {
		var result = new IdsValidator().Validate(BulkGuidIdsValidatorSpec._Body("[\"not-a-guid\"]"));
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("Every id must be a valid GUID");
	}

	[Fact]
	public void ItShouldNameTheOffendingValueWhenAsked() {
		var result = new IdsValidator(nameInvalidItems: true)
			.Validate(BulkGuidIdsValidatorSpec._Body("[\"not-a-guid\"]"));
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("'not-a-guid' is not a valid id");
	}

	[Fact]
	public void ItShouldStopAtTheFirstRuleWhenCascading() {
		var result = new IdsValidator(CascadeMode.Stop)
			.Validate(BulkGuidIdsValidatorSpec._Body("null"));
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("ids is required");
	}
}
