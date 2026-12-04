using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class BulkReactivateStaffUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class BulkReactivateStaffUsersBodyValidator
	: BulkGuidIdsValidator<BulkReactivateStaffUsersBody> {
	public BulkReactivateStaffUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}
