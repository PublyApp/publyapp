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
		AuditLogPermissionsForStaff|audit_logs|staff.audit_logs.get|Get audit log|View details of an audit log entry|Voir un journal d'audit|Voir les details d'une entree du journal d'audit
		AuditLogPermissionsForStaff|audit_logs|staff.audit_logs.list|List audit logs|View list of all audit logs|Lister les journaux d'audit|Voir la liste de tous les journaux d'audit
		InvitationPermissionsForStaff|invitations|staff.invitations.create_for_staff|Create an invitation for staff|Create an invitation for staff|Créer une invitation pour le staff|Créer une invitation pour le staff
		InvitationPermissionsForStaff|invitations|staff.invitations.get_for_staff|View an invitation for staff|View details of a staff invitation|Voir une invitation pour le staff|Voir les détails d'une invitation pour le staff
		InvitationPermissionsForStaff|invitations|staff.invitations.get_link_for_staff|Get invitation link for staff|Get invitation link for staff|Récupérer le lien d'invitation pour le staff|Récupérer le lien d'invitation pour le staff
		InvitationPermissionsForStaff|invitations|staff.invitations.list_for_staff|List invitations for staff|List invitations for staff|Lister les invitations pour le staff|Lister les invitations pour le staff
		InvitationPermissionsForStaff|invitations|staff.invitations.list_for_tenant|List invitations for tenant|List invitations for a specific tenant|Lister les invitations pour le tenant|Lister les invitations pour un tenant spécifique
		InvitationPermissionsForStaff|invitations|staff.invitations.resend_for_staff|Resend invitation for staff|Resend invitation for staff|Renvoyer une invitation pour le staff|Renvoyer une invitation pour le staff
		InvitationPermissionsForStaff|invitations|staff.invitations.revoke_for_staff|Revoke an invitation for staff|Revoke an invitation for staff|Révoquer une invitation pour le staff|Révoquer une invitation pour le staff
		InvitationPermissionsForStaff|invitations|staff.invitations.revoke_for_tenant|Revoke an invitation for tenant|Revoke an invitation for a specific tenant|Révoquer une invitation pour le tenant|Révoquer une invitation pour un tenant spécifique
		JobsPermissionsForStaff|jobs|staff.jobs.requeue|Requeue dead-lettered job|Requeue a dead-lettered job back into job_queue with its original envelope|Remettre en file un job dead-letter|Remettre en file un job dead-letter avec son enveloppe d'origine
		JobsPermissionsForStaff|jobs|staff.jobs.resolve|Resolve dead-letter triage|Resolve the external-state triage of a dead-lettered job|Resoudre le triage des jobs echoues|Resoudre le triage d'etat externe d'un job arrive en dead-letter
		JobsPermissionsForStaff|jobs|staff.jobs.system_job_trigger|Trigger a system job now|Enqueue a system_job_definition's handler into job_queue outside its cron|Declencher un job systeme maintenant|Mettre en file le handler d'une system_job_definition hors de sa cron
		JobsPermissionsForStaff|jobs|staff.jobs.system_job_update|Update system job definition|Enable, disable, or change the cron of a system_job_definition row|Mettre a jour une definition de job systeme|Activer, desactiver, ou modifier la cron d'une ligne system_job_definition
		JobsPermissionsForStaff|jobs|staff.jobs.view|View jobs dashboard|List job queue runs, dead-letter rows, and system job definitions|Voir le tableau de bord des jobs|Lister les executions de la file, les entrees dead-letter, et les jobs systeme
		PermissionPermissionsForStaff|permissions|staff.permissions.list_for_staff|List for staff|List permissions for staff|Lister les permissions du staff|Lister les permissions du staff
		PermissionPermissionsForStaff|permissions|staff.permissions.list_for_tenant|List for tenant|List permissions for tenant|Lister les permissions d'un tenant|Lister les permissions d'un tenant
		RolePermissionsForStaff|roles|staff.roles.create_for_staff|Create a staff role|Create a new staff role|Créer un profil du staff|Créer un nouveau profil du staff
		RolePermissionsForStaff|roles|staff.roles.create_for_tenant|Create a tenant role|Create a new tenant role|Créer un profil d'un tenant|Créer un nouveau profil d'un tenant
		RolePermissionsForStaff|roles|staff.roles.delete_for_staff|Delete a staff role|Delete a staff role|Supprimer un profil de staff|Supprimer un profil de staff
		RolePermissionsForStaff|roles|staff.roles.delete_for_tenant|Delete a tenant role|Delete a tenant role|Supprimer un profil d'un tenant|Supprimer un profil d'un tenant
		RolePermissionsForStaff|roles|staff.roles.get_for_staff|View a staff role|View a staff role|Voir un profil du staff|Voir un profil du staff
		RolePermissionsForStaff|roles|staff.roles.get_for_tenant|View a tenant role|View a single tenant role|Voir un profil d'un tenant|Voir un seul profil d'un tenant
		RolePermissionsForStaff|roles|staff.roles.list_for_staff|List staff roles|List all staff roles|Liste les profils du staff|Liste tous les profils du staff
		RolePermissionsForStaff|roles|staff.roles.list_for_tenant|List tenant roles|List all tenant roles|Liste les profils du tenant|Liste tous les profils du tenant
		RolePermissionsForStaff|roles|staff.roles.list_users_for_staff_role|List users assigned to a staff role|List users assigned to a staff role|Lister les utilisateurs affectés à un profil du staff|Lister les utilisateurs affectés à un profil du staff
		RolePermissionsForStaff|roles|staff.roles.list_users_for_tenant_role|List users assigned to a tenant role|List users assigned to a tenant role|Lister les utilisateurs affectés à un profil du tenant|Lister les utilisateurs affectés à un profil du tenant
		RolePermissionsForStaff|roles|staff.roles.update_for_staff|Update a staff role|Update a staff role|Mise à jour d'un profil du staff|Mettre à jour un profil de staff
		RolePermissionsForStaff|roles|staff.roles.update_for_tenant|Update a tenant role|Update a tenant role|Mise à jour d'un profil d'un tenant|Mettre à jour un profil d'un tenant
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.create|Create system notice|Create a new system notice|Créer un avis système|Créer un nouvel avis système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.delete|Delete system notice|Delete a system notice|Supprimer un avis système|Supprimer un avis système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.get|Get system notice|View details of a system notice|Voir un avis système|Voir les détails d'un avis système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.list|List system notices|View list of all system notices|Lister les avis système|Voir la liste de tous les avis système
		SystemNoticePermissionsForStaff|system_notices|staff.system_notices.update|Update system notice|Update an existing system notice|Mettre à jour un avis système|Mettre à jour un avis système existant
		TenantPermissionsForStaff|tenants|staff.tenants.create|Create a tenant|Create a new tenant|Créer un tenant|Créer un nouveau tenant
		TenantPermissionsForStaff|tenants|staff.tenants.delete|Delete a tenant|Delete a tenant|Supprimer un tenant|Supprimer un tenant
		TenantPermissionsForStaff|tenants|staff.tenants.get|View a tenant|View a tenant|Voir un tenant|Voir un tenant
		TenantPermissionsForStaff|tenants|staff.tenants.list|List tenants|List all tenants|Liste les tenants|Liste tous les tenants
		TenantPermissionsForStaff|tenants|staff.tenants.reactivate|Reactivate a tenant|Reactivate a tenant|Réactiver un tenant|Réactiver un tenant
		TenantPermissionsForStaff|tenants|staff.tenants.restore|Restore a tenant|Restore a soft-deleted tenant|Restaurer un tenant|Restaurer un tenant supprimé
		TenantPermissionsForStaff|tenants|staff.tenants.suspend|Suspend a tenant|Suspend a tenant|Suspendre un tenant|Suspendre un tenant
		TenantPermissionsForStaff|tenants|staff.tenants.update|Update a tenant|Update a tenant|Mettre à jour un tenant|Mettre à jour un tenant
		UploadPermissionsForStaff|uploads|staff.uploads.create|Upload file|Upload an image file and receive a served URL|Téléverser un fichier|Téléverser une image et obtenir une URL
		UserPermissionsForStaff|users|staff.users.create_for_staff|Create a user for staff|Create a new user for staff|Créer un utilisateur du staff|Créer un nouvel utilisateur du staff
		UserPermissionsForStaff|users|staff.users.create_for_tenant|Create a user for tenant|Create a new user for tenant|Créer un utilisateur d'un tenant|Créer un nouvel utilisateur d'un tenant
		UserPermissionsForStaff|users|staff.users.delete_for_staff|Delete a user for staff|Delete a user for staff|Supprimer un utilisateur du staff|Supprimer un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.delete_for_tenant|Delete a user for tenant|Delete a user for tenant|Supprimer un utilisateur d'un tenant|Supprimer un utilisateur d'un tenant
		UserPermissionsForStaff|users|staff.users.get_for_staff|View a user for staff|View a user for staff|Voir un utilisateur du staff|Voir un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.get_for_tenant|View a user for tenant|View a user for tenant|Voir un utilisateur d'un tenant|Voir un utilisateur d'un tenant
		UserPermissionsForStaff|users|staff.users.get_roles_for_staff|View staff user roles|View roles assigned to a staff user|Voir les profils d'un utilisateur du staff|Voir les profils assignés à un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.list_for_staff|List for staff|List users for staff|Lister les utilisateurs du staff|Lister les utilisateurs du staff
		UserPermissionsForStaff|users|staff.users.list_for_tenant|List for tenant|List users for tenant|Lister les utilisateurs d'un tenant|Lister les utilisateurs d'un tenant
		UserPermissionsForStaff|users|staff.users.reactivate_for_staff|Reactivate a staff user|Reactivate a suspended staff user|Réactiver un utilisateur du staff|Réactiver un utilisateur du staff suspendu
		UserPermissionsForStaff|users|staff.users.suspend_for_staff|Suspend a staff user|Suspend a staff user|Suspendre un utilisateur du staff|Suspendre un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.update_email_for_staff|Update staff user email|Update a staff user's email (high risk)|Mettre à jour l'email d'un utilisateur du staff|Mettre à jour l'email d'un utilisateur du staff (risque élevé)
		UserPermissionsForStaff|users|staff.users.update_for_staff|Update a user for staff|Update a user for staff|Mettre à jour un utilisateur du staff|Mettre à jour un utilisateur du staff
		UserPermissionsForStaff|users|staff.users.update_for_tenant|Update a user for tenant|Update a user for tenant|Mettre à jour un utilisateur d'un tenant|Mettre à jour un utilisateur d'un tenant
		UserPermissionsForStaff|users|staff.users.update_roles_for_staff|Update staff user roles|Assign or remove roles for a staff user|Mettre à jour les profils d'un utilisateur du staff|Assigner ou retirer des profils à un utilisateur du staff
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
