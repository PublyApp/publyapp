using PublyApp.Api.Modules.Publishing.Entities;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>A row's stored cause read as a stable reason code plus provider-written text.</summary>
public readonly record struct PublicationFailureCause(
	PublicationFailureReason? Reason,
	string? Cause,
	PublicationFailureDetail Detail = default
);
