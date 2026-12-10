namespace PublyApp.Api.Modules.Publishing.Entities;

/// <summary>
/// The numbers a failure sentence needs (#2653): the failing thread segment (1-based) and the
/// thread length, and the missing image (1-based). All null when the sentence has none.
/// </summary>
public readonly record struct PublicationFailureDetail(int? Segment = null, int? SegmentTotal = null, int? Image = null);
