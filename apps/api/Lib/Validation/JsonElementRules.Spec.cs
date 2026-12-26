using System.Text.Json;

using FluentAssertions;

using FluentValidation;

using FluentValidation.Results;

using PublyApp.Api.Lib.Extensions;

using Xunit;

namespace PublyApp.Api.Lib.Validation;

public sealed class JsonElementRulesSpec {
	/// <summary>
	/// MustBeRequiredPassword accesses AppEnvironment.Instance
	/// at construction time (PASSWORD_MIN_LENGTH). This static
	/// constructor initialises AppEnvironment once for the
	/// entire test class. Idempotent — safe when the
	/// integration-test suite has already called Initialize().
	/// </summary>
	static JsonElementRulesSpec() {
		AppEnvironment.Initialize();
	}

	// ----- models -----

	private class EmailModel {
		public JsonElement RequiredEmail { get; set; }
	}

	private class EmailLookupValidator : AbstractValidator<EmailModel> {
		public EmailLookupValidator() {
			this.RuleFor(x => x.RequiredEmail).MustBeRequiredEmail(isLookup: true);
		}
	}

	private class PasswordModel {
		public JsonElement RequiredPassword { get; set; }
	}

	private class RequiredStringModel {
		public JsonElement RequiredString { get; set; }
	}

	private class NullableStringModel {
		public JsonElement? NullableString { get; set; }
	}

	private class NullableNonEmptyStringModel {
		public JsonElement? Value { get; set; }
	}

	private class NullableUrlModel {
		public JsonElement? NullableUrl { get; set; }
	}

	private class PatchFieldUrlModel {
		public JsonElement PatchFieldUrl { get; set; }
	}

	private class NullableClearableUrlModel {
		public JsonElement? NullableClearableUrl { get; set; }
	}

	private class PatchFieldClearableUrlModel {
		public JsonElement PatchFieldClearableUrl { get; set; }
	}

	private class NullableBooleanModel {
		public JsonElement? NullableBoolean { get; set; }
	}

	private class NullableEmailModel {
		public JsonElement? NullableEmail { get; set; }
	}

	private class EncryptedIdModel {
		public JsonElement RequiredEncryptedId { get; set; }
	}

	private class GuidArrayModel {
		public JsonElement RequiredGuidArray { get; set; }
	}

	private class GuidArrayAllowingEmptyModel {
		public JsonElement GuidArrayAllowingEmpty { get; set; }
	}

	// ----- validators (one per concern) -----

	private class EmailValidator
		: AbstractValidator<EmailModel> {
		public EmailValidator() {
			this.RuleFor(x => x.RequiredEmail)
				.MustBeRequiredEmail();
		}
	}

	private class PasswordValidator
		: AbstractValidator<PasswordModel> {
		public PasswordValidator() {
			this.RuleFor(x => x.RequiredPassword)
				.MustBeRequiredPassword();
		}
	}

	private class RequiredStringValidator
		: AbstractValidator<RequiredStringModel> {
		public RequiredStringValidator() {
			this.RuleFor(x => x.RequiredString)
				.MustBeRequiredString("TestField");
		}
	}

	private class NullableStringValidator
		: AbstractValidator<NullableStringModel> {
		public NullableStringValidator() {
			this.RuleFor(x => x.NullableString)
				.MustBeNullableString("TestField");
		}
	}

	private class NullableNonEmptyStringValidator
		: AbstractValidator<NullableNonEmptyStringModel> {
		public NullableNonEmptyStringValidator() {
			this.RuleFor(x => x.Value)
				.MustBeNullableNonEmptyString(
					"TestField"
				);
		}
	}

	private class NullableUrlValidator
		: AbstractValidator<NullableUrlModel> {
		public NullableUrlValidator() {
			this.RuleFor(x => x.NullableUrl)
				.MustBeNullableUrl("TestField");
		}
	}

	private class PatchFieldUrlValidator
		: AbstractValidator<PatchFieldUrlModel> {
		public PatchFieldUrlValidator() {
			this.RuleFor(x => x.PatchFieldUrl)
				.MustBePatchFieldUrl("TestField");
		}
	}

	private class PatchFieldUrlMaxLengthValidator
		: AbstractValidator<PatchFieldUrlModel> {
		public PatchFieldUrlMaxLengthValidator() {
			this.RuleFor(x => x.PatchFieldUrl)
				.MustBePatchFieldUrl("TestField", 1024);
		}
	}

	private class NullableClearableUrlValidator
		: AbstractValidator<NullableClearableUrlModel> {
		public NullableClearableUrlValidator() {
			this.RuleFor(x => x.NullableClearableUrl)
				.MustBeNullableClearableUrl("TestField");
		}
	}

	private class PatchFieldClearableUrlValidator
		: AbstractValidator<PatchFieldClearableUrlModel> {
		public PatchFieldClearableUrlValidator() {
			this.RuleFor(x => x.PatchFieldClearableUrl)
				.MustBePatchFieldClearableUrl("TestField");
		}
	}

	private class NullableBooleanValidator
		: AbstractValidator<NullableBooleanModel> {
		public NullableBooleanValidator() {
			this.RuleFor(x => x.NullableBoolean)
				.MustBeNullableBoolean("TestField");
		}
	}

	private class NullableEmailValidator
		: AbstractValidator<NullableEmailModel> {
		public NullableEmailValidator() {
			this.RuleFor(x => x.NullableEmail)
				.MustBeNullableEmail();
		}
	}

	private class EncryptedIdValidator
		: AbstractValidator<EncryptedIdModel> {
		public EncryptedIdValidator() {
			this.RuleFor(x => x.RequiredEncryptedId)
				.MustBeRequiredEncryptedId();
		}
	}

	private class GuidArrayValidator
		: AbstractValidator<GuidArrayModel> {
		public GuidArrayValidator() {
			this.RuleFor(x => x.RequiredGuidArray)
				.MustBeRequiredGuidArray(
					"userIds",
					"userId",
					100
				);
		}
	}

	private class GuidArrayAllowingEmptyValidator
		: AbstractValidator<GuidArrayAllowingEmptyModel> {
		public GuidArrayAllowingEmptyValidator() {
			this.RuleFor(x => x.GuidArrayAllowingEmpty)
				.MustBeRequiredGuidArrayAllowingEmpty(
					"userIds",
					"userId",
					100
				);
		}
	}

	private class GuidArrayNamingInvalidItemsValidator
		: AbstractValidator<GuidArrayModel> {
		public GuidArrayNamingInvalidItemsValidator() {
			this.RuleFor(x => x.RequiredGuidArray)
				.MustBeRequiredGuidArray(
					"userIds",
					"userId",
					100,
					nameInvalidItems: true
				);
		}
	}

	// ==================== RequiredEmail ====================

	[Fact]
	public void ItShouldPassRequiredEmailWhenValid() {
		var email = JsonSerializer
			.SerializeToElement("test@example.com");
		var model = new EmailModel {
			RequiredEmail = email,
		};
		var result = new EmailValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailRequiredEmailWhenLongerThanTheSharedLimit() {
		var local = new string('a', StringExtensions.MaxEmailAddressLength - "@example.com".Length);
		var atLimit = new EmailModel {
			RequiredEmail = JsonSerializer.SerializeToElement($"{local}@example.com"),
		};
		var overLimit = new EmailModel {
			RequiredEmail = JsonSerializer.SerializeToElement($"{local}b@example.com"),
		};

		_ = new EmailValidator().Validate(atLimit).IsValid.Should().BeTrue();
		_ = new EmailValidator().Validate(overLimit).IsValid.Should().BeFalse();
		_ = new EmailLookupValidator().Validate(overLimit).IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailRequiredEmailWhenEmpty() {
		var model = new EmailModel {
			RequiredEmail = default,
		};
		var result = new EmailValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
		_ = result.Errors.Should()
			.Contain(
				e => e.ErrorMessage.Contains("required")
			);
	}

	[Fact]
	public void ItShouldFailRequiredEmailWhenInvalidFormat() {
		var email = JsonSerializer
			.SerializeToElement("not-an-email");
		var model = new EmailModel {
			RequiredEmail = email,
		};
		var result = new EmailValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ==================== RequiredPassword ====================

	[Fact]
	public void ItShouldPassRequiredPasswordWhenMeetsMinLength() {
		var minLen = AppEnvironment
			.Instance.PASSWORD_MIN_LENGTH;
		var pwd = JsonSerializer
			.SerializeToElement(
				new string('a', minLen)
			);
		var model = new PasswordModel {
			RequiredPassword = pwd,
		};
		var result = new PasswordValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailRequiredPasswordWhenBelowMinLength() {
		var pwd = JsonSerializer
			.SerializeToElement("abc");
		var model = new PasswordModel {
			RequiredPassword = pwd,
		};
		var result = new PasswordValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredPasswordWhenEmpty() {
		var model = new PasswordModel {
			RequiredPassword = default,
		};
		var result = new PasswordValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ==================== RequiredString ====================

	[Fact]
	public void ItShouldPassRequiredStringWhenNonEmpty() {
		var str = JsonSerializer
			.SerializeToElement("hello");
		var model = new RequiredStringModel {
			RequiredString = str,
		};
		var result = new RequiredStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailRequiredStringWhenEmpty() {
		var model = new RequiredStringModel {
			RequiredString = default,
		};
		var result = new RequiredStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredStringWhenWhitespace() {
		var str = JsonSerializer
			.SerializeToElement("   ");
		var model = new RequiredStringModel {
			RequiredString = str,
		};
		var result = new RequiredStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredStringWhenWrongType() {
		var num = JsonSerializer.SerializeToElement(42);
		var model = new RequiredStringModel {
			RequiredString = num,
		};
		var result = new RequiredStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ==================== NullableString ====================

	[Fact]
	public void ItShouldPassNullableStringWhenNull() {
		var model = new NullableStringModel {
			NullableString = null,
		};
		var result = new NullableStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableStringWhenJsonNull() {
		var model = new NullableStringModel {
			NullableString = JsonElement
				.Parse("null"),
		};
		var result = new NullableStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableStringWhenValidString() {
		var str = JsonSerializer
			.SerializeToElement("hello");
		var model = new NullableStringModel {
			NullableString = str,
		};
		var result = new NullableStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableStringWhenWrongType() {
		var num = JsonSerializer.SerializeToElement(42);
		var model = new NullableStringModel {
			NullableString = num,
		};
		var result = new NullableStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ============== NullableNonEmptyString ==============

	[Fact]
	public void ItShouldPassNullableNonEmptyStringWhenValid() {
		var str = JsonSerializer
			.SerializeToElement("hello");
		var model = new NullableNonEmptyStringModel {
			Value = str,
		};
		var result = new NullableNonEmptyStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableNonEmptyStringWhenEmpty() {
		var str = JsonSerializer
			.SerializeToElement("");
		var model = new NullableNonEmptyStringModel {
			Value = str,
		};
		var result = new NullableNonEmptyStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldPassNullableNonEmptyStringWhenNull() {
		var model = new NullableNonEmptyStringModel {
			Value = null,
		};
		var result = new NullableNonEmptyStringValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ==================== NullableUrl ====================

	[Fact]
	public void ItShouldPassNullableUrlWhenValidHttp() {
		var url = JsonSerializer
			.SerializeToElement("https://example.com");
		var model = new NullableUrlModel {
			NullableUrl = url,
		};
		var result = new NullableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableUrlWhenInvalid() {
		var url = JsonSerializer
			.SerializeToElement("not a url");
		var model = new NullableUrlModel {
			NullableUrl = url,
		};
		var result = new NullableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldPassNullableUrlWhenNull() {
		var model = new NullableUrlModel {
			NullableUrl = null,
		};
		var result = new NullableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableUrlWhenEmptyString() {
		var url = JsonSerializer.SerializeToElement("");
		var model = new NullableUrlModel {
			NullableUrl = url,
		};
		var result = new NullableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailNullableUrlWhenWhitespaceOnly() {
		var url = JsonSerializer.SerializeToElement("   ");
		var model = new NullableUrlModel {
			NullableUrl = url,
		};
		var result = new NullableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ==================== PatchFieldUrl ====================

	[Fact]
	public void ItShouldPassPatchFieldUrlWhenUndefined() {
		var model = new PatchFieldUrlModel();
		var result = new PatchFieldUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassPatchFieldUrlWhenJsonNull() {
		var model = new PatchFieldUrlModel {
			PatchFieldUrl = JsonSerializer.SerializeToElement((string?)null),
		};
		var result = new PatchFieldUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassPatchFieldUrlExactlyAtMaxBoundary() {
		var model = new PatchFieldUrlModel {
			PatchFieldUrl = JsonSerializer.SerializeToElement(
				"https://example.com/" + new string('a', 1004)
			),
		};
		var result = new PatchFieldUrlMaxLengthValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailPatchFieldUrlWhenOneOverMaxBoundary() {
		var model = new PatchFieldUrlModel {
			PatchFieldUrl = JsonSerializer.SerializeToElement(
				"https://example.com/" + new string('a', 1005)
			),
		};
		var result = new PatchFieldUrlMaxLengthValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ==================== NullableClearableUrl ====================

	[Fact]
	public void ItShouldPassNullableClearableUrlWhenNull() {
		var model = new NullableClearableUrlModel {
			NullableClearableUrl = null,
		};
		var result = new NullableClearableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ==================== PatchFieldClearableUrl ====================

	[Fact]
	public void ItShouldPassPatchFieldClearableUrlWhenUndefined() {
		var model = new PatchFieldClearableUrlModel();
		var result = new PatchFieldClearableUrlValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ==================== NullableBoolean ====================

	[Fact]
	public void ItShouldPassNullableBooleanWhenTrue() {
		var val = JsonSerializer
			.SerializeToElement(true);
		var model = new NullableBooleanModel {
			NullableBoolean = val,
		};
		var result = new NullableBooleanValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableBooleanWhenFalse() {
		var val = JsonSerializer
			.SerializeToElement(false);
		var model = new NullableBooleanModel {
			NullableBoolean = val,
		};
		var result = new NullableBooleanValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableBooleanWhenNull() {
		var model = new NullableBooleanModel {
			NullableBoolean = null,
		};
		var result = new NullableBooleanValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableBooleanWhenJsonNull() {
		var model = new NullableBooleanModel {
			NullableBoolean = JsonElement
				.Parse("null"),
		};
		var result = new NullableBooleanValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableBooleanWhenWrongType() {
		var str = JsonSerializer
			.SerializeToElement("true");
		var model = new NullableBooleanModel {
			NullableBoolean = str,
		};
		var result = new NullableBooleanValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ==================== NullableEmail ====================

	[Fact]
	public void ItShouldPassNullableEmailWhenValid() {
		var email = JsonSerializer
			.SerializeToElement("test@example.com");
		var model = new NullableEmailModel {
			NullableEmail = email,
		};
		var result = new NullableEmailValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableEmailWhenNull() {
		var model = new NullableEmailModel {
			NullableEmail = null,
		};
		var result = new NullableEmailValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableEmailWhenJsonNull() {
		var model = new NullableEmailModel {
			NullableEmail = JsonElement
				.Parse("null"),
		};
		var result = new NullableEmailValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableEmailWhenInvalid() {
		var email = JsonSerializer
			.SerializeToElement("not-an-email");
		var model = new NullableEmailModel {
			NullableEmail = email,
		};
		var result = new NullableEmailValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ================= RequiredGuidArray =================

	[Fact]
	public void ItShouldPassRequiredGuidArrayWhenValid() {
		var ids = JsonSerializer.SerializeToElement(
			new[] { Guid.NewGuid(), Guid.NewGuid() }
		);
		var model = new GuidArrayModel {
			RequiredGuidArray = ids,
		};
		var result = new GuidArrayValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailRequiredGuidArrayWhenNull() {
		var model = new GuidArrayModel {
			RequiredGuidArray = JsonElement
				.Parse("null"),
		};
		var result = new GuidArrayValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredGuidArrayWhenEmpty() {
		var model = new GuidArrayModel {
			RequiredGuidArray = JsonSerializer
				.SerializeToElement(Array.Empty<Guid>()),
		};
		var result = new GuidArrayValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredGuidArrayWithBlanketMessageWhenDefaultMode() {
		string[] invalidIds = [Guid.NewGuid().ToString(), "not-a-guid"];
		var model = new GuidArrayModel {
			RequiredGuidArray = JsonSerializer
				.SerializeToElement(invalidIds),
		};
		var result = new GuidArrayValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
		_ = result.Errors.Should()
			.Contain(e => e.ErrorMessage == "Every userId must be a valid GUID");
	}

	[Fact]
	public void ItShouldPassRequiredGuidArrayWhenValidAndNamingMode() {
		var ids = JsonSerializer.SerializeToElement(
			new[] { Guid.NewGuid(), Guid.NewGuid() }
		);
		var model = new GuidArrayModel {
			RequiredGuidArray = ids,
		};
		var result = new GuidArrayNamingInvalidItemsValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldNameEachOffendingItemWhenNamingMode() {
		string[] mixedIds = [Guid.NewGuid().ToString(), "not-a-guid", "also-not"];
		var model = new GuidArrayModel {
			RequiredGuidArray = JsonSerializer
				.SerializeToElement(mixedIds),
		};
		var result = new GuidArrayNamingInvalidItemsValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
		_ = result.Errors.Should()
			.Contain(e => e.ErrorMessage.Contains("'not-a-guid'", StringComparison.Ordinal))
			.And.Contain(e => e.ErrorMessage.Contains("'also-not'", StringComparison.Ordinal));
	}

	// ============= RequiredGuidArrayAllowingEmpty =============

	[Fact]
	public void ItShouldPassGuidArrayAllowingEmptyWhenValid() {
		var ids = JsonSerializer.SerializeToElement(
			new[] { Guid.NewGuid(), Guid.NewGuid() }
		);
		var model = new GuidArrayAllowingEmptyModel {
			GuidArrayAllowingEmpty = ids,
		};
		var result = new GuidArrayAllowingEmptyValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassGuidArrayAllowingEmptyWhenEmpty() {
		var model = new GuidArrayAllowingEmptyModel {
			GuidArrayAllowingEmpty = JsonSerializer
				.SerializeToElement(Array.Empty<Guid>()),
		};
		var result = new GuidArrayAllowingEmptyValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailGuidArrayAllowingEmptyWhenNull() {
		var model = new GuidArrayAllowingEmptyModel {
			GuidArrayAllowingEmpty = JsonElement
				.Parse("null"),
		};
		var result = new GuidArrayAllowingEmptyValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailGuidArrayAllowingEmptyWhenOverMaxCount() {
		var ids = Enumerable.Range(0, 101)
			.Select(_ => Guid.NewGuid())
			.ToArray();
		var model = new GuidArrayAllowingEmptyModel {
			GuidArrayAllowingEmpty = JsonSerializer
				.SerializeToElement(ids),
		};
		var result = new GuidArrayAllowingEmptyValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailGuidArrayAllowingEmptyWhenItemIsNotAValidGuid() {
		string[] invalidIds = ["not-a-guid"];
		var model = new GuidArrayAllowingEmptyModel {
			GuidArrayAllowingEmpty = JsonSerializer
				.SerializeToElement(invalidIds),
		};
		var result = new GuidArrayAllowingEmptyValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ================= RequiredEncryptedId =================

	[Fact]
	public void ItShouldPassRequiredEncryptedIdWhenValid() {
		var encrypted = Utils.CryptoUtils
			.EncryptString("test-value");
		var el = JsonSerializer
			.SerializeToElement(encrypted);
		var model = new EncryptedIdModel {
			RequiredEncryptedId = el,
		};
		var result = new EncryptedIdValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailRequiredEncryptedIdWhenEmpty() {
		var model = new EncryptedIdModel {
			RequiredEncryptedId = default,
		};
		var result = new EncryptedIdValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredEncryptedIdWhenInvalid() {
		var el = JsonSerializer
			.SerializeToElement("not-encrypted");
		var model = new EncryptedIdModel {
			RequiredEncryptedId = el,
		};
		var result = new EncryptedIdValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ============= MustBeRequiredStringWithLength =============

	private class RequiredStringLengthModel {
		public JsonElement Value { get; set; }
	}

	private class RequiredStringLengthValidator
		: AbstractValidator<RequiredStringLengthModel> {
		public RequiredStringLengthValidator() {
			this.RuleFor(x => x.Value)
				.MustBeRequiredStringWithLength("Value", 2, 10);
		}
	}

	[Fact]
	public void ItShouldFailRequiredStringWithLengthWhenEmpty() {
		var model = new RequiredStringLengthModel {
			Value = default,
		};
		var result = new RequiredStringLengthValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ============= MustBePatchFieldStringWithLength =============

	private class PatchStringLengthModel {
		public JsonElement Value { get; set; }
	}

	private class PatchStringLengthValidator
		: AbstractValidator<PatchStringLengthModel> {
		public PatchStringLengthValidator() {
			this.RuleFor(x => x.Value)
				.MustBePatchFieldStringWithLength("Value", 2, 10);
		}
	}

	[Fact]
	public void ItShouldPassPatchFieldStringWithLengthWhenUndefined() {
		var model = new PatchStringLengthModel {
			Value = default,
		};
		var result = new PatchStringLengthValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ============= MustBeNullableStringWithMaxLength =============

	private class NullableStringMaxLengthModel {
		public JsonElement? Value { get; set; }
	}

	private class NullableStringMaxLengthValidator
		: AbstractValidator<NullableStringMaxLengthModel> {
		public NullableStringMaxLengthValidator() {
			this.RuleFor(x => x.Value)
				.MustBeNullableStringWithMaxLength("Value", 10);
		}
	}

	[Fact]
	public void ItShouldPassNullableStringWithMaxLengthWhenNull() {
		var model = new NullableStringMaxLengthModel { Value = null };
		var result = new NullableStringMaxLengthValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableStringWithMaxLengthWhenJsonNull() {
		var model = new NullableStringMaxLengthModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new NullableStringMaxLengthValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ============= MustBePatchFieldStringWithMaxLength =============

	private class PatchStringMaxLengthModel {
		public JsonElement Value { get; set; }
	}

	private class PatchStringMaxLengthValidator
		: AbstractValidator<PatchStringMaxLengthModel> {
		public PatchStringMaxLengthValidator() {
			this.RuleFor(x => x.Value)
				.MustBePatchFieldStringWithMaxLength("Value", 10);
		}
	}

	[Fact]
	public void ItShouldPassPatchFieldStringWithMaxLengthWhenUndefined() {
		var model = new PatchStringMaxLengthModel { Value = default };
		var result = new PatchStringMaxLengthValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassPatchFieldStringWithMaxLengthWhenJsonNull() {
		var model = new PatchStringMaxLengthModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new PatchStringMaxLengthValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	private class PatchStringMaxLengthNoTrimValidator
		: AbstractValidator<PatchStringMaxLengthModel> {
		public PatchStringMaxLengthNoTrimValidator() {
			this.RuleFor(x => x.Value)
				.MustBePatchFieldStringWithMaxLength(
					"Value", 128, trim: false);
		}
	}

	private class PatchStringMaxLengthTrimValidator
		: AbstractValidator<PatchStringMaxLengthModel> {
		public PatchStringMaxLengthTrimValidator() {
			this.RuleFor(x => x.Value)
				.MustBePatchFieldStringWithMaxLength(
					"Value", 128, trim: true);
		}
	}

	[Fact]
	public void ItShouldPassPatchFieldStringWithMaxLengthExactlyAtBoundary() {
		var model = new PatchStringMaxLengthModel {
			Value = JsonSerializer.SerializeToElement(
				new string('a', 128)
			),
		};
		var result = new PatchStringMaxLengthNoTrimValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailPatchFieldStringWithMaxLengthWhenOneOverBoundary() {
		var model = new PatchStringMaxLengthModel {
			Value = JsonSerializer.SerializeToElement(
				new string('a', 129)
			),
		};
		var result = new PatchStringMaxLengthNoTrimValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void
	ItShouldFailPatchFieldStringWithMaxLengthWhenRawLengthExceedsBoundAfterTrim() {
		// The getter persists the raw (untrimmed) value, so with trim: false
		// a space-padded value is bounded by its raw length — a 129-char
		// "    ...a" must 422 even though its trimmed length is 1 (the
		// bypass the #1135 trim fix closes).
		var model = new PatchStringMaxLengthModel {
			Value = JsonSerializer.SerializeToElement(
				new string(' ', 128) + "a"
			),
		};
		var result = new PatchStringMaxLengthNoTrimValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void
	ItShouldPassPatchFieldStringWithMaxLengthWhenTrimmedLengthWithinBound() {
		// Contrast: the same space-padded value passes with trim: true — the
		// two flags genuinely differ, and call sites wanting a raw bound must
		// keep the default trim: false.
		var model = new PatchStringMaxLengthModel {
			Value = JsonSerializer.SerializeToElement(
				new string(' ', 128) + "a"
			),
		};
		var result = new PatchStringMaxLengthTrimValidator()
			.Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ============= MustBeRequiredIsoDateTime =============

	private class RequiredIsoDateTimeModel {
		public JsonElement Value { get; set; }
	}

	private class RequiredIsoDateTimeValidator
		: AbstractValidator<RequiredIsoDateTimeModel> {
		public RequiredIsoDateTimeValidator() {
			this.RuleFor(x => x.Value)
				.MustBeRequiredIsoDateTime("Value");
		}
	}

	[Fact]
	public void ItShouldFailRequiredIsoDateTimeWhenEmpty() {
		var model = new RequiredIsoDateTimeModel { Value = default };
		var result = new RequiredIsoDateTimeValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ============= MustBeNullableIsoDateTime =============

	private class NullableIsoDateTimeModel {
		public JsonElement? Value { get; set; }
	}

	private class NullableIsoDateTimeValidator
		: AbstractValidator<NullableIsoDateTimeModel> {
		public NullableIsoDateTimeValidator() {
			this.RuleFor(x => x.Value)
				.MustBeNullableIsoDateTime("Value");
		}
	}

	[Fact]
	public void ItShouldPassNullableIsoDateTimeWhenNull() {
		var model = new NullableIsoDateTimeModel { Value = null };
		var result = new NullableIsoDateTimeValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableIsoDateTimeWhenJsonNull() {
		var model = new NullableIsoDateTimeModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new NullableIsoDateTimeValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ============= MustBeRequiredTimezone =============

	private class RequiredTimezoneModel {
		public JsonElement Value { get; set; }
	}

	private class RequiredTimezoneValidator
		: AbstractValidator<RequiredTimezoneModel> {
		public RequiredTimezoneValidator() {
			this.RuleFor(x => x.Value)
				.MustBeRequiredTimezone("Value");
		}
	}

	[Fact]
	public void ItShouldFailRequiredTimezoneWhenEmpty() {
		var model = new RequiredTimezoneModel { Value = default };
		var result = new RequiredTimezoneValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
		_ = result.Errors.Should().Contain(
			e => e.ErrorMessage.Contains("required")
		);
	}

	[Fact]
	public void ItShouldFailRequiredTimezoneWhenJsonNull() {
		var model = new RequiredTimezoneModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new RequiredTimezoneValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredTimezoneWhenNotAString() {
		var model = new RequiredTimezoneModel {
			Value = JsonSerializer.SerializeToElement(42),
		};
		var result = new RequiredTimezoneValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailRequiredTimezoneWhenOverMaxLength() {
		var longZone = "Europe/" + new string('a', 64);
		var model = new RequiredTimezoneModel {
			Value = JsonSerializer.SerializeToElement(longZone),
		};
		var result = new RequiredTimezoneValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ============= trim: true vs default (raw) on boundary values =============

	private class RequiredStringLengthTrimModel {
		public JsonElement Value { get; set; }
	}

	// trim: true — a string that is exactly minLength chars when trimmed but shorter raw should pass
	// trim: false (default) — same string should fail the min check because raw < minLength
	private class RequiredStringLengthTrimValidator
		: AbstractValidator<RequiredStringLengthTrimModel> {
		public RequiredStringLengthTrimValidator() {
			// minLength=3, trim=true → "  ab  ".Trim().Length=2 → fail
			// minLength=3, trim=true → "  abc  ".Trim().Length=3 → pass
			this.RuleFor(x => x.Value)
				.MustBeRequiredStringWithLength("Value", 3, 20, trim: true);
		}
	}

	private class RequiredStringLengthRawValidator
		: AbstractValidator<RequiredStringLengthTrimModel> {
		public RequiredStringLengthRawValidator() {
			// minLength=3, trim=false (default) → "  a  ".Length=5 → pass raw (but Trim=1 fail trim)
			this.RuleFor(x => x.Value)
				.MustBeRequiredStringWithLength("Value", 3, 20);
		}
	}

	private class NullableStringMaxLengthTrimModel {
		public JsonElement? Value { get; set; }
	}

	private class NullableStringMaxLengthTrimValidator
		: AbstractValidator<NullableStringMaxLengthTrimModel> {
		public NullableStringMaxLengthTrimValidator() {
			// maxLength=5, trim=true → "hello  ".Trim().Length=5 → pass; "hello!  ".Trim().Length=6 → fail
			this.RuleFor(x => x.Value)
				.MustBeNullableStringWithMaxLength("Value", 5, trim: true);
		}
	}

	[Fact]
	public void ItShouldRejectNullableStringWithMaxLengthWhenJsonUndefined() {
		// MustBeNullableStringWithMaxLength must NOT accept an explicit JsonValueKind.Undefined
		// element (as opposed to wrapper-null which is OK).
		var validator = new NullableStringMaxLengthValidator();

		// wrapper-null (JsonElement? = null) → OK
		var wrapperNull = new NullableStringMaxLengthModel { Value = null };
		var wrapperNullResult = validator.Validate(wrapperNull);
		_ = wrapperNullResult.IsValid.Should().BeTrue();

		// explicit JsonValueKind.Undefined boxed as JsonElement? → must fail
		var undefinedElement = new NullableStringMaxLengthModel {
			Value = (JsonElement?)new JsonElement(), // default JsonElement has ValueKind=Undefined
		};
		var undefinedResult = validator.Validate(undefinedElement);
		_ = undefinedResult.IsValid.Should().BeFalse();
	}

	// ============= MustBePatchFieldIsoDateTime =============

	private class PatchIsoDateTimeModel {
		public JsonElement Value { get; set; }
	}

	private class PatchIsoDateTimeValidator
		: AbstractValidator<PatchIsoDateTimeModel> {
		public PatchIsoDateTimeValidator() {
			this.RuleFor(x => x.Value)
				.MustBePatchFieldIsoDateTime("Value");
		}
	}

	[Fact]
	public void ItShouldPassPatchFieldIsoDateTimeWhenUndefined() {
		var model = new PatchIsoDateTimeModel { Value = default };
		var result = new PatchIsoDateTimeValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassPatchFieldIsoDateTimeWhenJsonNull() {
		var model = new PatchIsoDateTimeModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new PatchIsoDateTimeValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	// ============= MustBeNullableNonEmptyGuid =============

	private class NullableNonEmptyGuidModel {
		public JsonElement? Value { get; set; }
	}

	private class NullableNonEmptyGuidValidator
		: AbstractValidator<NullableNonEmptyGuidModel> {
		public NullableNonEmptyGuidValidator() {
			this.RuleFor(x => x.Value)
				.MustBeNullableNonEmptyGuid("ProjectId");
		}
	}

	[Fact]
	public void ItShouldPassNullableNonEmptyGuidWhenWrapperNull() {
		var model = new NullableNonEmptyGuidModel { Value = null };
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableNonEmptyGuidWhenJsonNull() {
		var model = new NullableNonEmptyGuidModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableNonEmptyGuidWhenUndefined() {
		var model = new NullableNonEmptyGuidModel {
			Value = (JsonElement?)new JsonElement(),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassNullableNonEmptyGuidWhenValidGuid() {
		var model = new NullableNonEmptyGuidModel {
			Value = JsonSerializer.SerializeToElement(Guid.NewGuid().ToString()),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailNullableNonEmptyGuidWhenEmptyGuid() {
		var model = new NullableNonEmptyGuidModel {
			Value = JsonSerializer.SerializeToElement(Guid.Empty.ToString()),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailNullableNonEmptyGuidWhenEmptyString() {
		var model = new NullableNonEmptyGuidModel {
			Value = JsonSerializer.SerializeToElement(string.Empty),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailNullableNonEmptyGuidWhenNumber() {
		var model = new NullableNonEmptyGuidModel {
			Value = JsonElement.Parse("42"),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailNullableNonEmptyGuidWhenObject() {
		var model = new NullableNonEmptyGuidModel {
			Value = JsonElement.Parse("{\"a\":1}"),
		};
		var result = new NullableNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	// ============= MustBePatchFieldNonEmptyGuid =============

	private class PatchFieldNonEmptyGuidModel {
		public JsonElement Value { get; set; }
	}

	private class PatchFieldNonEmptyGuidValidator
		: AbstractValidator<PatchFieldNonEmptyGuidModel> {
		public PatchFieldNonEmptyGuidValidator() {
			this.RuleFor(x => x.Value)
				.MustBePatchFieldNonEmptyGuid("ProjectId");
		}
	}

	[Fact]
	public void ItShouldPassPatchFieldNonEmptyGuidWhenUndefined() {
		var model = new PatchFieldNonEmptyGuidModel { Value = default };
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassPatchFieldNonEmptyGuidWhenJsonNull() {
		var model = new PatchFieldNonEmptyGuidModel {
			Value = JsonElement.Parse("null"),
		};
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldPassPatchFieldNonEmptyGuidWhenValidGuid() {
		var model = new PatchFieldNonEmptyGuidModel {
			Value = JsonSerializer.SerializeToElement(Guid.NewGuid().ToString()),
		};
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldFailPatchFieldNonEmptyGuidWhenEmptyGuid() {
		var model = new PatchFieldNonEmptyGuidModel {
			Value = JsonSerializer.SerializeToElement(Guid.Empty.ToString()),
		};
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailPatchFieldNonEmptyGuidWhenEmptyString() {
		var model = new PatchFieldNonEmptyGuidModel {
			Value = JsonSerializer.SerializeToElement(string.Empty),
		};
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailPatchFieldNonEmptyGuidWhenNumber() {
		var model = new PatchFieldNonEmptyGuidModel {
			Value = JsonElement.Parse("42"),
		};
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	[Fact]
	public void ItShouldFailPatchFieldNonEmptyGuidWhenArray() {
		var model = new PatchFieldNonEmptyGuidModel {
			Value = JsonElement.Parse("[1,2]"),
		};
		var result = new PatchFieldNonEmptyGuidValidator().Validate(model);
		_ = result.IsValid.Should().BeFalse();
	}

	private sealed class AlignedIdsModel {
		public int? SiblingLength { get; set; }

		public JsonElement Ids { get; set; }
	}

	private sealed class AlignedIdsValidator : AbstractValidator<AlignedIdsModel> {
		public AlignedIdsValidator() {
			this.RuleFor(x => x.Ids)
				.MustBeNullableGuidArrayAlignedWith("SegmentIds", model => model.SiblingLength);
		}
	}

	private static bool _AlignedIdsValid(int siblingLength, string idsJson) {
		var model = new AlignedIdsModel {
			SiblingLength = siblingLength,
			Ids = JsonElement.Parse(idsJson),
		};
		return new AlignedIdsValidator().Validate(model).IsValid;
	}

	[Fact]
	public void ItShouldAcceptAlignedGuidsAndNullsInAnyNumber() {
		var a = Guid.NewGuid();
		JsonElementRulesSpec._AlignedIdsValid(3, $"[\"{a}\",null,null]").Should().BeTrue();
	}

	[Fact]
	public void ItShouldRejectAGuidArrayWhoseLengthDiffersFromItsSibling() {
		JsonElementRulesSpec._AlignedIdsValid(2, $"[\"{Guid.NewGuid()}\"]").Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectTheSameGuidRepeatedInAnotherCase() {
		var id = Guid.NewGuid();
		JsonElementRulesSpec._AlignedIdsValid(
			2, $"[\"{id.ToString().ToLowerInvariant()}\",\"{id.ToString().ToUpperInvariant()}\"]"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectTheSameGuidRepeatedInAnotherFormat() {
		var id = Guid.NewGuid();
		JsonElementRulesSpec._AlignedIdsValid(
			2, $"[\"{id:D}\",\"{id:N}\"]"
		).Should().BeFalse();
	}

	/// <summary>
	/// The value rules in one serializable table: a rule name selects the
	/// validator/model pair, and every row is one literal/expected pair.
	/// </summary>
	public static TheoryData<string, string, bool> ValueRuleCases {
		get {
			return new() {
				{ "patch-field-url", "https://example.com", true },
				{ "patch-field-url", "not a url", false },
				{ "patch-field-url", "", false },
				{ "patch-field-url-max-length", "   ", false },
				{ "nullable-clearable-url", "https://example.com", true },
				{ "nullable-clearable-url", "not a url", false },
				{ "nullable-clearable-url", "", true },
				{ "patch-field-clearable-url", "", true },
				{ "patch-field-clearable-url", "not a url", false },
				{ "required-guid-array", "not-an-array", false },
				{ "guid-array-allowing-empty", "not-an-array", false },
				{ "required-string-length", "hello", true },
				{ "required-string-length", "a", false },
				{ "required-string-length", "12345678901", false },
				{ "patch-field-string-length", "hello", true },
				{ "patch-field-string-length", "a", false },
				{ "patch-field-string-length", "12345678901", false },
				{ "nullable-string-max-length", "hello", true },
				{ "nullable-string-max-length", "12345678901", false },
				{ "patch-field-string-max-length", "hello", true },
				{ "patch-field-string-max-length", "12345678901", false },
				{ "patch-field-string-max-length", "", true },
				{ "required-iso-datetime", "2024-01-15T10:30:00Z", true },
				{ "required-iso-datetime", "not-a-date", false },
				{ "nullable-iso-datetime", "2024-01-15T10:30:00Z", true },
				{ "nullable-iso-datetime", "not-a-date", false },
				{ "required-timezone", "Europe/Paris", true },
				{ "required-timezone", "America/Argentina/Buenos_Aires", true },
				{ "required-timezone", "   ", false },
				{ "required-timezone", "Mars/Olympus_Mons", false },
				{ "required-timezone", "Europe/../etc", false },
				{ "required-string-length-trim", "  abc  ", true },
				{ "required-string-length-trim", "  ab  ", false },
				{ "required-string-length-raw", "  a  ", true },
				{ "nullable-string-max-length-trim", "hello  ", true },
				{ "nullable-string-max-length-trim", "hello!  ", false },
				{ "patch-field-iso-datetime", "2024-01-15T10:30:00Z", true },
				{ "patch-field-iso-datetime", "not-a-date", false },
				{ "nullable-non-empty-guid", "not-a-guid", false },
				{ "patch-field-non-empty-guid", "not-a-guid", false },
			};
		}
	}

	private static readonly Dictionary<
		string,
		Func<JsonElement, ValidationResult>
	> _ValueRules = new() {
		["patch-field-url"] = element => new PatchFieldUrlValidator().Validate(
			new PatchFieldUrlModel { PatchFieldUrl = element }
		),
		["patch-field-url-max-length"] = element => new PatchFieldUrlMaxLengthValidator().Validate(
			new PatchFieldUrlModel { PatchFieldUrl = element }
		),
		["nullable-clearable-url"] = element => new NullableClearableUrlValidator().Validate(
			new NullableClearableUrlModel { NullableClearableUrl = element }
		),
		["patch-field-clearable-url"] = element => new PatchFieldClearableUrlValidator().Validate(
			new PatchFieldClearableUrlModel { PatchFieldClearableUrl = element }
		),
		["required-guid-array"] = element => new GuidArrayValidator().Validate(
			new GuidArrayModel { RequiredGuidArray = element }
		),
		["guid-array-allowing-empty"] = element => new GuidArrayAllowingEmptyValidator().Validate(
			new GuidArrayAllowingEmptyModel { GuidArrayAllowingEmpty = element }
		),
		["required-string-length"] = element => new RequiredStringLengthValidator().Validate(
			new RequiredStringLengthModel { Value = element }
		),
		["patch-field-string-length"] = element => new PatchStringLengthValidator().Validate(
			new PatchStringLengthModel { Value = element }
		),
		["nullable-string-max-length"] = element => new NullableStringMaxLengthValidator().Validate(
			new NullableStringMaxLengthModel { Value = element }
		),
		["patch-field-string-max-length"] = element => new PatchStringMaxLengthValidator().Validate(
			new PatchStringMaxLengthModel { Value = element }
		),
		["required-iso-datetime"] = element => new RequiredIsoDateTimeValidator().Validate(
			new RequiredIsoDateTimeModel { Value = element }
		),
		["nullable-iso-datetime"] = element => new NullableIsoDateTimeValidator().Validate(
			new NullableIsoDateTimeModel { Value = element }
		),
		["required-timezone"] = element => new RequiredTimezoneValidator().Validate(
			new RequiredTimezoneModel { Value = element }
		),
		["required-string-length-trim"] = element => new RequiredStringLengthTrimValidator().Validate(
			new RequiredStringLengthTrimModel { Value = element }
		),
		["required-string-length-raw"] = element => new RequiredStringLengthRawValidator().Validate(
			new RequiredStringLengthTrimModel { Value = element }
		),
		["nullable-string-max-length-trim"] = element =>
			new NullableStringMaxLengthTrimValidator().Validate(
				new NullableStringMaxLengthTrimModel { Value = element }
			),
		["patch-field-iso-datetime"] = element => new PatchIsoDateTimeValidator().Validate(
			new PatchIsoDateTimeModel { Value = element }
		),
		["nullable-non-empty-guid"] = element => new NullableNonEmptyGuidValidator().Validate(
			new NullableNonEmptyGuidModel { Value = element }
		),
		["patch-field-non-empty-guid"] = element => new PatchFieldNonEmptyGuidValidator().Validate(
			new PatchFieldNonEmptyGuidModel { Value = element }
		),
	};

	[Theory]
	[MemberData(nameof(JsonElementRulesSpec.ValueRuleCases))]
	public void ItShouldApplyTheValueRule(string rule, string value, bool expected) {
		var result = JsonElementRulesSpec._ValueRules[rule](
			JsonSerializer.SerializeToElement(value)
		);
		_ = result.IsValid.Should().Be(expected);
	}
}
