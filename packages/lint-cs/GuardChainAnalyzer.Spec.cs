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

	[Fact]
	public async Task ItShouldReportDiagnosticWhenTwoGuardsFallThrough() {
		const string source = """
			using System;

			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					{|#0:if|} (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source, GuardChainAnalyzerSpec._ExpectedAt(0, "error"));
	}

	[Fact]
	public async Task ItShouldReportDiagnosticWhenNullableEnumFallsThrough() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Result
			{
				public ResultError? Error { get; set; }
			}

			public sealed class Example
			{
				public int Read(Result result)
				{
					{|#0:if|} (result.Error is ResultError.NotFound)
					{
						return 1;
					}
					if (result.Error is ResultError.Conflict)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source, GuardChainAnalyzerSpec._ExpectedAt(0, "result.Error"));
	}

	[Fact]
	public async Task ItShouldReportDiagnosticWhenPropertyOfOneFallsThrough() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Result
			{
				public ResultError Error { get; set; }
			}

			public sealed class Example
			{
				public int Read(Result result)
				{
					{|#0:if|} (result.Error == ResultError.NotFound)
					{
						return 1;
					}
					if (result.Error == ResultError.Conflict)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source, GuardChainAnalyzerSpec._ExpectedAt(0, "result.Error"));
	}

	[Fact]
	public async Task ItShouldReportDiagnosticWhenOrPatternStillLeavesAMember() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
				Forbidden,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					{|#0:if|} (error is ResultError.NotFound or ResultError.Conflict)
					{
						return 1;
					}
					if (error is ResultError.None)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source, GuardChainAnalyzerSpec._ExpectedAt(0, "error"));
	}

	[Fact]
	public async Task ItShouldReportDiagnosticWhenOrOfEqualitiesStillLeavesAMember() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
				Forbidden,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					{|#0:if|} ((error == ResultError.NotFound) || (error == ResultError.Conflict))
					{
						return 1;
					}
					if (error == ResultError.None)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source, GuardChainAnalyzerSpec._ExpectedAt(0, "error"));
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenLastGuardCatchesTheRestWithIsNot() {
		const string source = """
			using System;

			namespace Sample;

			public enum ResultError
			{
				Ok,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					if (error is not ResultError.Ok)
					{
						throw new InvalidOperationException();
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenLastGuardCatchesTheRestWithNotEquals() {
		const string source = """
			using System;

			namespace Sample;

			public enum ResultError
			{
				Ok,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error == ResultError.NotFound)
					{
						return 1;
					}
					if (error == ResultError.Conflict)
					{
						return 2;
					}
					if (error != ResultError.Ok)
					{
						throw new InvalidOperationException();
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenEveryMemberIsCompared() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.None)
					{
						return 0;
					}
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenNullableNullIsCoveredWithEveryMember() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError? error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					if (error is null)
					{
						return 0;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenLastGuardThrowsOnNonNullNullable() {
		const string source = """
			using System;

			namespace Sample;

			public enum ResultError
			{
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError? error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					if (error is not null)
					{
						throw new InvalidOperationException();
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenLastGuardHasAnElseThatExits() {
		const string source = """
			using System;

			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					else
					{
						throw new InvalidOperationException();
					}
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsForASingleGuard() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenAGuardBodyDoesNotExit() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.NotFound)
					{
						this.Log();
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					return 3;
				}

				private void Log()
				{
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsForAThirdPartyEnum() {
		const string source = """
			using System;

			namespace Sample;

			public sealed class Example
			{
				public int Read(DayOfWeek day)
				{
					if (day is DayOfWeek.Monday)
					{
						return 1;
					}
					if (day is DayOfWeek.Tuesday)
					{
						return 2;
					}
					return 3;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenAThrowDirectlyFollows() {
		const string source = """
			using System;

			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					throw new InvalidOperationException();
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenARefusalReturnDirectlyFollows() {
		const string source = """
			namespace Sample;

			public enum ResultError
			{
				None,
				NotFound,
				Conflict,
			}

			public sealed class Example
			{
				public int Read(ResultError error)
				{
					if (error is ResultError.NotFound)
					{
						return 1;
					}
					if (error is ResultError.Conflict)
					{
						return 2;
					}
					return Example.BadRequest();
				}

				private static int BadRequest()
				{
					return 400;
				}
			}
			""";

		await GuardChainAnalyzerSpec._VerifyEnabledAsync(source);
	}

	[Fact]
	public async Task ItShouldReturnNoDiagnosticsWhenAFollowingGuardOnTheSameValueIsNotUnderstood() {
		const string source = """
			namespace Sample;

			public enum PublicationState
			{
				Scheduled,
				InProgress,
				Published,
				Failed,
				Paused,
			}

			public sealed class Example
			{
				public int Read(PublicationState state, bool replaced)
				{
					if (state == PublicationState.Published)
						{
							return 1;
							}
					if (state == PublicationState.InProgress)
						{
							return 2;
						}
					if (state == PublicationState.Failed && replaced)
					{
						return 3;
					}
					return 4;
				}
			}
			""";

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
				valueText));
	}

	private static async Task _VerifyEnabledAsync(
		string source,
		params DiagnosticResult[] expected) {
		var test = new CSharpAnalyzerTest<AnalyzerUnderTest, DefaultVerifier> {
			TestCode = source,
		};

		test.TestState.AnalyzerConfigFiles.Add(("/.editorconfig", GuardChainAnalyzerSpec._EnableConfig));
		test.ExpectedDiagnostics.AddRange(expected);

		await test.RunAsync();
	}
}
