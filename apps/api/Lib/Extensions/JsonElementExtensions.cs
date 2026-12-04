using System.Runtime.CompilerServices;
using System.Text.Json;

using PublyApp.Api.Lib.Utils;

namespace PublyApp.Api.Lib.Extensions;

public static class JsonElementExtensions {
	public static string GetValueAsString(
		this JsonElement element,
		[CallerArgumentExpression(nameof(element))]
		string? propertyName = null
	) {
		if (element.ValueKind != JsonValueKind.String) {
			throw new InvalidOperationException(
				$"{propertyName} is not a string"
			);
		}
		var value = element.GetString();
		if (value is null) {
			throw new InvalidOperationException(
				$"{propertyName} is not a string"
			);
		}
		return value;
	}

	public static string GetValueAsString(
		this JsonElement? element,
		[CallerArgumentExpression(nameof(element))]
		string? propertyName = null
	) {
		if (element is not { } value) {
			throw new InvalidOperationException(
				$"{propertyName} is not a string"
			);
		}
		return value.GetValueAsString(propertyName);
	}

	public static string? GetValueAsStringOrNull(this JsonElement? element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element is null
			? null
			: element.Value.GetValueAsStringOrNull(propertyName);
	}

	/// <summary>
	/// Reads a clearable nullable string PATCH field out of a JSON object payload.
	/// Undefined means absent, Null means clear, a string means set. When
	/// <paramref name="trim"/> is true the value goes through
	/// <see cref="StringExtensions.ToTrimmedOrNull"/> first, so blank input clears
	/// the field instead of storing whitespace.
	/// </summary>
	public static PatchField<string?> ToPatchString(
		this JsonElement element,
		string fieldName,
		bool trim = false
	) {
		return element.ValueKind switch {
			JsonValueKind.Undefined => PatchField<string?>.Absent(),
			JsonValueKind.Null => PatchField<string?>.Set(null),
			JsonValueKind.String => PatchField<string?>.Set(
				trim
					? element.GetValueAsString().ToTrimmedOrNull()
					: element.GetValueAsString()
			),
			JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.Number
				or JsonValueKind.True
				or JsonValueKind.False => throw new InvalidOperationException(
				$"{fieldName} must be a string, null, or omitted"
			),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			),
		};
	}

	public static string? GetValueAsStringOrNull(this JsonElement element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element.ValueKind switch {
			JsonValueKind.Null => null,
			JsonValueKind.Undefined => null,
			JsonValueKind.String => element.GetString(),
			JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.Number
				or JsonValueKind.True
				or JsonValueKind.False => throw new InvalidOperationException(
					$"{propertyName} must be a string or null"
				),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			)
		};
	}

	public static bool GetValueAsBoolean(this JsonElement? element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element is not null && element.Value.GetValueAsBoolean(propertyName);
	}

	public static bool GetValueAsBoolean(this JsonElement element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element.ValueKind switch {
			JsonValueKind.Null => false,
			JsonValueKind.Undefined => false,
			JsonValueKind.True => true,
			JsonValueKind.False => false,
			JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.String
				or JsonValueKind.Number => throw new InvalidOperationException(
					$"{propertyName} must be a boolean or null"
				),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			)
		};
	}

	public static Guid GetValueAsGuid(
		this JsonElement element,
		[CallerArgumentExpression(nameof(element))]
		string? propertyName = null
	) {
		if (element.ValueKind != JsonValueKind.String) {
			throw new InvalidOperationException(
				$"{propertyName} must be a guid"
			);
		}
		var guidStr = element.GetString();
		if (guidStr is null) {
			throw new InvalidOperationException(
				$"{propertyName} is not a guid"
			);
		}
		return Guid.Parse(guidStr);
	}

	public static Guid GetValueAsGuid(
		this JsonElement? element,
		[CallerArgumentExpression(nameof(element))]
		string? propertyName = null
	) {
		if (element is not { } value
			|| value.ValueKind
				is JsonValueKind.Null
				or JsonValueKind.Undefined) {
			throw new InvalidOperationException(
				$"{propertyName} is not a guid"
			);
		}
		return value.GetValueAsGuid(propertyName);
	}

	public static Guid? GetValueAsGuidOrNull(
		this JsonElement element,
		[CallerArgumentExpression(nameof(element))]
		string? propertyName = null
	) {
		return element.ValueKind switch {
			JsonValueKind.Undefined => null,
			JsonValueKind.Null => null,
			JsonValueKind.String => Guid.TryParse(
				element.GetString(), out var guid
			) ? guid : throw new InvalidOperationException(
				$"{propertyName} must be a valid GUID"
			),
			JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.Number
				or JsonValueKind.True
				or JsonValueKind.False => throw new InvalidOperationException(
					$"{propertyName} must be a valid GUID or null"
				),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			),
		};
	}

	public static Guid? GetValueAsGuidOrNull(
		this JsonElement? element,
		[CallerArgumentExpression(nameof(element))]
		string? propertyName = null
	) {
		return element is null
			? null
			: element.Value.GetValueAsGuidOrNull(propertyName);
	}

	/// <summary>
	/// Reads a JSON array of GUID strings into a list, in order. The array shape is
	/// the caller validator's job; this only turns already-validated items into GUIDs.
	/// </summary>
	public static List<Guid> ToGuidArray(this JsonElement element) {
		var ids = new List<Guid>();
		foreach (var item in element.EnumerateArray()) {
			ids.Add(item.GetValueAsGuid());
		}

		return ids;
	}

	/// Non-throwing sibling of <see cref="ToGuidArray"/> for handlers that answer a 422.
	public static bool TryGetGuidArray(
		this JsonElement element,
		out List<Guid> ids,
		out List<string> invalidValues
	) {
		ids = [];
		invalidValues = [];
		if (element.ValueKind != JsonValueKind.Array) {
			invalidValues.Add(element.GetRawText());
			return false;
		}
		foreach (var item in element.EnumerateArray()) {
			var raw = item.ValueKind == JsonValueKind.String ? item.GetString() : null;
			if (raw is not null && Guid.TryParse(raw, out var id)) {
				ids.Add(id);
			} else {
				invalidValues.Add(raw ?? item.GetRawText());
			}
		}
		return invalidValues.Count == 0;
	}

	/// <summary>
	/// Like <see cref="ToGuidArray"/>, but an omitted or null property means "no ids"
	/// — the optional role-selection shape, where absent is valid and empty.
	/// </summary>
	public static List<Guid> ToGuidArrayOrEmpty(this JsonElement element) {
		return element.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null
			? []
			: element.ToGuidArray();
	}

	/// <summary>
	/// Same parse as <see cref="ToGuidArray"/> for payloads whose validator already
	/// owns the messages: keeps the post-validation invariant wording ("X must be an
	/// array", "X is null after validation") of the bulk bodies that used it.
	/// </summary>
	public static List<Guid> ToValidatedGuidArray(
		this JsonElement element,
		string fieldName,
		string itemName
	) {
		if (element.ValueKind != JsonValueKind.Array) {
			throw new InvalidOperationException($"{fieldName} must be an array");
		}

		var ids = new List<Guid>();
		foreach (var item in element.EnumerateArray()) {
			var raw = item.GetString();
			if (raw is null) {
				throw new InvalidOperationException(
					$"{itemName} is null after validation"
				);
			}

			ids.Add(Guid.Parse(raw));
		}

		return ids;
	}

	public static int GetValueAsInt32(this JsonElement element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element.ValueKind switch {
			JsonValueKind.Number => element.GetInt32(),
			JsonValueKind.Undefined
				or JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.String
				or JsonValueKind.True
				or JsonValueKind.False
				or JsonValueKind.Null => throw new InvalidOperationException(
					$"{propertyName} must be a number"
				),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			)
		};
	}

	public static int? GetValueAsInt32OrNull(this JsonElement? element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element is null
			? null
			: element.Value.GetValueAsInt32OrNull(propertyName);
	}

	public static int? GetValueAsInt32OrNull(this JsonElement element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element.ValueKind switch {
			JsonValueKind.Null => null,
			JsonValueKind.Undefined => null,
			JsonValueKind.Number => element.GetInt32(),
			JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.String
				or JsonValueKind.True
				or JsonValueKind.False => throw new InvalidOperationException(
					$"{propertyName} must be a number or null"
				),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			)
		};
	}

	public static DateTime GetValueAsDateTime(this JsonElement element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		if (element.ValueKind != JsonValueKind.String) {
			throw new InvalidOperationException(
				$"{propertyName} is not a valid date"
			);
		}
		if (!DateUtils.TryParseIsoUtc(
			element.GetString(), out var utc
		)) {
			throw new InvalidOperationException(
				$"{propertyName} is not a valid ISO 8601 date"
			);
		}
		return utc;
	}

	public static DateTime? GetValueAsDateTimeOrNull(this JsonElement? element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element is null
			? null
			: element.Value.GetValueAsDateTimeOrNull(propertyName);
	}

	public static DateTime? GetValueAsDateTimeOrNull(this JsonElement element, [CallerArgumentExpression(nameof(element))] string? propertyName = null) {
		return element.ValueKind switch {
			JsonValueKind.Null => null,
			JsonValueKind.Undefined => null,
			JsonValueKind.String => JsonElementExtensions._ParseDateTimeUtcOrThrow(
				element.GetString(), propertyName
			),
			JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.Number
				or JsonValueKind.True
				or JsonValueKind.False => throw new InvalidOperationException(
				$"{propertyName} must be a valid date or null"
			),
			_ => throw new ArgumentOutOfRangeException(
				nameof(element),
				element.ValueKind,
				$"Unhandled JsonValueKind: {element.ValueKind}"
			)
		};
	}

	/// <summary>
	/// Reads a non-blank string property out of a JSON object payload. Returns null
	/// when the payload is not an object, the property is absent, or the property is
	/// not a non-blank string — the shape provider HTTP clients need when probing a
	/// success/error envelope.
	/// </summary>
	public static string? GetStringPropertyOrNull(this JsonElement payload, string name) {
		if (payload.ValueKind != JsonValueKind.Object) {
			return null;
		}

		if (!payload.TryGetProperty(name, out var value)) {
			return null;
		}

		if (value.ValueKind != JsonValueKind.String) {
			return null;
		}

		var text = value.GetString();
		return string.IsNullOrWhiteSpace(text) ? null : text;
	}

	private static DateTime _ParseDateTimeUtcOrThrow(
		string? raw, string? propertyName
	) {
		if (!DateUtils.TryParseIsoUtc(raw, out var utc)) {
			throw new InvalidOperationException(
				$"{propertyName} is not a valid ISO 8601 date"
			);
		}
		return utc;
	}
}
