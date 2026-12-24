using System.Collections.Immutable;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;

namespace PublyApp.Analyzers;

/// <summary>
/// PUBLY0014 — a chain of guards on an enum value (a local, a parameter, or a property of one,
/// including <c>Nullable&lt;enum&gt;</c>) must cover every member or end with a guard that exits on
/// the rest, so a refusal added later is not mistaken for success. The analysis is deliberately
/// conservative: a shape it does not understand produces no diagnostic.
/// </summary>
[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class GuardChainAnalyzer : DiagnosticAnalyzer {
	private static readonly string[] _RefusalVocabulary = [
		"Problem", "Error", "Failure", "Failed", "Fail", "NotFound", "BadRequest", "Conflict",
		"Forbid", "Unauthorized", "Unprocessable", "Invalid",
	];

	public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics {
		get { return ImmutableArray.Create(DiagnosticCatalog.GuardChain); }
	}

	public override void Initialize(AnalysisContext context) {
		// Generated code (e.g. the Kiota client, EF migrations) is not hand-authored by this repo.
		context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
		context.EnableConcurrentExecution();
		// Each block is scanned once, over its top-level statements only, so a nested chain is
		// analysed by its own block and repeated scans stay linear in the number of statements.
		context.RegisterSyntaxNodeAction(_AnalyzeBlock, SyntaxKind.Block);
	}

	private static void _AnalyzeBlock(SyntaxNodeAnalysisContext context) {
		if (context.Node is not BlockSyntax block) {
			return;
		}

		var model = context.SemanticModel;
		var statements = block.Statements;

		for (var index = 0; index < statements.Count; index++) {
			if (statements[index] is not IfStatementSyntax first
				|| first.Else is not null
				|| !_AlwaysExits(first.Statement)
				|| _ParseCondition(first.Condition, model) is not { IsCatchAll: false } firstInfo) {
				continue;
			}

			var members = new HashSet<IFieldSymbol>(SymbolEqualityComparer.Default);
			members.UnionWith(firstInfo.Members);
			var coversNull = firstInfo.CoversNull;
			var guardCount = 1;
			var nextIndex = index + 1;
			var stop = false;
			var catchAll = false;

			while (
				nextIndex < statements.Count
				&& statements[nextIndex] is IfStatementSyntax candidate
			) {
				var info = _ParseCondition(candidate.Condition, model);

				if (info is null) {
					// A guard on the same value whose comparison shape is not understood (for
					// example a compound condition) continues beyond this analyzer: stay silent.
					stop = _MentionsValue(candidate.Condition, firstInfo.ValueText);
					break;
				}

				if (!info.SameValueAs(firstInfo)) {
					break;
				}

				if (info.IsCatchAll) {
					// A catch-all that exits closes the chain; one that does not leaves the rest
					// falling through, which is the defect reported below.
					catchAll = _AlwaysExits(candidate.Statement);
					break;
				}

				if (!_AlwaysExits(candidate.Statement)) {
					// A guard that handles a member and then carries on is a mapping, not an
					// error chain: do not guess.
					guardCount = 0;
					break;
				}

				if (candidate.Else is not null) {
					// `if (x is A) { exit } else { ... }` closes the chain only when the else
					// also exits; otherwise the shape is not understood.
					if (_AlwaysExits(candidate.Else.Statement)) {
						catchAll = true;
					} else {
						guardCount = 0;
					}
					break;
				}

				members.UnionWith(info.Members);
				coversNull |= info.CoversNull;
				guardCount++;
				nextIndex++;
			}

			if (stop) {
				index = nextIndex - 1;
				continue;
			}

			if (!catchAll) {
				// A following catch-all anywhere later in the block also protects the chain; like
				// every other guard it can only suppress a report, never add one.
				catchAll = _HasFollowingCatchAll(statements, nextIndex, model, firstInfo)
					|| (nextIndex < statements.Count
						&& (statements[nextIndex] is ThrowStatementSyntax
							|| _IsRefusalReturn(statements[nextIndex])));
			}

			if (guardCount < 2
				|| catchAll
				|| (_AllMembersCovered(members, firstInfo.EnumType)
					&& (!firstInfo.IsNullable || coversNull))) {
				index = nextIndex - 1;
				continue;
			}

			context.ReportDiagnostic(Diagnostic.Create(
				DiagnosticCatalog.GuardChain, first.IfKeyword.GetLocation(), firstInfo.ValueText
			));
			index = nextIndex - 1;
		}
	}

	private static GuardInfo? _ParseCondition(ExpressionSyntax condition, SemanticModel model) {
		condition = _Unwrap(condition);

		if (condition is BinaryExpressionSyntax binary) {
			return _ParseBinary(binary, model);
		}

		return condition is IsPatternExpressionSyntax isPattern
			? _ParseIsPattern(isPattern, model)
			: null;
	}

	private static GuardInfo? _ParseBinary(BinaryExpressionSyntax binary, SemanticModel model) {
		if (binary.IsKind(SyntaxKind.EqualsExpression)) {
			return _ParseEquality(binary, model, isCatchAll: false);
		}

		if (binary.IsKind(SyntaxKind.NotEqualsExpression)) {
			return _ParseEquality(binary, model, isCatchAll: true);
		}

		if (binary.IsKind(SyntaxKind.IsExpression)) {
			// `x is E.A` binds as a type test whose operand may resolve to an enum constant.
			return _ParseIsExpression(binary, model);
		}

		if (!binary.IsKind(SyntaxKind.LogicalOrExpression)) {
			return null;
		}

		var left = _ParseCondition(binary.Left, model);
		var right = _ParseCondition(binary.Right, model);

		if (left is null
			|| right is null
			|| left.IsCatchAll
			|| right.IsCatchAll
			|| !left.SameValueAs(right)) {
			return null;
		}

		// `(x == A) || (x == B)` is one guard covering both members.
		left.Members.UnionWith(right.Members);
		left.CoversNull = left.CoversNull || right.CoversNull;
		return left;
	}

	private static GuardInfo? _ParseEquality(
		BinaryExpressionSyntax binary, SemanticModel model, bool isCatchAll) {
		var leftValue = _TryGetValue(binary.Left, model);

		if (leftValue is not null
			&& _CreateOperandGuard(leftValue, binary.Right, model, isCatchAll) is GuardInfo left) {
			return left;
		}

		var rightValue = _TryGetValue(binary.Right, model);

		return rightValue is null
			? null
			: _CreateOperandGuard(rightValue, binary.Left, model, isCatchAll);
	}

	private static GuardInfo? _ParseIsExpression(
		BinaryExpressionSyntax binary, SemanticModel model) {
		var value = _TryGetValue(binary.Left, model);
		if (value is null) {
			return null;
		}

		if (_IsNullLiteral(binary.Right)) {
			return value.IsNullable
				? new GuardInfo(value, [], coversNull: true, isCatchAll: false)
				: null;
		}

		return _TryGetEnumMember(binary.Right, value.EnumType, model) is IFieldSymbol member
			? new GuardInfo(value, [member], coversNull: false, isCatchAll: false)
			: null;
	}

	private static GuardInfo? _CreateOperandGuard(
		ValueInfo value, ExpressionSyntax operand, SemanticModel model, bool isCatchAll) {
		if (_TryGetEnumMember(operand, value.EnumType, model) is IFieldSymbol member) {
			return new GuardInfo(value, [member], coversNull: false, isCatchAll);
		}
		if (!value.IsNullable || !_IsNullLiteral(operand)) {
			return null;
		}

		return new GuardInfo(value, [], coversNull: !isCatchAll, isCatchAll);
	}

	private static GuardInfo? _ParseIsPattern(
		IsPatternExpressionSyntax isPattern, SemanticModel model) {
		var value = _TryGetValue(isPattern.Expression, model);

		if (value is null) {
			return null;
		}

		if (isPattern.Pattern is UnaryPatternSyntax unaryPattern
			&& unaryPattern.IsKind(SyntaxKind.NotPattern)) {
			// `x is not E.Ok` / `x is not null` — a catch-all guard.
			var excluded = unaryPattern.Pattern;
			while (excluded is ParenthesizedPatternSyntax parenthesized) {
				excluded = parenthesized.Pattern;
			}

			return excluded is ConstantPatternSyntax constantPattern
				&& (_TryGetEnumMember(constantPattern.Expression, value.EnumType, model) is not null
					|| (value.IsNullable && _IsNullLiteral(constantPattern.Expression)))
				? new GuardInfo(value, [], coversNull: false, isCatchAll: true)
				: null;
		}

		var members = new HashSet<IFieldSymbol>(SymbolEqualityComparer.Default);
		var coversNull = false;
		var sawPositive = false;
		if (!_TryReadPositivePattern(
				isPattern.Pattern, value.EnumType, model, members, ref coversNull, ref sawPositive
			)
			|| !sawPositive) {
			return null;
		}

		return new GuardInfo(value, members, coversNull, isCatchAll: false);
	}

	private static bool _TryReadPositivePattern(
		PatternSyntax pattern,
		INamedTypeSymbol enumType,
		SemanticModel model,
		HashSet<IFieldSymbol> members,
		ref bool coversNull,
		ref bool sawPositive) {
		switch (pattern) {
			case ParenthesizedPatternSyntax parenthesized:
				return _TryReadPositivePattern(
					parenthesized.Pattern, enumType, model, members,
					ref coversNull, ref sawPositive
				);

			case ConstantPatternSyntax constantPattern:
				if (_IsNullLiteral(constantPattern.Expression)) {
					coversNull = true;
					sawPositive = true;
					return true;
				}
				var member = _TryGetEnumMember(constantPattern.Expression, enumType, model);
				if (member is null) {
					return false;
				}
				members.Add(member);
				sawPositive = true;
				return true;
			case BinaryPatternSyntax binaryPattern when binaryPattern.IsKind(SyntaxKind.OrPattern):
				return _TryReadPositivePattern(
						binaryPattern.Left, enumType, model, members,
						ref coversNull, ref sawPositive
					)
					&& _TryReadPositivePattern(
						binaryPattern.Right, enumType, model, members,
						ref coversNull, ref sawPositive
					);

			default:
				return false;
		}
	}

	private static bool _AlwaysExits(StatementSyntax statement) {
		switch (statement) {
			case ReturnStatementSyntax:
			case ThrowStatementSyntax:
			case ContinueStatementSyntax:
			case BreakStatementSyntax:
				return true;

			case BlockSyntax block:
				return block.Statements.Count > 0
					&& _AlwaysExits(block.Statements[block.Statements.Count - 1]);

			case IfStatementSyntax ifStatement:
				return ifStatement.Else is not null
					&& _AlwaysExits(ifStatement.Statement)
					&& _AlwaysExits(ifStatement.Else.Statement);

			default:
				return false;
		}
	}

	private static bool _HasFollowingCatchAll(
		SyntaxList<StatementSyntax> statements,
		int startIndex,
		SemanticModel model,
		GuardInfo firstInfo) {
		for (var index = startIndex; index < statements.Count; index++) {
			if (statements[index] is not IfStatementSyntax candidate) {
				continue;
			}

			var info = _ParseCondition(candidate.Condition, model);

			if (info is not null
				&& info.IsCatchAll
				&& info.SameValueAs(firstInfo)
				&& _AlwaysExits(candidate.Statement)) {
				return true;
			}
		}

		return false;
	}

	/// <summary>
	/// Recognises an unconditional <c>return</c> of a refusal. The vocabulary is loose because a
	/// recognized refusal only suppresses a report; a success return must stay unrecognized.
	/// </summary>
	private static bool _IsRefusalReturn(StatementSyntax statement) {
		if (statement is not ReturnStatementSyntax returnStatement
			|| returnStatement.Expression is null) {
			return false;
		}

		var expression = _Unwrap(returnStatement.Expression);

		if (expression is AwaitExpressionSyntax awaitExpression) {
			expression = _Unwrap(awaitExpression.Expression);
		}

		var name = expression is InvocationExpressionSyntax invocation
			? invocation.Expression switch {
				IdentifierNameSyntax identifier => identifier.Identifier.ValueText,
				MemberAccessExpressionSyntax memberAccess => memberAccess.Name.Identifier.ValueText,
				GenericNameSyntax genericName => genericName.Identifier.ValueText,
				_ => null,
			}
			: null;

		return name is not null
			&& _RefusalVocabulary.Any(
				word => name.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0
			);
	}

	private static bool _AllMembersCovered(
		HashSet<IFieldSymbol> members, INamedTypeSymbol enumType) {
		var declared = enumType.GetMembers()
			.OfType<IFieldSymbol>()
			.Where(member => member.HasConstantValue)
			.ToList();

		return declared.Count > 0 && declared.All(members.Contains);
	}

	private static bool _MentionsValue(ExpressionSyntax condition, string valueText) {
		return condition.DescendantNodesAndSelf()
			.OfType<ExpressionSyntax>()
			.Any(expression => string.Equals(
				expression.ToString(), valueText, StringComparison.Ordinal));
	}

	private static ValueInfo? _TryGetValue(ExpressionSyntax expression, SemanticModel model) {
		expression = _Unwrap(expression);

		if (expression is not (IdentifierNameSyntax or MemberAccessExpressionSyntax)) {
			return null;
		}

		var symbol = model.GetSymbolInfo(expression).Symbol;

		if (symbol is null
			|| (symbol is IFieldSymbol field && field.HasConstantValue)
			|| symbol is not (ILocalSymbol or IParameterSymbol or IPropertySymbol
				or IFieldSymbol)) {
			return null;
		}

		var type = model.GetTypeInfo(expression).Type;
		INamedTypeSymbol? enumType = null;
		var isNullable = false;

		if (type is INamedTypeSymbol { TypeKind: TypeKind.Enum } sourceEnum
			&& sourceEnum.Locations.Any(location => location.IsInSource)) {
			enumType = sourceEnum;
		} else if (type is INamedTypeSymbol named
				&& named.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T
				&& named.TypeArguments.Length == 1
				&& named.TypeArguments[0] is INamedTypeSymbol { TypeKind: TypeKind.Enum } nullableEnum
				&& nullableEnum.Locations.Any(location => location.IsInSource)) {
			enumType = nullableEnum;
			isNullable = true;
		}

		if (enumType is null) {
			return null;
		}

		var key = _GetValueKey(expression, model);
		return key is null ? null : new ValueInfo(expression, key, enumType, isNullable);
	}

	private static string? _GetValueKey(ExpressionSyntax expression, SemanticModel model) {
		expression = _Unwrap(expression);

		var symbol = model.GetSymbolInfo(expression).Symbol;

		if (symbol is null) {
			return null;
		}

		var receiver = "self";

		if (expression is MemberAccessExpressionSyntax memberAccess) {
			var receiverExpression = _Unwrap(memberAccess.Expression);

			if (receiverExpression is ThisExpressionSyntax) {
				receiver = "this";
			} else if (receiverExpression is BaseExpressionSyntax) {
				receiver = "base";
			} else if (receiverExpression is (IdentifierNameSyntax or MemberAccessExpressionSyntax)
				&& model.GetSymbolInfo(receiverExpression).Symbol is ISymbol receiverSymbol) {
				receiver = $"{receiverSymbol.Kind}:"
					+ receiverSymbol.ToDisplayString(SymbolDisplayFormat.CSharpErrorMessageFormat);
			} else {
				return null;
			}
		}

		// The key ties each guard to the same value expression; two receivers with the same shape
		// are told apart by their own symbol key.
		return $"{symbol.Kind}:"
			+ $"{symbol.ToDisplayString(SymbolDisplayFormat.CSharpErrorMessageFormat)}@{receiver}";
	}

	private static IFieldSymbol? _TryGetEnumMember(
		ExpressionSyntax expression, INamedTypeSymbol enumType, SemanticModel model) {
		expression = _Unwrap(expression);

		return expression is (
			IdentifierNameSyntax or MemberAccessExpressionSyntax or QualifiedNameSyntax)
			&& model.GetSymbolInfo(expression).Symbol is IFieldSymbol member
			&& SymbolEqualityComparer.Default.Equals(member.ContainingType, enumType)
			? member
			: null;
	}

	private static bool _IsNullLiteral(ExpressionSyntax expression) {
		return _Unwrap(expression).IsKind(SyntaxKind.NullLiteralExpression);
	}

	private static ExpressionSyntax _Unwrap(ExpressionSyntax expression) {
		while (expression is ParenthesizedExpressionSyntax parenthesized) {
			expression = parenthesized.Expression;
		}

		return expression;
	}

	private sealed class ValueInfo {
		public ValueInfo(
			ExpressionSyntax expression,
			string key,
			INamedTypeSymbol enumType,
			bool isNullable) {
			this.Expression = expression;
			this.Key = key;
			this.EnumType = enumType;
			this.IsNullable = isNullable;
		}
		public ExpressionSyntax Expression { get; }
		public string Key { get; }
		public INamedTypeSymbol EnumType { get; }
		public bool IsNullable { get; }
		public string ValueText {
			get { return this.Expression.ToString(); }
		}
	}

	private sealed class GuardInfo(
		ValueInfo value,
		HashSet<IFieldSymbol> members,
		bool coversNull,
		bool isCatchAll) {
		public string ValueKey { get; } = value.Key;
		public string ValueText { get; } = value.ValueText;
		public INamedTypeSymbol EnumType { get; } = value.EnumType;
		public bool IsNullable { get; } = value.IsNullable;
		public HashSet<IFieldSymbol> Members { get; } = members;
		public bool CoversNull { get; set; } = coversNull;
		public bool IsCatchAll { get; } = isCatchAll;
		public bool SameValueAs(GuardInfo other) {
			return this.IsNullable == other.IsNullable
				&& string.Equals(this.ValueKey, other.ValueKey, StringComparison.Ordinal)
				&& SymbolEqualityComparer.Default.Equals(this.EnumType, other.EnumType);
		}
	}
}
