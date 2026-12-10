namespace PublyApp.Api.Modules.AuditLogs.Entities;

/// <summary>
/// Marks the static class in which a module declares the audit actions it writes.
/// <see cref="AuditActionsRegistry"/> discovers every marked class, so a new action
/// is one constant in its module file and needs no second registration.
/// </summary>
[AttributeUsage(AttributeTargets.Class, AllowMultiple = false, Inherited = false)]
public sealed class AuditActionsDeclarationAttribute : Attribute;
