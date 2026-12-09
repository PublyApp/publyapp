using System.Reflection;
using System.Text.Json;
using System.Text.RegularExpressions;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Validation;

/// <summary>
/// Every code the API can emit has a sentence in both languages: a code missing from
/// validation.{en,fr}.json would silently show the generic "not valid" text.
/// </summary>
public sealed partial class ValidationErrorCodesSpec {
	static ValidationErrorCodesSpec() {
		AppEnvironment.Initialize();
	}

	// i18next plural forms of one key (`min_length_one`, `min_length_other`, ...).
	[GeneratedRegex("_(zero|one|two|few|many|other)$")]
	private static partial Regex _PluralSuffix();

	private static string[] _EmittableCodes() {
		return typeof(ValidationErrorCodes)
			.GetFields(BindingFlags.Public | BindingFlags.Static)
			.Where(field => field.IsLiteral && field.FieldType == typeof(string))
			.Select(field => (string)(field.GetRawConstantValue() ?? string.Empty))
			.ToArray();
	}

	private static string[] _CatalogueCodes(string language) {
		var path = AppEnvironment.FindFileUpwards(
			$"packages/shared-ts/src/lib/i18n/json/validation.{language}.json"
		);
		if (path is null) {
			throw new InvalidOperationException($"validation.{language}.json not found");
		}

		using var document = JsonDocument.Parse(File.ReadAllText(path));
		return document.RootElement.EnumerateObject()
			.Select(property => ValidationErrorCodesSpec._PluralSuffix().Replace(property.Name, string.Empty))
			.Distinct()
			.ToArray();
	}

	[Theory]
	[InlineData("en")]
	[InlineData("fr")]
	public void ItShouldHaveASentenceForEveryEmittableCode(string language) {
		var codes = ValidationErrorCodesSpec._EmittableCodes();

		codes.Should().NotBeEmpty();
		ValidationErrorCodesSpec._CatalogueCodes(language).Should().Contain(codes);
	}

	[Fact]
	public void ItShouldNotDefineTheSameCodeTwice() {
		var codes = ValidationErrorCodesSpec._EmittableCodes();

		codes.Should().OnlyHaveUniqueItems();
	}
}
