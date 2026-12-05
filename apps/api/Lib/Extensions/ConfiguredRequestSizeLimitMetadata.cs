using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.Extensions;

/// <summary>
/// Transport request-size cap resolved from the running environment when a request is
/// served, so endpoint mapping — and therefore OpenAPI generation — never reads runtime
/// configuration.
/// </summary>
public sealed class ConfiguredRequestSizeLimitMetadata : IRequestSizeLimitMetadata {
	private readonly long _HeadroomBytes;

	public ConfiguredRequestSizeLimitMetadata(long headroomBytes) {
		this._HeadroomBytes = headroomBytes;
	}

	public long? MaxRequestBodySize {
		get { return AppEnvironment.Instance.UPLOAD_MAX_BYTES + this._HeadroomBytes; }
	}
}
