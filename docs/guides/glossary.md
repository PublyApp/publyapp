# Glossary

Domain terms as the code uses them. One line each: meaning, then the code type (under
`apps/api/Modules/`). Use these words in code, docs, issues and UI keys; « Avoid » lists the synonyms
that already caused mixed wording. Rules about these terms: [`domain-model.md`](domain-model.md).

## Scopes and people

- **Tenant**: a customer organisation, the unit of isolation. `Tenants/Entities/Tenant`
  (`TenantStatus`: Pending, Active, Suspended). Avoid: company, client,
  workspace, account (`TenantUserCompany*` types are a legacy exception, do not copy them).
- **Organization**: the UI word for a tenant: « Organization » in English, « organisation » in French (the
  owner asked French screens to say « organisations »). Never a separate type; code says `Tenant`; the i18n
  namespace is `organizations`.
- **Project**: a sub-space of a tenant that groups posts and social accounts. `Projects/Entities/Project`.
- **Staff**: the platform operators (PublyApp's own team), `AccountScope.Staff`. Avoid: admin (an admin is
  a staff or tenant user with a full-access role), superuser.
- **User**: one identity (e-mail, password, global status). `Users/Entities/User` (`UserStatus`). A
  suspended user is « globally suspended » everywhere.
- **User account**: the link of a user to one scope (staff, tenant or project), with its own status.
  `Users/Entities/UserAccount` (`AccountScope`, `AccountStatus`). Avoid: account alone when you mean
  the social account.
- **Membership**: a user account in a tenant (or project) scope. Code: `UserAccount` with
  `Scope == AccountScope.Tenant`; helpers `TenantUserMembershipOperations`. Avoid: seat.
- **Live membership**: a tenant membership that is not soft-deleted. `UserAccount.IsLiveTenantMembership`
  (issue #2674). Suspension does not matter here.
- **Usable account**: a user account (any scope) that is not deleted/suspended and whose user is not
  deleted/suspended. Combine it with a scope filter (live tenant membership, or staff). Today copied inline
  (`AccountService`); target `UserAccount.IsUsable` specification.
- **Tenant user / member**: a user seen through their tenant membership. `TenantUserStatus` (Active,
  Suspended, GloballySuspended) from `UserAccount.GetTenantStatus`. « Member » is the UI word.
- **Staff/tenant exclusivity**: a user has accounts of one kind only (staff, or tenant/project); suspended
  accounts still count. See [`architecture-details.md`](architecture-details.md).

## Access

- **Role**: a named set of permissions in one scope. `Roles/Entities/Role`; assigned through
  `Users/Entities/UserAccountRole`. Avoid: group, profile.
- **Permission**: one key such as `staff.jobs.view`. `Permissions/Entities/Permission`, linked by
  `Roles/Entities/RolePermission`.
- **Full access**: a role that grants every permission of its scope. `Role.IsFullAccess`; on the wire the
  role's permissions read `["*"]`; queries in `Roles/Services/FullAccessRoleQueries`. Avoid: owner, super
  role (Staff Owner is one full-access role, not the concept).
- **Invitation**: an e-mailed offer to join a scope with given roles, with a token and an expiry.
  `Invitations/Entities/Invitation` (+ `InvitationRole`; `InvitationStatus` persisted,
  `InvitationEffectiveStatus` adds derived Expired).
- **Session**: a login, carried by `X-Session-Token`. `Auth/Entities/Session`.
- **Impersonation**: a staff user acting as a tenant user inside a time-boxed session.
  `Session.IsImpersonation` / `Session.IsImpersonationValid()`, end record
  `Impersonations/Entities/ImpersonationSessionEnd`. Avoid: login as, sudo.
- **Audit log**: the trail of who changed what. `AuditLogs/Entities/AuditLog`, action keys in
  `AuditActionsRegistry`. Avoid: history (UI label only), activity log.

## Content and publishing

- **Post**: what the user writes once, tenant-owned. `Posts/Entities/Post` (`PostStatus`). Avoid: content
  item, message.
- **Segment**: one part of a thread post; each publishes as a reply to the one before it.
  `Posts/Entities/PostSegment` (images in `PostSegmentMediaAsset`). Avoid: chunk, part, tweet.
- **Social account**: a connected network account a tenant publishes to. `SocialAccounts/Entities/SocialAccount`
  (`SocialProvider`, `SocialAccountStatus`); project visibility in `SocialAccountProject`. Avoid: channel,
  integration, network account.
- **Delivery route**: how a social account is reached: `Native` or through an aggregator. `DeliveryRoute`,
  aggregator link in `Aggregators/Entities/AggregatorConnection`.
- **Publication**: one (post, social account) delivery with its own lifecycle. `Publishing/Entities/Publication`
  (`PublicationStatus`: Scheduled, InProgress, Published, Failed, Paused). Avoid: job, send.
- **Rendition**: the per-destination overrides of one publication's content; effective content comes from
  `RenditionResolver`. `Publishing/Entities/Rendition`. Avoid: variant, version.
- **Publish attempt**: one write try of a publication to the provider. `Publishing/Entities/PublishAttempt`.
- **Upload**: a stored file with a byte budget. `Uploads/Entities/UploadAsset`, `UploadBudget`.
