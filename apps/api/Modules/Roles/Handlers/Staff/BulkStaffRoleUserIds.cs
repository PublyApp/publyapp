using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

internal static class BulkStaffRoleUserIds {
	private const string _FieldName = "userIds";
	public static AppValidationProblemHttpResult Malformed(
		IReadOnlyCollection<string> invalidValues
	) {
		var errors = invalidValues.ToDictionary(
			_ => BulkStaffRoleUserIds._FieldName,
			value => new[] {
				$"{BulkStaffRoleUserIds._FieldName} contains '{value}', "
					+ "which is not a valid user id",
			}
		);
		return TypedProblems.ValidationProblem(
			$"One or more {BulkStaffRoleUserIds._FieldName} are malformed",
			ResponseKeys.RequestBodyValidationFailed,
			errors
		);
	}
}
