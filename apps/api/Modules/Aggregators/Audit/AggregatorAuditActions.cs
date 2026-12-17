using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Aggregators.Audit;

/// <summary>
/// Audit actions written by the Aggregators module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class AggregatorAuditActions {
	public static class Aggregator {
		public static class Connection {
			// Aggregator key lifecycle: ids and the kind only, never the key.
			public const string Saved = "aggregator.connection.saved";
			public const string Tested = "aggregator.connection.tested";
			public const string Removed = "aggregator.connection.removed";
		}

		public static class Account {
			// A platform account imported or refreshed through an aggregator: ids and handle only.
			public const string Imported = "aggregator.account.imported";
		}
	}
}
