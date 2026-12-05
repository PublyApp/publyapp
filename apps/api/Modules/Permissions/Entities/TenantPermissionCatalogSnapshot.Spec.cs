using System.Reflection;

using FluentAssertions;

using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Entities;

/// <summary>
/// Pins the seeded tenant permission catalog: every catalog, permission key, prefix and both
/// translations, byte for byte. Any drift here is a data migration, never a refactor.
/// </summary>
public sealed class TenantPermissionCatalogSnapshotSpec {
	private const string _ExpectedSnapshot = """
		AnalyticsPermissionsForTenant|analytics|tenant.analytics.export|Export reports|Export analytics reports|Exporter les rapports|Exporter les rapports de statistiques
		AnalyticsPermissionsForTenant|analytics|tenant.analytics.view|View analytics|View performance analytics|Voir les statistiques|Consulter les statistiques de performance
		ApprovalPermissionsForTenant|approvals|tenant.approvals.request|Request approval|Submit draft posts to the approval workflow before publishing|Demander une approbation|Soumettre des brouillons au circuit d'approbation avant diffusion
		ApprovalPermissionsForTenant|approvals|tenant.approvals.review|Review & approve|Approve or reject posts submitted to the approval workflow|Examiner et approuver|Approuver ou rejeter les contenus soumis au circuit de validation
		AuditLogPermissionsForTenant|audit_logs|tenant.audit_logs.view|View audit logs|View the audit log history|Voir les journaux d'audit|Consulter l'historique des journaux d'audit
		BillingPermissionsForTenant|billing|tenant.billing.manage|Manage billing|Manage the subscription and payment methods|Gérer la facturation|Gérer l'abonnement et les moyens de paiement
		BillingPermissionsForTenant|billing|tenant.billing.view|View billing|View billing and invoices|Voir la facturation|Consulter la facturation et les factures
		CalendarPermissionsForTenant|calendar|tenant.calendar.manage|Manage calendar|Reschedule and organize the content calendar|Gérer le calendrier|Réorganiser les contenus et modifier leurs dates de diffusion
		CalendarPermissionsForTenant|calendar|tenant.calendar.view|View calendar|View the content calendar|Voir le calendrier|Consulter le calendrier de contenu
		ChannelPermissionsForTenant|channels|tenant.channels.connect|Connect channels|Connect new publishing channels|Connecter des canaux|Connecter de nouveaux canaux de publication
		ChannelPermissionsForTenant|channels|tenant.channels.disconnect|Disconnect channels|Disconnect publishing channels|Déconnecter des canaux|Déconnecter des canaux de publication
		ChannelPermissionsForTenant|channels|tenant.channels.manage|Manage channels|Manage channel settings and credentials|Gérer les canaux|Gérer les paramètres et les identifiants des canaux
		ChannelPermissionsForTenant|channels|tenant.channels.view|View channels|View connected publishing channels|Voir les canaux|Consulter les canaux de publication connectés
		InvitationPermissionsForTenant|invitations|tenant.invitations.create|Create invitations|Send people a link to join the tenant with assigned access|Créer des invitations|Envoyer un lien pour rejoindre le tenant avec les accès attribués
		InvitationPermissionsForTenant|invitations|tenant.invitations.resend|Resend invitations|Send the email for an existing pending invitation again|Renvoyer les invitations|Envoyer de nouveau le courriel d'une invitation en attente
		InvitationPermissionsForTenant|invitations|tenant.invitations.revoke|Revoke invitations|Invalidate a pending invitation so its link can no longer be used|Révoquer des invitations|Invalider une invitation en attente pour rendre son lien inutilisable
		InvitationPermissionsForTenant|invitations|tenant.invitations.view|View invitations|View pending invitations|Voir les invitations|Consulter les invitations en attente
		MediaPermissionsForTenant|media|tenant.media.delete|Delete media|Remove files from the media library|Supprimer des médias|Supprimer des fichiers de la médiathèque
		MediaPermissionsForTenant|media|tenant.media.edit|Edit media|Edit media details and metadata|Modifier les médias|Modifier les détails et les métadonnées des médias
		MediaPermissionsForTenant|media|tenant.media.upload|Upload media|Upload files to the media library|Téléverser des médias|Téléverser des fichiers dans la médiathèque
		MediaPermissionsForTenant|media|tenant.media.view|View media library|Browse the media library|Voir la médiathèque|Parcourir la médiathèque
		MemberPermissionsForTenant|members|tenant.members.manage|Manage members|Change member account roles and statuses; role assignment requires roles.assign_members|Gérer les membres|Modifier les rôles et statuts des comptes; l'affectation aux profils exige roles.assign_members
		MemberPermissionsForTenant|members|tenant.members.remove|Remove members|Remove a member account from the tenant and end its access|Retirer des membres|Retirer un compte du tenant et mettre fin à ses accès
		MemberPermissionsForTenant|members|tenant.members.suspend|Suspend members|Temporarily block a member account without removing it|Suspendre des membres|Bloquer temporairement un compte sans le retirer du tenant
		MemberPermissionsForTenant|members|tenant.members.view|View members|See member account identity, role, status, and tenant access|Voir les membres|Consulter l'identité, le rôle, le statut et les accès des comptes
		TenantModulePermissionsForTenant|modules|tenant.modules.access_billing|Access billing|Access tenant billing|Accéder à la facturation|Accéder à la facturation du tenant
		TenantModulePermissionsForTenant|modules|tenant.modules.access_dashboard|Access the dashboard|Access the tenant dashboard|Accéder au tableau de bord|Accéder au tableau de bord du tenant
		TenantModulePermissionsForTenant|modules|tenant.modules.access_settings|Access settings|Access tenant settings|Accéder aux paramètres|Accéder aux paramètres du tenant
		TenantModulePermissionsForTenant|modules|tenant.modules.access_users|Access users|Access tenant users|Accéder aux utilisateurs|Accéder aux utilisateurs du tenant
		PostPermissionsForTenant|posts|tenant.posts.create|Create posts|Draft new posts|Créer des publications|Rédiger de nouvelles publications
		PostPermissionsForTenant|posts|tenant.posts.delete|Delete posts|Move posts to the recycle bin so they remain recoverable|Supprimer les publications|Placer les contenus dans la corbeille pour permettre leur restauration
		PostPermissionsForTenant|posts|tenant.posts.edit|Edit posts|Edit the content of existing posts|Modifier les publications|Modifier le contenu des publications existantes
		PostPermissionsForTenant|posts|tenant.posts.publish|Publish posts|Send content immediately to its connected publishing channels|Publier du contenu|Diffuser immédiatement le contenu sur les canaux connectés
		PostPermissionsForTenant|posts|tenant.posts.schedule|Schedule posts|Set content to publish on connected channels at a later date|Planifier la diffusion|Planifier leur diffusion sur les canaux à une date ultérieure
		PostPermissionsForTenant|posts|tenant.posts.view|View posts|View posts and their content|Voir les publications|Consulter les publications et leur contenu
		ProjectPermissionsForTenant|projects|tenant.projects.view|View projects|List the workspace's projects|Voir les projets|Lister les projets de l'espace
		RolePermissionsForTenant|roles|tenant.roles.assign_members|Assign members to roles|Assign members to permission roles|Affecter des membres aux profils|Affecter des membres aux profils de permissions
		RolePermissionsForTenant|roles|tenant.roles.create|Create roles|Create new permission roles|Créer des profils|Créer de nouveaux profils de permissions
		RolePermissionsForTenant|roles|tenant.roles.delete|Delete roles|Delete permission roles|Supprimer des profils|Supprimer des profils de permissions
		RolePermissionsForTenant|roles|tenant.roles.edit|Edit roles|Edit permission role details|Modifier les profils|Modifier les détails des profils de permissions
		RolePermissionsForTenant|roles|tenant.roles.manage_permissions|Manage role permissions|Change the permissions granted by a role|Gérer les permissions des profils|Modifier les permissions accordées par un profil
		RolePermissionsForTenant|roles|tenant.roles.view|View roles|View permission roles|Voir les profils|Consulter les profils de permissions
		SettingsPermissionsForTenant|settings|tenant.settings.edit|Edit settings|Edit workspace settings|Modifier les paramètres|Modifier les paramètres de l'espace de travail
		SettingsPermissionsForTenant|settings|tenant.settings.view|View settings|View workspace settings|Voir les paramètres|Consulter les paramètres de l'espace de travail
		SocialAccountPermissionsForTenant|socialaccounts|tenant.socialaccounts.manage|Manage social accounts|Connect, reconnect and disconnect publishing accounts|Gérer les comptes sociaux|Connecter, reconnecter et déconnecter les comptes de publication
		SocialAccountPermissionsForTenant|socialaccounts|tenant.socialaccounts.publish|Publish through social accounts|Use connected accounts as publish targets for content|Publier via les comptes sociaux|Utiliser les comptes connectés comme cibles de publication du contenu
		SocialAccountPermissionsForTenant|socialaccounts|tenant.socialaccounts.view|View social accounts|See connected accounts and their status|Voir les comptes sociaux|Consulter les comptes connectés et leur statut
		""";

	[Fact]
	public void ItShouldKeepEveryTenantPermissionCatalogEntryByteIdentical() {
		var tenant = new TenantScopePermissions();
		var slices = typeof(TenantScopePermissions)
			.GetProperties(BindingFlags.Public | BindingFlags.Instance)
			.Where(property => property.Name != nameof(IScopePermissions.KeyPrefix))
			.Select(property => property.GetValue(tenant))
			.OfType<ISlicePermissions>()
			.ToList();

		slices.Should()
			.HaveCount(15);

		var entries = new List<(string Key, string Line)>();
		foreach (var slice in slices) {
			var permissions = slice.GetType()
				.GetProperties(BindingFlags.Public | BindingFlags.Instance)
				.Where(property => property.Name != nameof(ISlicePermissions.KeyPrefix))
				.Select(property => property.GetValue(slice))
				.OfType<Permission>()
				.ToList();

			permissions.Should()
				.NotBeEmpty($"the {slice.GetType().Name} catalog must declare permissions");
			foreach (var permission in permissions) {
				var english = permission.GetTranslation(SupportedLanguage.English);
				var french = permission.GetTranslation(SupportedLanguage.French);
				Assert.NotNull(english);
				Assert.NotNull(french);

				entries.Add((
					permission.Key,
					$"{slice.GetType().Name}|{slice.KeyPrefix}|{permission.Key}|"
					+ $"{english.Name}|{english.Description}|{french.Name}|{french.Description}"
				));
			}
		}

		entries.Should()
			.HaveCount(47);
		string.Join(
				'\n',
				entries
					.OrderBy(entry => entry.Key, StringComparer.Ordinal)
					.Select(entry => entry.Line)
			)
			.Should()
			.Be(TenantPermissionCatalogSnapshotSpec._ExpectedSnapshot);
	}
}
