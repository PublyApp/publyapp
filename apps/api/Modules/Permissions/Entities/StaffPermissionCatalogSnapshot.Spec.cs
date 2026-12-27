using FluentAssertions;

using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Entities;

/// <summary>
/// Pins the seeded staff permission catalog: every catalog, permission key, prefix and both
/// translations, byte for byte. Any drift here is a data migration, never a refactor.
/// </summary>
public sealed class StaffPermissionCatalogSnapshotSpec {
	private const string _ExpectedSnapshot = """
		AuditLogPermissionsForStaff|audit_logs|staff.audit_logs.export|Export audit logs|Export audit logs as CSV or JSON|Exporter les journaux d'audit|Exporter les journaux d'audit en CSV ou JSON
		AuditLogPermissionsForStaff|audit_logs|staff.audit_logs.get|Get audit log|View details of an audit log entry|Voir un journal d'audit|Voir les détails d'une entrée du journal d'audit
		AuditLogPermissionsForStaff|audit_logs|staff.audit_logs.list|List audit logs|View list of all audit logs|Lister les journaux d'audit|Voir la liste de tous les journaux d'audit
		InvitationPermissionsForStaff|invitations|staff.invitations.create_for_staff|Create an invitation for staff|Create an invitation for staff|Créer une invitation du staff|Créer une invitation du staff
		InvitationPermissionsForStaff|invitations|staff.invitations.get_for_staff|View an invitation for staff|View details of a staff invitation|Voir une invitation du staff|Voir les détails d'une invitation du staff
		InvitationPermissionsForStaff|invitations|staff.invitations.get_link_for_staff|Get invitation link for staff|Get invitation link for staff|Voir le lien d'une invitation du staff|Voir le lien d'une invitation du staff
		InvitationPermissionsForStaff|invitations|staff.invitations.list_for_staff|List invitations for staff|List invitations for staff|Lister les invitations du staff|Lister les invitations du staff
		InvitationPermissionsForStaff|invitations|staff.invitations.list_for_tenant|List invitations for an organization|List invitations for a specific organization|Lister les invitations d'une organisation|Lister les invitations d'une organisation
		InvitationPermissionsForStaff|invitations|staff.invitations.resend_for_staff|Resend invitation for staff|Resend invitation for staff|Renvoyer une invitation du staff|Renvoyer une invitation du staff
		InvitationPermissionsForStaff|invitations|staff.invitations.revoke_for_staff|Revoke an invitation for staff|Revoke an invitation for staff|Révoquer une invitation du staff|Révoquer une invitation du staff
		InvitationPermissionsForStaff|invitations|staff.invitations.revoke_for_tenant|Revoke an invitation for an organization|Revoke an invitation for a specific organization|Révoquer une invitation d'une organisation|Révoquer une invitation d'une organisation
		JobsPermissionsForStaff|jobs|staff.jobs.requeue|Requeue dead-lettered job|Requeue a dead-lettered job back into job_queue with its original envelope|Remettre en file une tâche en échec|Remettre en file une tâche en échec avec son enveloppe d'origine
		JobsPermissionsForStaff|jobs|staff.jobs.resolve|Resolve dead-letter triage|Resolve the external-state triage of a dead-lettered job|Résoudre le triage d'une tâche en échec|Résoudre le triage d'état externe d'une tâche en échec
		JobsPermissionsForStaff|jobs|staff.jobs.system_job_trigger|Trigger a system job now|Enqueue a system_job_definition's handler into job_queue outside its cron|Déclencher une tâche système maintenant|Mettre en file une tâche système hors de sa planification
		JobsPermissionsForStaff|jobs|staff.jobs.system_job_update|Update system job definition|Enable, disable, or change the cron of a system_job_definition row|Modifier une tâche système|Activer, désactiver ou modifier la planification d'une tâche système
		JobsPermissionsForStaff|jobs|staff.jobs.view|View jobs dashboard|List job queue runs, dead-letter rows, and system job definitions|Voir le tableau de bord des tâches|Lister les exécutions de la file, les tâches en échec et les tâches système
		PermissionPermissionsForStaff|permissions|staff.permissions.list_for_staff|List for staff|List permissions for staff|Lister les permissions du staff|Lister les permissions du staff
		PermissionPermissionsForStaff|permissions|staff.permissions.list_for_tenant|List for an organization|List permissions for an organization|Lister les permissions d'une organisation|Lister les permissions d'une organisation
		RolePermissionsForStaff|roles|staff.roles.create_for_staff|Create a staff role|Create a new staff role|Créer un rôle du staff|Créer un nouveau rôle du staff
		RolePermissionsForStaff|roles|staff.roles.create_for_tenant|Create an organization role|Create a new organization role|Créer un rôle d'une organisation|Créer un nouveau rôle d'une organisation
		RolePermissionsForStaff|roles|staff.roles.delete_for_staff|Delete a staff role|Delete a staff role|Supprimer un rôle du staff|Supprimer un rôle du staff
		RolePermissionsForStaff|roles|staff.roles.delete_for_tenant|Delete an organization role|Delete an organization role|Supprimer un rôle d'une organisation|Supprimer un rôle d'une organisation
		RolePermissionsForStaff|roles|staff.roles.get_for_staff|View a staff role|View a staff role|Voir un rôle du staff|Voir un rôle du staff
		RolePermissionsForStaff|roles|staff.roles.get_for_tenant|View an organization role|View a single organization role|Voir un rôle d'une organisation|Voir un rôle d'une organisation
		RolePermissionsForStaff|roles|staff.roles.list_for_staff|List staff roles|List all staff roles|Lister les rôles du staff|Lister tous les rôles du staff
		RolePermissionsForStaff|roles|staff.roles.list_for_tenant|List organization roles|List all organization roles|Lister les rôles d'une organisation|Lister tous les rôles d'une organisation
		RolePermissionsForStaff|roles|staff.roles.list_users_for_staff_role|List users assigned to a staff role|List users assigned to a staff role|Lister les utilisateurs affectés à un rôle du staff|Lister les utilisateurs affectés à un rôle du staff
		RolePermissionsForStaff|roles|staff.roles.list_users_for_tenant_role|List users assigned to an organization role|List users assigned to an organization role|Lister les utilisateurs affectés à un rôle d'une organisation|Lister les utilisateurs affectés à un rôle d'une organisation
		RolePermissionsForStaff|roles|staff.roles.update_for_staff|Update a staff role|Update a staff role|Modifier un rôle du staff|Modifier un rôle du staff
		RolePermissionsForStaff|roles|staff.roles.update_for_tenant|Update an organization role|Update an organization role|Modifier un rôle d'une organisation|Modifier un rôle d'une organisation
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.create|Create system notice|Create a new system notice|Créer une annonce système|Créer une nouvelle annonce système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.delete|Delete system notice|Delete a system notice|Supprimer une annonce système|Supprimer une annonce système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.get|Get system notice|View details of a system notice|Voir une annonce système|Voir les détails d'une annonce système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.list|List system notices|View list of all system notices|Lister les annonces système|Voir la liste de toutes les annonces système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.update|Update system notice|Update an existing system notice|Modifier une annonce système|Modifier une annonce système existante
		TenantPermissionsForStaff|tenants|staff.tenants.create|Create an organization|Create a new organization|Créer une organisation|Créer une nouvelle organisation
		TenantPermissionsForStaff|tenants|staff.tenants.delete|Delete an organization|Delete an organization|Supprimer une organisation|Supprimer une organisation
		TenantPermissionsForStaff|tenants|staff.tenants.get|View an organization|View an organization|Voir une organisation|Voir une organisation
		TenantPermissionsForStaff|tenants|staff.tenants.list|List organizations|List all organizations|Lister les organisations|Lister toutes les organisations
		TenantPermissionsForStaff|tenants|staff.tenants.reactivate|Reactivate an organization|Reactivate an organization|Réactiver une organisation|Réactiver une organisation
		TenantPermissionsForStaff|tenants|staff.tenants.restore|Restore an organization|Restore a soft-deleted organization|Restaurer une organisation|Restaurer une organisation supprimée
		TenantPermissionsForStaff|tenants|staff.tenants.suspend|Suspend an organization|Suspend an organization|Suspendre une organisation|Suspendre une organisation
		TenantPermissionsForStaff|tenants|staff.tenants.update|Update an organization|Update an organization|Modifier une organisation|Modifier une organisation
		UploadPermissionsForStaff|uploads|staff.uploads.create|Upload file|Upload an image file and receive a served URL|Téléverser un fichier|Téléverser une image et obtenir une URL
		UserPermissionsForStaff|users|staff.users.create_for_staff|Create a user for staff|Create a new user for staff|Créer un utilisateur du staff|Créer un nouvel utilisateur du staff
		UserPermissionsForStaff|users|staff.users.create_for_tenant|Create a user for an organization|Create a new user for an organization|Créer un utilisateur d'une organisation|Créer un nouvel utilisateur d'une organisation
		UserPermissionsForStaff|users|staff.users.delete_for_staff|Delete a user for staff|Delete a user for staff|Supprimer un utilisateur du staff|Supprimer un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.delete_for_tenant|Delete a user for an organization|Delete a user for an organization|Supprimer un utilisateur d'une organisation|Supprimer un utilisateur d'une organisation
		UserPermissionsForStaff|users|staff.users.get_for_staff|View a user for staff|View a user for staff|Voir un utilisateur du staff|Voir un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.get_for_tenant|View a user for an organization|View a user for an organization|Voir un utilisateur d'une organisation|Voir un utilisateur d'une organisation
		UserPermissionsForStaff|users|staff.users.get_roles_for_staff|View staff user roles|View roles assigned to a staff user|Voir les rôles d'un utilisateur du staff|Voir les rôles assignés à un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.list_for_staff|List for staff|List users for staff|Lister les utilisateurs du staff|Lister les utilisateurs du staff
		UserPermissionsForStaff|users|staff.users.list_for_tenant|List for an organization|List users for an organization|Lister les utilisateurs d'une organisation|Lister les utilisateurs d'une organisation
		UserPermissionsForStaff|users|staff.users.reactivate_for_staff|Reactivate a staff user|Reactivate a suspended staff user|Réactiver un utilisateur du staff|Réactiver un utilisateur du staff suspendu
		UserPermissionsForStaff|users|staff.users.suspend_for_staff|Suspend a staff user|Suspend a staff user|Suspendre un utilisateur du staff|Suspendre un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.update_email_for_staff|Update staff user email|Update a staff user's email (high risk)|Modifier l'e-mail d'un utilisateur du staff|Modifier l'e-mail d'un utilisateur du staff (risque élevé)
		UserPermissionsForStaff|users|staff.users.update_for_staff|Update a user for staff|Update a user for staff|Modifier un utilisateur du staff|Modifier un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.update_for_tenant|Update a user for an organization|Update a user for an organization|Modifier un utilisateur d'une organisation|Modifier un utilisateur d'une organisation
		UserPermissionsForStaff|users|staff.users.update_roles_for_staff|Update staff user roles|Assign or remove roles for a staff user|Modifier les rôles d'un utilisateur du staff|Assigner ou retirer des rôles à un utilisateur du staff
		""";

	[Fact]
	public void ItShouldKeepEveryStaffPermissionCatalogEntryByteIdentical() {
		var catalog = PermissionCatalogWalker.Enumerate(new StaffScopePermissions())
			.ToList();

		// The scope declares exactly 9 slices and every one of them yields at least
		// one permission: an empty or mistyped slice must fail here.
		var declaredSlices = typeof(StaffScopePermissions)
			.GetProperties()
			.Where(property => typeof(ISlicePermissions).IsAssignableFrom(property.PropertyType))
			.Select(property => property.PropertyType)
			.ToList();
		declaredSlices.Should()
			.HaveCount(9);
		catalog.Select(entry => entry.Slice.GetType())
			.Distinct()
			.Should()
			.BeEquivalentTo(declaredSlices);
		catalog.Should()
			.HaveCount(59);

		PermissionCatalogSnapshot.Render(catalog)
			.Should()
			.Be(StaffPermissionCatalogSnapshotSpec._ExpectedSnapshot);
	}
}
