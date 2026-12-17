namespace PublyApp.Api.Modules.Permissions.Lib;

/// <summary>First segment of a permission key, per scope (staff.*, tenant.*, project.*).</summary>
public static class PermissionScopeKeyPrefix {
	public static readonly string Staff = "staff";
	public static readonly string Tenant = "tenant";
	public static readonly string Project = "project";
}
