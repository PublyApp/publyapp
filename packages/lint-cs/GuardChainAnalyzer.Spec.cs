using System.Globalization;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Testing;
using Microsoft.CodeAnalysis.Testing;

using Xunit;

using AnalyzerUnderTest = PublyApp.Analyzers.GuardChainAnalyzer;
using Verifier =
	Microsoft.CodeAnalysis.CSharp.Testing.CSharpAnalyzerVerifier<
		PublyApp.Analyzers.GuardChainAnalyzer,
		Microsoft.CodeAnalysis.Testing.DefaultVerifier>;

namespace PublyApp.Analyzers;

public sealed class GuardChainAnalyzerSpec {
	// PUBLY0014 ships disabled-by-default, so the test harness must explicitly enable it via an
	// .editorconfig entry before the analyzer will surface any diagnostic.
	private const string _EnableConfig = """
		root = true

		[*.cs]
		dotnet_diagnostic.PUBLY0014.severity = warning
		""";

	private const string _ExpectedMessage =
		"Guard chain on '{0}' leaves enum values unhandled and falls through; add a final guard "
			+ "that exits on the rest";

	// One enum and one result type shared by every shape: the analyzer requires an enum declared
	// in source, and the property shapes need a member to read.
	private const string _Types = """
		namespace Sample;

		public enum ResultError
		{
			None,
			Ok,
			NotFound,
			Conflict,
			Forbidden,
		}

		public sealed class Result
		{
			public ResultError? Error { get; set; }
		}
		""";

	private const string _TwoGuards = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				{|#0:if|} (error is ResultError.NotFound) { return 1; }
				if (error is ResultError.Conflict) { return 2; }
				return 3;
			}
		}
		""";

	private const string _NullableProperty = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(Result result)
			{
				{|#0:if|} (result.Error is ResultError.NotFound) { return 1; }
				if (result.Error is ResultError.Conflict) { return 2; }
				return 3;
			}
		}
		""";

	private const string _PropertyEquality = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(Result result)
			{
				{|#0:if|} (result.Error == ResultError.NotFound) { return 1; }
				if (result.Error == ResultError.Conflict) { return 2; }
				return 3;
			}
		}
		""";

	private const string _OrPattern = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				{|#0:if|} (error is ResultError.NotFound or ResultError.Conflict) { return 1; }
				if (error is ResultError.None) { return 2; }
				return 3;
			}
		}
		""";

	private const string _OrOfEqualities = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				{|#0:if|} ((error == ResultError.NotFound) || (error == ResultError.Conflict)) { return 1; }
				if (error == ResultError.None) { return 2; }
				return 3;
			}
		}
		""";

	private const string _RefusalReturn = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				{|#0:if|} (error is ResultError.NotFound) { return 1; }
				if (error is ResultError.Conflict) { return 2; }
				return Example.BadRequest();
			}

			private static int BadRequest() { return 400; }
		}
		""";

	private const string _LastGuardIsNot = """
		using System;

		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error is ResultError.NotFound) { return 1; }
				if (error is ResultError.Conflict) { return 2; }
				if (error is not ResultError.Ok) { throw new InvalidOperationException(); }
				return 3;
			}
		}
		""";

	private const string _LastGuardNotEquals = """
		using System;

		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error == ResultError.NotFound) { return 1; }
				if (error == ResultError.Conflict) { return 2; }
				if (error != ResultError.Ok) { throw new InvalidOperationException(); }
				return 3;
			}
		}
		""";

	private const string _EveryMember = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error is ResultError.None) { return 0; }
				if (error is ResultError.Ok) { return 1; }
				if (error is ResultError.NotFound) { return 2; }
				if (error is ResultError.Conflict) { return 3; }
				if (error is ResultError.Forbidden) { return 4; }
				return 5;
			}
		}
		""";

	private const string _NullableNullCovered = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError? error)
			{
				if (error is ResultError.None) { return 0; }
				if (error is ResultError.Ok) { return 1; }
				if (error is ResultError.NotFound) { return 2; }
				if (error is ResultError.Conflict) { return 3; }
				if (error is ResultError.Forbidden) { return 4; }
				if (error is null) { return 5; }
				return 6;
			}
		}
		""";

	private const string _NullableNotNull = """
		using System;

		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError? error)
			{
				if (error is ResultError.NotFound) { return 1; }
				if (error is ResultError.Conflict) { return 2; }
				if (error is not null) { throw new InvalidOperationException(); }
				return 3;
			}
		}
		""";

	private const string _ExitingElse = """
		using System;

		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error is ResultError.NotFound) { return 1; }
				if (error is ResultError.Conflict) { return 2; }
				else { throw new InvalidOperationException(); }
			}
		}
		""";

	private const string _SingleGuard = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error is ResultError.NotFound) { return 1; }
				return 3;
			}
		}
		""";

	private const string _BodyDoesNotExit = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error is ResultError.NotFound) { this.Log(); }
				if (error is ResultError.Conflict) { return 2; }
				return 3;
			}

			private void Log() { }
		}
		""";

	private const string _ThirdPartyEnum = """
		using System;

		namespace Sample;

		public sealed class Example
		{
			public int Read(DayOfWeek day)
			{
				if (day is DayOfWeek.Monday) { return 1; }
				if (day is DayOfWeek.Tuesday) { return 2; }
				return 3;
			}
		}
		""";

	private const string _ThrowFollows = """
		using System;

		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error)
			{
				if (error is ResultError.NotFound) { return 1; }
				if (error is ResultError.Conflict) { return 2; }
				throw new InvalidOperationException();
			}
		}
		""";

	private const string _UnknownFollowingGuard = """
		namespace Sample;

		public sealed class Example
		{
			public int Read(ResultError error, bool replaced)
			{
				if (error == ResultError.NotFound) { return 1; }
				if (error == ResultError.Conflict) { return 2; }
				if (error == ResultError.None && replaced) { return 3; }
				return 4;
			}
		}
		""";

	public static TheoryData<string, string> ReportedShapes {
		get {
			return new TheoryData<string, string> {
				{ GuardChainAnalyzerSpec._TwoGuards, "error" },
				{ GuardChainAnalyzerSpec._NullableProperty, "result.Error" },
				{ GuardChainAnalyzerSpec._PropertyEquality, "result.Error" },
				{ GuardChainAnalyzerSpec._OrPattern, "error" },
				{ GuardChainAnalyzerSpec._OrOfEqualities, "error" },
				// A method named BadRequest does not turn a fall-through into a refusal: the rule
				// does not guess from a name, so this shape is reported like any other.
				{ GuardChainAnalyzerSpec._RefusalReturn, "error" },
			};
		}
	}

	public static TheoryData<string> SilentShapes {
		get {
			return new TheoryData<string> {
				GuardChainAnalyzerSpec._LastGuardIsNot,
				GuardChainAnalyzerSpec._LastGuardNotEquals,
				GuardChainAnalyzerSpec._EveryMember,
				GuardChainAnalyzerSpec._NullableNullCovered,
				GuardChainAnalyzerSpec._NullableNotNull,
				GuardChainAnalyzerSpec._ExitingElse,
				GuardChainAnalyzerSpec._SingleGuard,
				GuardChainAnalyzerSpec._BodyDoesNotExit,
				GuardChainAnalyzerSpec._ThirdPartyEnum,
				GuardChainAnalyzerSpec._ThrowFollows,
				GuardChainAnalyzerSpec._UnknownFollowingGuard,
			};
		}
	}

	[Theory]
	[MemberData(nameof(GuardChainAnalyzerSpec.ReportedShapes))]
	public async Task ItShouldReportAGuardChainThatFallsThrough(string source, string valueText) {
		await GuardChainAnalyzerSpec._VerifyEnabledAsync(
			source,
			GuardChainAnalyzerSpec._ExpectedAt(0, valueText)
		);
	}

	[Theory]
	[MemberData(nameof(GuardChainAnalyzerSpec.SilentShapes))]
	public async Task ItShouldReturnNoDiagnosticsWhenTheChainIsHandled(string source) {
		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public void ItShouldExposeGuardChainDiagnosticMetadata() {
		var analyzer = new AnalyzerUnderTest();

		var descriptor = Assert.Single(analyzer.SupportedDiagnostics);

		Assert.Equal(DiagnosticIds.PUBLY0014, descriptor.Id);
		Assert.Equal(
			"Close enum guard chains on the remaining values",
			descriptor.Title.ToString(CultureInfo.InvariantCulture)
		);
		Assert.Equal("PublyApp.Correctness", descriptor.Category);
		Assert.Equal(DiagnosticSeverity.Warning, descriptor.DefaultSeverity);
		Assert.False(descriptor.IsEnabledByDefault);
	}

	private static DiagnosticResult _ExpectedAt(int location, string valueText) {
		return Verifier
			.Diagnostic(DiagnosticIds.PUBLY0014)
			.WithLocation(location)
			.WithMessage(string.Format(
				CultureInfo.InvariantCulture,
				GuardChainAnalyzerSpec._ExpectedMessage,
				valueText
			));
	}

	private static async Task _VerifyEnabledAsync(
		string source,
		params DiagnosticResult[] expected) {
		var test = new CSharpAnalyzerTest<AnalyzerUnderTest, DefaultVerifier> {
			TestCode = source,
		};

		test.TestState.Sources.Add(GuardChainAnalyzerSpec._Types);
		test.TestState.AnalyzerConfigFiles.Add(("/.editorconfig", GuardChainAnalyzerSpec._EnableConfig));
		test.ExpectedDiagnostics.AddRange(expected);

		await test.RunAsync();
	}
}
