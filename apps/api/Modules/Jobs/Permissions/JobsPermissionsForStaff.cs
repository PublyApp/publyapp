using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Jobs.Permissions;

public class JobsPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "jobs";

	public Permission RESOLVE { get; }

	// A5 (#636): per-verb permissions for the staff jobs dashboard — no god-mode
	// grant; each key is its own seeder entry and existing staff.jobs.resolve
	// holders are NOT auto-granted any of them.
	public Permission VIEW { get; }
	public Permission REQUEUE { get; }
	public Permission SYSTEM_JOB_UPDATE { get; }
	public Permission SYSTEM_JOB_TRIGGER { get; }

	public JobsPermissionsForStaff() {
		this.RESOLVE = Permission.DeclareStaff(
			this.KeyPrefix,
			"resolve",
			en: (
				"Resolve dead-letter triage",
				"Resolve the external-state triage of a dead-lettered job"
			),
			fr: (
				"Resoudre le triage des jobs echoues",
				"Resoudre le triage d'etat externe d'un job arrive en dead-letter"
			)
		);

		this.VIEW = Permission.DeclareStaff(
			this.KeyPrefix,
			"view",
			en: (
				"View jobs dashboard",
				"List job queue runs, dead-letter rows, and system job definitions"
			),
			fr: (
				"Voir le tableau de bord des jobs",
				"Lister les executions de la file, les entrees dead-letter, et les jobs systeme"
			)
		);

		this.REQUEUE = Permission.DeclareStaff(
			this.KeyPrefix,
			"requeue",
			en: (
				"Requeue dead-lettered job",
				"Requeue a dead-lettered job back into job_queue with its original envelope"
			),
			fr: (
				"Remettre en file un job dead-letter",
				"Remettre en file un job dead-letter avec son enveloppe d'origine"
			)
		);

		this.SYSTEM_JOB_UPDATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"system_job_update",
			en: (
				"Update system job definition",
				"Enable, disable, or change the cron of a system_job_definition row"
			),
			fr: (
				"Mettre a jour une definition de job systeme",
				"Activer, desactiver, ou modifier la cron d'une ligne system_job_definition"
			)
		);

		this.SYSTEM_JOB_TRIGGER = Permission.DeclareStaff(
			this.KeyPrefix,
			"system_job_trigger",
			en: (
				"Trigger a system job now",
				"Enqueue a system_job_definition's handler into job_queue outside its cron"
			),
			fr: (
				"Declencher un job systeme maintenant",
				"Mettre en file le handler d'une system_job_definition hors de sa cron"
			)
		);
	}
}
