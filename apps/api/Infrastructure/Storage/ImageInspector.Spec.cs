using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Infrastructure.Storage;

/// <summary>
/// Header-parsing guard for the post-image inspector (#639). Fixtures are
/// hand-built byte arrays whose headers carry REAL dimensions — the same
/// magic-byte-sniffing trust level as CreateStaffUpload, plus the dimension
/// extraction the attach endpoint stores on the asset row. A wrong signature
/// or a truncated header yields <see cref="ImageInspector.UnknownType"/>; a
/// recognized type declaring a degenerate canvas yields
/// <see cref="ImageInspector.DegenerateDimensions"/> — so the handler can name
/// EACH cause instead of persisting garbage.
/// </summary>
public sealed class ImageInspectorSpec {
	// PNG: signature + IHDR length/type + 4-byte width + 4-byte height (big-endian).
	private static byte[] _PngBytes(int width, int height) {
		var bytes = new List<byte> {
			0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
			0x00, 0x00, 0x00, 0x0D,
			(byte)'I', (byte)'H', (byte)'D', (byte)'R',
		};
		bytes.AddRange(BitConverter.GetBytes(
			System.Buffers.Binary.BinaryPrimitives.ReverseEndianness(width)
		));
		bytes.AddRange(BitConverter.GetBytes(
			System.Buffers.Binary.BinaryPrimitives.ReverseEndianness(height)
		));
		return [.. bytes];
	}

	// GIF: signature + logical screen descriptor width/height (little-endian uint16).
	private static byte[] _GifBytes(int width, int height) {
		return [
			(byte)'G', (byte)'I', (byte)'F', (byte)'8', (byte)'9', (byte)'a',
			(byte)(width & 0xFF), (byte)((width >> 8) & 0xFF),
			(byte)(height & 0xFF), (byte)((height >> 8) & 0xFF),
			0x00, 0x00,
		];
	}

	// WebP VP8X extended format: RIFF header + WEBP + VP8X chunk whose canvas
	// width-1 / height-1 are 24-bit little-endian values starting at byte 24.
	private static byte[] _WebpVp8xBytes(int width, int height) {
		return [
			(byte)'R', (byte)'I', (byte)'F', (byte)'F',
			0x1A, 0x00, 0x00, 0x00,
			(byte)'W', (byte)'E', (byte)'B', (byte)'P',
			(byte)'V', (byte)'P', (byte)'8', (byte)'X',
			0x0A, 0x00, 0x00, 0x00,
			0x10, 0x00, 0x00, 0x00,
			(byte)(((width - 1) & 0xFF)),
			(byte)((((width - 1) >> 8) & 0xFF)),
			(byte)((((width - 1) >> 16) & 0xFF)),
			(byte)(((height - 1) & 0xFF)),
			(byte)((((height - 1) >> 8) & 0xFF)),
			(byte)((((height - 1) >> 16) & 0xFF)),
		];
	}

	// JPEG: SOI + APP0(JFIF) then an SOF0 segment carrying height/width
	// (big-endian uint16 each, height first per the JPEG spec).
	private static byte[] _JpegBytes(int width, int height) {
		var sof = new List<byte> {
			0xFF, 0xC0,
			0x00, 0x11,
			0x08,
			(byte)((height >> 8) & 0xFF), (byte)(height & 0xFF),
			(byte)((width >> 8) & 0xFF), (byte)(width & 0xFF),
			0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
		};
		var bytes = new List<byte> {
			0xFF, 0xD8,
			0xFF, 0xE0, 0x00, 0x10, (byte)'J', (byte)'F', (byte)'I', (byte)'F', 0x00,
			0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
		};
		bytes.AddRange(sof);
		return [.. bytes];
	}

	[Theory]
	[InlineData(1, 1)]
	[InlineData(640, 480)]
	[InlineData(1920, 1080)]
	public void ItShouldReadRealDimensionsFromPngHeaders(int width, int height) {
		var inspected = ImageInspectorSpec._RunInspector(ImageInspectorSpec._PngBytes(width, height)).Should()
			.BeOfType<ImageInspector.Inspected>().Which;

		inspected.ContentType.Should().Be("image/png");
		inspected.Extension.Should().Be(".png");
		inspected.WidthPx.Should().Be(width);
		inspected.HeightPx.Should().Be(height);
	}

	[Theory]
	[InlineData(1, 1)]
	[InlineData(800, 600)]
	public void ItShouldReadRealDimensionsFromGifHeaders(int width, int height) {
		var inspected = ImageInspectorSpec._RunInspector(ImageInspectorSpec._GifBytes(width, height)).Should()
			.BeOfType<ImageInspector.Inspected>().Which;

		inspected.ContentType.Should().Be("image/gif");
		inspected.Extension.Should().Be(".gif");
		inspected.WidthPx.Should().Be(width);
		inspected.HeightPx.Should().Be(height);
	}

	[Theory]
	[InlineData(1, 1)]
	[InlineData(1024, 768)]
	public void ItShouldReadRealDimensionsFromWebpVp8xHeaders(int width, int height) {
		var inspected = ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpVp8xBytes(width, height)).Should()
			.BeOfType<ImageInspector.Inspected>().Which;

		inspected.ContentType.Should().Be("image/webp");
		inspected.Extension.Should().Be(".webp");
		inspected.WidthPx.Should().Be(width);
		inspected.HeightPx.Should().Be(height);
	}

	[Fact]
	public void ItShouldReadRealDimensionsFromJpegSofHeaders() {
		var inspected = ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegBytes(width: 300, height: 200))
			.Should().BeOfType<ImageInspector.Inspected>().Which;

		inspected.ContentType.Should().Be("image/jpeg");
		inspected.Extension.Should().Be(".jpg");
		inspected.WidthPx.Should().Be(300);
		inspected.HeightPx.Should().Be(200);
	}

	[Fact]
	public void ItShouldRejectPlainTextWithAnUnknownTypeOutcome() {
		var bytes = "definitely not an image"u8.ToArray();
		ImageInspectorSpec._RunInspector(bytes).Should().BeOfType<ImageInspector.UnknownType>(
			"a non-image payload must never pass, whatever its file name"
		);
	}

	[Fact]
	public void ItShouldRejectATruncatedPngHeader() {
		var full = ImageInspectorSpec._PngBytes(64, 64);
		ImageInspectorSpec._RunInspector(full[..12]).Should().BeOfType<ImageInspector.UnknownType>(
			"an incomplete header cannot yield trustworthy dimensions"
		);
	}

	[Fact]
	public void ItShouldNameAZeroSizedGifCanvasAsDegenerateDimensions() {
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._GifBytes(0, 0)).Should()
			.BeOfType<ImageInspector.DegenerateDimensions>(
				"zero-sized canvases were rejected by the upload pipeline "
				+ "(round-5 F5); the inspector keeps that bar and names the "
				+ "dimensions — not the recognized type — as the cause"
			);
	}

	[Fact]
	public void ItShouldLeaveTheStreamPositionUnspecifiedButRewindable() {
		// Contract with callers: they rewind before saving. The inspector may read
		// past the header; callers must not assume a position.
		using var stream = new MemoryStream(ImageInspectorSpec._PngBytes(32, 16));
		_ = ImageInspector.Inspect(stream);
		stream.Position = 0;
		var second = ImageInspector.Inspect(stream).Should()
			.BeOfType<ImageInspector.Inspected>().Which;
		second.WidthPx.Should().Be(32);
	}

	// WebP frame headers: RIFF/size/WEBP + a chunk tag, then the frame payload at byte 20.
	private static byte[] _WebpFrame(string tag, params byte[] payload) {
		byte[] head = [
			(byte)'R', (byte)'I', (byte)'F', (byte)'F', 0x1A, 0x00, 0x00, 0x00,
			(byte)'W', (byte)'E', (byte)'B', (byte)'P',
			(byte)tag[0], (byte)tag[1], (byte)tag[2], (byte)tag[3],
			0x0A, 0x00, 0x00, 0x00,
		];
		return [.. head, .. payload];
	}

	// VP8 lossy: frame tag (3 bytes), sync code 9D 01 2A, 14-bit little-endian width/height.
	private static byte[] _WebpLossy(int width, int height, byte sync = 0x2A, byte first = 0x9D, byte second = 0x01) {
		return ImageInspectorSpec._WebpFrame(
			"VP8 ",
			0x00, 0x00, 0x00, first, second, sync,
			(byte)(width & 0xFF), (byte)((width >> 8) & 0x3F),
			(byte)(height & 0xFF), (byte)((height >> 8) & 0x3F)
		);
	}

	// VP8L lossless: 0x2F signature then 14 bits of width-1 and 14 bits of height-1.
	private static byte[] _WebpLossless(int width, int height, byte signature = 0x2F) {
		var bits = (width - 1) | ((height - 1) << 14);
		return ImageInspectorSpec._WebpFrame("VP8L", [signature, .. BitConverter.GetBytes(bits)]);
	}

	[Theory]
	[InlineData(1, 1)]
	[InlineData(640, 480)]
	[InlineData(16383, 9000)]
	public void ItShouldReadRealDimensionsFromWebpLossyAndLosslessFrames(int width, int height) {
		foreach (var bytes in new[] {
			ImageInspectorSpec._WebpLossy(width, height),
			ImageInspectorSpec._WebpLossless(width, height),
		}) {
			var inspected = ImageInspectorSpec._RunInspector(bytes).Should()
				.BeOfType<ImageInspector.Inspected>().Which;
			inspected.ContentType.Should().Be("image/webp");
			inspected.Extension.Should().Be(".webp");
			inspected.WidthPx.Should().Be(width);
			inspected.HeightPx.Should().Be(height);
		}
	}

	[Fact]
	public void ItShouldNameAZeroSizedLossyWebpFrameAsDegenerateDimensions() {
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossy(0, 10)).Should()
			.BeOfType<ImageInspector.DegenerateDimensions>();
	}

	[Fact]
	public void ItShouldRejectWebpFramesWithABadSignatureOrATruncatedHeader() {
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossy(10, 10, sync: 0x00)).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossy(10, 10, first: 0x00)).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossy(10, 10, second: 0x00)).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossless(10, 10, signature: 0x00)).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossy(10, 10)[..29]).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpLossless(10, 10)[..24]).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpVp8xBytes(10, 10)[..29]).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._WebpFrame("XXXX", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)).Should()
			.BeOfType<ImageInspector.UnknownType>();
	}

	private static byte[] _JpegWith(params byte[][] segments) {
		return [0xFF, 0xD8, .. segments.SelectMany(segment => segment)];
	}

	[Fact]
	public void ItShouldWalkPastStandaloneMarkersAndNonFrameSegmentsToTheFrameHeader() {
		// A fill byte, RST0 and a DHT (0xC4) segment all precede the SOF2 frame.
		byte[] fill = [0xFF, 0xFF];
		byte[] reset = [0xFF, 0xD0];
		byte[] dht = [0xFF, 0xC4, 0x00, 0x04, 0xAA, 0xBB];
		byte[] sof2 = [0xFF, 0xC2, 0x00, 0x0B, 0x08, 0x00, 0x20, 0x00, 0x40, 0x01, 0x01, 0x11, 0x00];

		var inspected = ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegWith(fill, reset, dht, sof2)).Should()
			.BeOfType<ImageInspector.Inspected>().Which;

		inspected.WidthPx.Should().Be(64);
		inspected.HeightPx.Should().Be(32);
	}

	[Fact]
	public void ItShouldNameAZeroSizedJpegFrameAsDegenerateDimensions() {
		byte[] sof0 = [0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x00, 0x00, 0x40, 0x01, 0x01, 0x11, 0x00];
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegWith(sof0)).Should()
			.BeOfType<ImageInspector.DegenerateDimensions>();
	}

	[Fact]
	public void ItShouldRejectMalformedJpegWalks() {
		// A well-formed APP0 first (it also fills the sniff window), then one malformed segment.
		byte[] app0 = [0xFF, 0xE0, 0x00, 0x10, .. new byte[14]];
		byte[] notAMarker = [0x12, 0x34];
		byte[] shortLength = [0xFF, 0xE1, 0x00, 0x01];
		byte[] truncatedFrame = [0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00];
		byte[] endsMidMarker = [0xFF];

		foreach (var segment in new[] { notAMarker, shortLength, truncatedFrame, endsMidMarker }) {
			ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegWith(app0, segment)).Should()
				.BeOfType<ImageInspector.UnknownType>();
		}
	}

	[Theory]
	[InlineData(0xC4)]
	[InlineData(0xC8)]
	[InlineData(0xCC)]
	public void ItShouldNotReadTheMarkersThatAreNotFrameHeadersAsFrames(int marker) {
		// The decoy carries 1x1 in its body; the real SOF0 after it says 64x32.
		byte[] decoy = [0xFF, (byte)marker, 0x00, 0x07, 0x08, 0x00, 0x01, 0x00, 0x01];
		byte[] sof0 = [0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x20, 0x00, 0x40, 0x01, 0x01, 0x11, 0x00];

		var inspected = ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegWith(decoy, sof0)).Should()
			.BeOfType<ImageInspector.Inspected>().Which;

		inspected.WidthPx.Should().Be(64);
		inspected.HeightPx.Should().Be(32);
	}

	private static byte[] _Padding(byte marker) {
		return [0xFF, marker, 0x9C, 0x42, .. new byte[40_000]];
	}

	[Fact]
	public void ItShouldGiveUpOnAJpegWhoseFrameSitsPastTheScanBound() {
		// Two 40,000-byte APP segments push the frame header past the 64 KiB scan bound.
		byte[] sof0 = [0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x20, 0x00, 0x40, 0x01, 0x01, 0x11, 0x00];

		ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegWith(ImageInspectorSpec._Padding(0xE1), ImageInspectorSpec._Padding(0xE2), sof0)).Should()
			.BeOfType<ImageInspector.UnknownType>();
		ImageInspectorSpec._RunInspector(ImageInspectorSpec._JpegWith(ImageInspectorSpec._Padding(0xE1), sof0)).Should()
			.BeOfType<ImageInspector.Inspected>();
	}

	private static ImageInspector.Inspection _RunInspector(byte[] bytes) {
		using var stream = new MemoryStream(bytes);
		return ImageInspector.Inspect(stream);
	}
}
