using System.Diagnostics.CodeAnalysis;

using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Posts.Services;
using PublyApp.Api.Modules.Publishing.Providers.Capabilities;
using PublyApp.Api.Modules.Uploads;
using PublyApp.Api.Modules.Uploads.Entities;
using PublyApp.Api.Modules.Uploads.Services;

namespace PublyApp.Api.Modules.Posts.Handlers.Tenant;

/// <summary>
/// Appends ONE image to a post's ordered list (multipart <c>file</c> field; at
/// most the registry's per-post cap, one more is a typed 422; GIF and animated
/// images are refused). Type and
/// dimensions come from server-side header parsing (never client claims);
/// bytes pass the durable upload-admission pipeline (#807 F1). The blob
/// reference is acquired HERE before the post-owned asset row commits and
/// released HERE if the row never lands (#807 F5) — the handler owns the
/// coordination, the service only persists rows.
/// </summary>
public sealed class AttachPostImageForTenant {
	public static async Task<IResult> Handle(
		[FromRoute] string postId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IPostMediaAssetService assetService,
		[FromServices] IPostSegmentMediaAssetService segmentService,
		[FromServices] IUploadAssetReferenceService uploadReferences,
		[FromServices] IUploadAdmissionService uploadAdmissionService,
		[FromServices] IFileStorage fileStorage,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<AttachPostImageForTenant> logger,
		IFormFile? file,
		CancellationToken cancellationToken = default
	) {
		return await AttachPostImageForTenant.AttachAsync(
			postId, null, authContext, assetService, segmentService, uploadReferences,
			uploadAdmissionService, fileStorage, auditLogService, logger, file, cancellationToken
		);
	}

	/// <summary>
	/// The shared attach flow: <paramref name="segmentId"/> null appends to the post's own
	/// images, otherwise to that follow-up segment's (#2181).
	/// </summary>
	internal static async Task<IResult> AttachAsync(
		string postId,
		Guid? segmentId,
		IRequestAuthContext authContext,
		IPostMediaAssetService assetService,
		IPostSegmentMediaAssetService segmentService,
		IUploadAssetReferenceService uploadReferences,
		IUploadAdmissionService uploadAdmissionService,
		IFileStorage fileStorage,
		IAuditLogService auditLogService,
		ILogger logger,
		IFormFile? file,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		var account = authContext.GetRequiredTenantAccount();

		if (!Guid.TryParse(postId, out var postIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid postId",
				ResponseKeys.MalformedId
			);
		}

		// Tenant-scoped ownership read: a foreign-tenant post is invisible
		// (404), never forbidden — the isolation point the mutation proof
		// targets by removing the TenantId filter.
		var post = await assetService.FindOwnedPostAsync(
			tenantId, postIdGuid, cancellationToken
		);
		if (post is null) {
			return TypedProblems.NotFound(
				"Post not found",
				ResponseKeys.PostNotFound
			);
		}

		var segmentProblem = await AttachPostImageForTenant._ValidateSegmentAsync(
			segmentService,
			tenantId,
			postIdGuid,
			segmentId,
			cancellationToken
		);
		if (segmentProblem is not null) {
			return segmentProblem;
		}

		if (file is null || file.Length == 0) {
			return AttachPostImageForTenant._ValidationFailure(
				"An image file is required",
				ResponseKeys.PostImageRequired
			);
		}

		var target = new PostImageTarget(tenantId, postIdGuid, segmentId);
		var sizeProblem = await AttachPostImageForTenant._FindCapOrSizeProblemAsync(
			file, target,
			assetService, segmentService, cancellationToken
		);
		if (sizeProblem is not null) {
			return sizeProblem;
		}

		// file.OpenReadStream() is seekable (ASP.NET Core buffers the multipart
		// section before the handler runs): inspect headers, then rewind so the
		// storage writer sees the full payload.
		await using var uploadStream = file.OpenReadStream();
		if (!AttachPostImageForTenant._TryInspectImage(uploadStream, out var inspected, out var imageProblem)) {
			return imageProblem;
		}
		uploadStream.Position = 0;

		// Durable admission (#807 F1): reserve bytes and create the Reserved
		// asset row in ONE transaction BEFORE opening the destination file.
		await using var admissionScope = await uploadAdmissionService
			.BeginReservationAsync(
				account.UserId,
				file.Length,
				UploadAdmissionService.StaffUploadPurpose,
				cancellationToken
			);

		if (admissionScope.Admission is UploadAdmissionResult.Rejected rejected) {
			return TypedProblems.TooManyRequests(
				$"Image refused: {rejected.DescribeShortfall()}. Remove unused images or wait "
				+ "for capacity to free up.",
				ResponseKeys.UploadBudgetExhausted
			);
		}

		var asset = ((UploadAdmissionResult.Accepted)admissionScope.Admission).Asset;
		var relativePath = await AttachPostImageForTenant._StoreBlobAsync(
			uploadStream, inspected, asset, admissionScope, fileStorage, logger, cancellationToken
		);

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: AuditActions.UploadCreated,
				TargetId: null,
				Details: new {
					PostId = postIdGuid,
					SegmentId = segmentId,
					Path = relativePath,
					SizeBytes = file.Length,
					ContentType = inspected.ContentType,
				}
			),
			cancellationToken
		);

		// Reserved → Stored: flips the asset state and commits the budget move.
		await admissionScope.CommitAsync(cancellationToken);

		// #807 F5 reference discipline, owned by this HANDLER (#1461): acquire the
		// NEW blob's reference BEFORE the entity write so the URL can never commit
		// while its asset still reads zero references. If the row never lands
		// (limit reached, lost append race, any failure) the reference is released
		// below, or the blob leaks forever (#1616). Physical deletion stays
		// exclusively sweeper's.
		await uploadReferences.TryAddReferenceAsync(
			relativePath, cancellationToken
		);

		var write = new PostImageWrite(
			target,
			account.UserId, relativePath, inspected, file.Length
		);
		return await AttachPostImageForTenant._PersistImageRowAsync(
			write, assetService, segmentService, uploadReferences, logger, cancellationToken
		);
	}

	/// <summary>
	/// Cheap early refusals so an image over the cap or the byte limit never reaches storage;
	/// the asset service re-checks the cap authoritatively at insert time.
	/// </summary>
	private static async Task<IResult?> _FindCapOrSizeProblemAsync(
		IFormFile file,
		PostImageTarget target,
		IPostMediaAssetService assetService,
		IPostSegmentMediaAssetService segmentService,
		CancellationToken cancellationToken
	) {
		var existingImages = await AttachPostImageForTenant._ListImagesAsync(
			target, assetService, segmentService, cancellationToken
		);
		// A follow-up carries at most what a thread destination takes (0 to 4).
		var imageCap = target.SegmentId is null
			? ProviderCapabilityRegistry.MaxImagesPerPost
			: ProviderCapabilityRegistry.MaxImagesPerFollowUp;
		if (existingImages.Count >= imageCap) {
			return AttachPostImageForTenant._LimitReached(imageCap, target.SegmentId is not null);
		}

		var maxBytes = AppEnvironment.Instance.UPLOAD_MAX_BYTES;
		if (file.Length > maxBytes) {
			return TypedProblems.PayloadTooLarge(
				$"Image exceeds the maximum size of {UploadLimits.FormatLimit(maxBytes)}",
				ResponseKeys.PostImageTooLarge,
				extensions: new Dictionary<string, object?> {
					["maxBytes"] = (long)maxBytes,
				}
			);
		}

		return null;
	}

	private static async Task<IReadOnlyList<IPostImage>> _ListImagesAsync(
		PostImageTarget target,
		IPostMediaAssetService assetService,
		IPostSegmentMediaAssetService segmentService,
		CancellationToken cancellationToken
	) {
		return target.SegmentId is { } ownerSegment
			? await segmentService.ListAsync(
				new FindOwnedSegmentArgs(target.TenantId, target.PostId, ownerSegment), cancellationToken
			)
			: await assetService.ListByPostAsync(target.TenantId, target.PostId, cancellationToken);
	}

	/// <summary>
	/// Type and dimensions from server-side header parsing; false means
	/// <c>problem</c> holds the refusal to return. Leaves the stream position unspecified; the caller rewinds.
	/// </summary>
	private static bool _TryInspectImage(
		Stream uploadStream,
		[NotNullWhen(true)] out ImageInspector.Inspected? inspected,
		[NotNullWhen(false)] out AppValidationProblemHttpResult? problem
	) {
		inspected = null;
		var inspection = ImageInspector.Inspect(uploadStream);
		if (inspection is ImageInspector.UnknownType) {
			problem = AttachPostImageForTenant._ValidationFailure(
				"File must be a PNG, JPEG, or WEBP image",
				ResponseKeys.PostImageUnsupportedType
			);
			return false;
		}
		if (inspection is ImageInspector.DegenerateDimensions) {
			// A recognized image type declaring a zero/negative canvas: name the
			// DIMENSIONS as the cause, not the (known) type.
			problem = AttachPostImageForTenant._ValidationFailure(
				"Image dimensions are invalid",
				ResponseKeys.PostImageDimensionsInvalid
			);
			return false;
		}
		var candidate = (ImageInspector.Inspected)inspection;

		// Publishing carries static JPEG/PNG/WebP only (ProviderCapabilityRegistry): refuse
		// GIF, animated WebP and APNG here with a clear message instead of failing
		// at publish time.
		if (!ProviderCapabilityRegistry.AcceptedImageContentTypes.Contains(candidate.ContentType)
			|| AttachPostImageForTenant._IsAnimatedWebP(uploadStream, candidate)
			|| AttachPostImageForTenant._IsAnimatedPng(uploadStream, candidate)) {
			problem = AttachPostImageForTenant._ValidationFailure(
				"Animated and GIF images are not supported; use a JPEG, PNG, or static WebP image",
				ResponseKeys.PostImageAnimatedUnsupported
			);
			return false;
		}

		inspected = candidate;
		problem = null;
		return true;
	}

	/// <summary>
	/// Writes the blob and stamps the admitted asset; on any failure settles the
	/// reservation through the shared cleanup and rethrows.
	/// </summary>
	private static async Task<string> _StoreBlobAsync(
		Stream uploadStream,
		ImageInspector.Inspected inspected,
		UploadAsset asset,
		UploadAdmissionScope admissionScope,
		IFileStorage fileStorage,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		try {
			var relativePath = await fileStorage.SaveAsync(
				uploadStream, inspected.Extension, cancellationToken
			);
			asset.RelativePath = relativePath;
			asset.ContentType = inspected.ContentType;
			admissionScope.MarkCommitPending();
			return relativePath;
		} catch (Exception exception) {
			await UploadWriteFailureCleanup.AbortAsync(
				admissionScope, asset, exception, fileStorage,
				(cleanupException, path) => logger.LogWarning(
					cleanupException,
					"Failed to clean up post image blob {Path} after a failed attach",
					path
				)
			);
			throw;
		}
	}

	// The try covers ONLY the entity write, on purpose: its failure is the one
	// event that means "this blob never became one of the post's images". The
	// inner catch handles the known 409 loser race (two appends claiming the
	// same position) deterministically; the outer catch covers any other
	// AttachAsync failure via a database re-check rather than an assumption
	// about what committed.
	private static async Task<IResult> _PersistImageRowAsync(
		PostImageWrite write,
		IPostMediaAssetService assetService,
		IPostSegmentMediaAssetService segmentService,
		IUploadAssetReferenceService uploadReferences,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		try {
			return write.Target.SegmentId is { } targetSegment
				? await AttachPostImageForTenant._AttachToSegmentAsync(
					write, targetSegment, segmentService, uploadReferences, cancellationToken
				)
				: await AttachPostImageForTenant._AttachToPostAsync(
					write, assetService, uploadReferences, cancellationToken
				);
		} catch (DbUpdateException ex) when (
			AttachPostImageForTenant._IsConcurrentAppendViolation(ex)
		) {
			// Loser of the concurrent-append race: another attach just took this
			// position. Release the reference we acquired so its blob is not left
			// stuck at reference_count = 1 (#1616), and tell the client to retry.
			await uploadReferences.TryReleaseReferenceAsync(
				write.RelativePath,
				cancellationToken
			);
			return TypedProblems.Conflict(
				"Another image attach for this post just took the next image slot; "
				+ "no row was written for this request. Re-fetch the post to see "
				+ "its images, then retry.",
				ResponseKeys.PostImageConflict
			);
		} catch {
			// Any other failure of the entity write: this blob never became one of
			// the post's images, so its acquired reference must be released or it
			// leaks (#1616). The compensation asks the database whether our blob is
			// now attached (rather than assuming the write landed or not).
			await AttachPostImageForTenant._ReleaseUnattachedReferenceAsync(
				assetService,
				segmentService,
				uploadReferences,
				logger,
				write.Target,
				write.RelativePath
			);
			throw;
		}
	}

	private static async Task<IResult> _AttachToSegmentAsync(
		PostImageWrite write,
		Guid segmentId,
		IPostSegmentMediaAssetService segmentService,
		IUploadAssetReferenceService uploadReferences,
		CancellationToken cancellationToken
	) {
		var segmentResult = await segmentService.AttachAsync(
			write.ToSegmentArgs(segmentId), cancellationToken
		);
		if (segmentResult is AttachSegmentMediaResult.LimitReached segmentLimit) {
			await uploadReferences.TryReleaseReferenceAsync(write.RelativePath, cancellationToken);
			return AttachPostImageForTenant._LimitReached(segmentLimit.MaxImages, forSegment: true);
		}

		var attached = ((AttachSegmentMediaResult.Attached)segmentResult).Asset;
		return write.ToCreatedResult(attached.GetRequiredId(), attached.Position);
	}

	private static async Task<IResult> _AttachToPostAsync(
		PostImageWrite write,
		IPostMediaAssetService assetService,
		IUploadAssetReferenceService uploadReferences,
		CancellationToken cancellationToken
	) {
		var attachResult = await assetService.AttachAsync(
			write.ToPostArgs(), cancellationToken
		);
		if (attachResult is AttachPostMediaResult.LimitReached) {
			await uploadReferences.TryReleaseReferenceAsync(write.RelativePath, cancellationToken);
			return AttachPostImageForTenant._LimitReached(ProviderCapabilityRegistry.MaxImagesPerPost);
		}

		var attached = ((AttachPostMediaResult.Attached)attachResult).Asset;
		return write.ToCreatedResult(attached.GetRequiredId(), attached.Position);
	}

	/// <summary>
	/// True for the unique violation raised when another append took the position this
	/// request was writing: either media table can lose that race.
	/// </summary>
	private static bool _IsConcurrentAppendViolation(DbUpdateException exception) {
		return PostgresErrors.IsUniqueViolationOnTable(exception, "post_media_assets")
			|| PostgresErrors.IsUniqueViolationOnTable(exception, "post_segment_media_assets");
	}

	private static async Task<IResult?> _ValidateSegmentAsync(
		IPostSegmentMediaAssetService segmentService, Guid tenantId, Guid postId,
		Guid? segmentId, CancellationToken cancellationToken
	) {
		if (segmentId is not { } owningSegmentId) {
			return null;
		}

		var segment = await segmentService.FindOwnedSegmentAsync(
			new FindOwnedSegmentArgs(tenantId, postId, owningSegmentId), cancellationToken
		);
		if (segment is null) {
			return TypedProblems.NotFound("Segment not found", ResponseKeys.PostSegmentNotFound);
		}

		// A published segment is read-only: its remote record already exists.
		var published = await segmentService.GetPublishedSegmentCountAsync(
			postId, cancellationToken
		);
		if (segment.Position + 1 <= published) {
			return TypedProblems.ValidationProblem(
				"Segments that are already published cannot be changed",
				ResponseKeys.PostSegmentsLocked,
				new Dictionary<string, string[]> {
					["segment"] = ["Published segments are read-only."],
				}
			);
		}

		return null;
	}

	private static AppValidationProblemHttpResult _LimitReached(int max, bool forSegment = false) {
		var message = forSegment
			? $"A follow-up segment can have at most {max} images"
			: $"A post can have at most {max} images";
		return TypedProblems.ValidationProblem(
			message,
			forSegment ? ResponseKeys.PostSegmentImageLimitReached : ResponseKeys.PostImageLimitReached,
			new Dictionary<string, string[]> {
				{ "file", [message] }
			},
			new Dictionary<string, object?> {
				["limit"] = max,
			}
		);
	}

	// WebP animation flag: RIFF....WEBP then a VP8X chunk whose flags byte
	// (offset 20) carries the animation bit 0x02. Leaves the stream position
	// unspecified; the caller rewinds.
	private static bool _IsAnimatedWebP(Stream stream, ImageInspector.Inspected inspected) {
		if (inspected.ContentType != "image/webp") {
			return false;
		}

		stream.Position = 0;
		Span<byte> header = stackalloc byte[21];
		var read = stream.ReadAtLeast(header, header.Length, throwOnEndOfStream: false);
		return read == header.Length
			&& header[12..16].SequenceEqual("VP8X"u8)
			&& (header[20] & 0x02) != 0;
	}

	private static bool _IsAnimatedPng(Stream stream, ImageInspector.Inspected inspected) {
		return inspected.ContentType == "image/png" && ImageAnimation.IsAnimatedPng(stream);
	}

	/// <summary>
	/// Compensates a FAILED entity write by releasing the reference acquired for
	/// <paramref name="relativePath"/> just before it. In a parallel attach storm
	/// the loser's insert is rejected by <c>ux_post_media_assets_live_post_id</c>:
	/// its blob never becomes the post's live image, so nothing else will ever
	/// release the reference it took, and that reference is the #1616 leak.
	/// Never throws — see the catch below for why.
	/// </summary>
	private static async Task _ReleaseUnattachedReferenceAsync(
		IPostMediaAssetService assetService,
		IPostSegmentMediaAssetService segmentService,
		IUploadAssetReferenceService uploadReferences,
		ILogger logger,
		PostImageTarget target,
		string relativePath
	) {
		// CancellationToken.None throughout: compensation must still run when the
		// caller's token is ALREADY cancelled, which is the most ordinary way to
		// reach this path (client disconnect mid-attach). Reusing the cancelled
		// token would abort the release and leak the reference all over again.
		try {
			// Ask the database instead of assuming the write did not land:
			// SaveChangesAsync can commit server-side and STILL throw (connection
			// loss, or a cancellation observed after the command was sent).
			// Releasing on that ambiguity would strip the LIVE image's only
			// reference and hand a displayed blob to the sweeper — the exact
			// inverse bug. A live row holding OUR path therefore means "keep it";
			// removing that row later releases this reference, so releasing here
			// as well would double-release.
			var liveAssets = await AttachPostImageForTenant._ListImagesAsync(
				target, assetService, segmentService, CancellationToken.None
			);
			if (liveAssets.Any(liveAsset => string.Equals(
				liveAsset.RelativePath, relativePath, StringComparison.Ordinal
			))) {
				return;
			}

			await uploadReferences.TryReleaseReferenceAsync(
				relativePath, CancellationToken.None
			);
		} catch (Exception releaseException) {
			// Swallowed on purpose: letting this escape would replace the ORIGINAL
			// attach failure with a compensation failure and erase the real cause
			// from the logs. Transparent failure cause instead (owner product
			// rule) — name the blob whose reference could not be released so the
			// leak is visible and reconcilable rather than silent.
			logger.LogWarning(
				releaseException,
				"Failed to release the upload reference for post image blob "
				+ "{Path} after a failed attach; its reference may leak until "
				+ "reconciled",
				relativePath
			);
		}
	}

	private static AppValidationProblemHttpResult _ValidationFailure(
		string message,
		TranslationKey translationKey
	) {
		return TypedProblems.ValidationProblem(
			message,
			translationKey,
			new Dictionary<string, string[]> {
				{ "file", [message] }
			}
		);
	}

}

public record PostImageAttached {
	public required Guid Id { get; init; }
	public required int Position { get; init; }
	public required string Url { get; init; }
	public required string Path { get; init; }
	public required string ContentType { get; init; }
	public required int WidthPx { get; init; }
	public required int HeightPx { get; init; }
	public string? AltText { get; init; }
}

/// <summary>Which post (and optionally which follow-up segment) an image is attached to.</summary>
internal sealed record PostImageTarget(Guid TenantId, Guid PostId, Guid? SegmentId);

/// <summary>
/// One admitted image ready to become a row: knows how to map itself to the media
/// service arguments and to the 201 response, so the handler only orchestrates.
/// </summary>
internal sealed record PostImageWrite(
	PostImageTarget Target,
	Guid UploadedByUserId,
	string RelativePath,
	ImageInspector.Inspected Inspected,
	long SizeBytes
) {
	internal AttachPostMediaArgs ToPostArgs() {
		return new AttachPostMediaArgs(
			TenantId: this.Target.TenantId,
			PostId: this.Target.PostId,
			RelativePath: this.RelativePath,
			ContentType: this.Inspected.ContentType,
			WidthPx: this.Inspected.WidthPx,
			HeightPx: this.Inspected.HeightPx,
			SizeBytes: this.SizeBytes,
			UploadedByUserId: this.UploadedByUserId
		);
	}

	internal AttachSegmentMediaArgs ToSegmentArgs(Guid segmentId) {
		return new AttachSegmentMediaArgs(
			TenantId: this.Target.TenantId,
			PostId: this.Target.PostId,
			SegmentId: segmentId,
			RelativePath: this.RelativePath,
			ContentType: this.Inspected.ContentType,
			WidthPx: this.Inspected.WidthPx,
			HeightPx: this.Inspected.HeightPx,
			SizeBytes: this.SizeBytes,
			UploadedByUserId: this.UploadedByUserId
		);
	}

	internal IResult ToCreatedResult(Guid id, int position) {
		return TypedResults.Created(
			(string?)null,
			new PostImageAttached {
				Id = id,
				Position = position,
				Url = $"/files/{this.RelativePath}",
				Path = this.RelativePath,
				ContentType = this.Inspected.ContentType,
				WidthPx = this.Inspected.WidthPx,
				HeightPx = this.Inspected.HeightPx,
				AltText = null,
			}
		);
	}
}
