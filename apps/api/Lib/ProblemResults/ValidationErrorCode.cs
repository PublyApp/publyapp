using System.Text.Json.Serialization;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// One machine-readable field error: a stable snake_case code and the
/// values its message is built from (for example min = 12). The client translates
/// the pair into the viewer's language; the English text stays in the problem's errors member.
/// </summary>
public sealed record ValidationErrorCode(
	[property: JsonPropertyName("code")] string Code,
	[property: JsonPropertyName("params")] IDictionary<string, string> Params
);
