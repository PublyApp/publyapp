using System.Text.Json;

using FluentAssertions;

using FluentValidation;

using FluentValidation.Results;

using Xunit;

namespace PublyApp.Api.Lib.Validation;

public sealed class BulkEmailValidationSpec {
	private sealed class ItemsBody {
		public JsonElement Items { get; init; }
	}

	private static ValidationResult _Validate(
		IReadOnlyList<string> items,
		string blankMessage = "Email is required",
		string nonStringMessage = "Email must be a string"
	) {
		var occurrences = BulkEmailValidation.NewOccurrences();
		var validator = new InlineValidator<ItemsBody>();
		validator.RuleFor(x => x.Items).Custom((_, context) => {
			for (var i = 0; i < items.Count; i++) {
				var item = JsonDocument.Parse(items[i]).RootElement;
				BulkEmailValidation.ValidateItemEmail(
					context,
					item,
					$"items[{i}].email",
					blankMessage,
					nonStringMessage,
					occurrences
				);
			}

			BulkEmailValidation.ValidateNoDuplicateEmails(
				context,
				"Items",
				"Duplicate emails: ",
				occurrences
			);
		});

		return validator.Validate(new ItemsBody());
	}

	[Fact]
	public void ItShouldRequireTheEmailProperty() {
		var result = BulkEmailValidationSpec._Validate(["{}"]);
		_ = result.Errors.Should().ContainSingle();
		_ = result.Errors[0].PropertyName.Should().Be("items[0].email");
		_ = result.Errors[0].ErrorMessage.Should().Be("Email is required");
	}

	[Fact]
	public void ItShouldUseTheCallerNonStringMessage() {
		var result = BulkEmailValidationSpec._Validate(
			["{\"email\":42}"],
			nonStringMessage: "Must be a string"
		);
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("Must be a string");
	}

	[Fact]
	public void ItShouldUseTheCallerBlankMessage() {
		var result = BulkEmailValidationSpec._Validate(
			["{\"email\":\"   \"}"],
			blankMessage: "Invalid email format"
		);
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("Invalid email format");
	}

	[Fact]
	public void ItShouldRejectAMalformedAddress() {
		var result = BulkEmailValidationSpec._Validate(["{\"email\":\"nope\"}"]);
		_ = result.Errors.Should().ContainSingle().Which.ErrorMessage
			.Should().Be("Invalid email format");
	}

	[Fact]
	public void ItShouldAcceptDistinctValidAddresses() {
		var result = BulkEmailValidationSpec._Validate([
			"{\"email\":\"a@example.com\"}",
			"{\"email\":\"b@example.com\"}",
		]);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldReportCaseInsensitiveDuplicatesOnce() {
		var result = BulkEmailValidationSpec._Validate([
			"{\"email\":\"A@Example.com\"}",
			"{\"email\":\"a@example.com\"}",
		]);
		_ = result.Errors.Should().ContainSingle();
		_ = result.Errors[0].PropertyName.Should().Be("Items");
		_ = result.Errors[0].ErrorMessage.Should().Be("Duplicate emails: A@Example.com");
	}
}
