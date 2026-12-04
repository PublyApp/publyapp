using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class BulkSuspendStaffUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class BulkSuspendStaffUsersBodyValidator
	: BulkGuidIdsValidator<BulkSuspendStaffUsersBody> {
	public BulkSuspendStaffUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}
