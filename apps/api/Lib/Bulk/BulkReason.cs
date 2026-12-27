namespace PublyApp.Api.Lib.Bulk;

// Why a bulk action refused one item. The English sentence is what older clients
// print; the response key is what the screen translates. Declaring both as one value
// means a reason without a key cannot be written.
public sealed record BulkReason(string Error, string Key);
