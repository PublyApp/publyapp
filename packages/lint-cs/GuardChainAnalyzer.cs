using System.Collections.Immutable;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace PublyApp.Analyzers;

/// <summary>
/// PUBLY0014 — cover every enum member, or end the chain with a guard that exits on the rest.
/// </summary>
[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class GuardChainAnalyzer : DiagnosticAnalyzer {
	public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics {
		get { return ImmutableArray.Create(DiagnosticCatalog.GuardChain); }
	}

	public override void Initialize(AnalysisContext context) {
		context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
		context.EnableConcurrentExecution();
		context.RegisterSyntaxNodeAction(_AnalyzeBlock, SyntaxKind.Block);
	}

	private static void _AnalyzeBlock(SyntaxNodeAnalysisContext context) {
		var block = (BlockSyntax)context.Node;
		for (var index = 0; index < block.Statements.Count; index++) {
			var (next, diagnostic) = _ScanChain(block.Statements, index, context.SemanticModel);
			if (diagnostic is not null) {
				context.ReportDiagnostic(diagnostic);
			}
			// `next` is the first statement the chain did not consume: re-analyse it, never skip it.
			index = Math.Max(index, next - 1);
		}
	}

	private enum GuardEffect { Extend, Stops, Silent }

	private static (int Next, Diagnostic? Diagnostic) _ScanChain(
		SyntaxList<StatementSyntax> statements, int index, SemanticModel model) {
		if (_StartGuard(statements, index, model) is not { } start) {
			return (index, null);
		}
		var members = new HashSet<object?>(start.Members);
		var coversNull = start.CoversNull;
		var next = index + 1;
		while (next < statements.Count && statements[next] is IfStatementSyntax candidate) {
			if (model.GetOperation(candidate) is not IConditionalOperation guard) {
				break;
			}
			var effect = _ReadGuard(guard, model, start.Value, members, ref coversNull);
			if (effect is GuardEffect.Silent) {
				return (next, null);
			}
			if (effect is GuardEffect.Stops) {
				break;
			}
			next++;
		}
		if (_ShouldRemainSilent(statements, next, index, model, start, members, coversNull)) {
			return (next, null);
		}
		var location = ((IfStatementSyntax)statements[index]).IfKeyword.GetLocation();
		return (next, Diagnostic.Create(DiagnosticCatalog.GuardChain, location, start.Value.Text));
	}

	/// <summary>
	/// Fewer than two guards, every member covered, a throw next, or a later statement of the block
	/// that mentions the value (a switch, a closing guard): never report a shape we do not read.
	/// </summary>
	private static bool _ShouldRemainSilent(
		SyntaxList<StatementSyntax> statements, int next, int index, SemanticModel model,
		ConditionInfo start, HashSet<object?> members, bool coversNull) {
		return next - index < 2
			|| (_AllMembersCovered(members, start.Value.Type)
				&& (!start.Value.IsNullable || coversNull))
			|| (next < statements.Count && model.GetOperation(statements[next]) is IThrowOperation)
			|| statements.Skip(next).Any(statement =>
				model.GetOperation(statement) is { } operation
					&& _MentionsValue(operation, start.Value.Key));
	}

	private static ConditionInfo? _StartGuard(
		SyntaxList<StatementSyntax> statements, int index, SemanticModel model) {
		if (statements[index] is not IfStatementSyntax first
			|| model.GetOperation(first) is not IConditionalOperation { WhenFalse: null } guard
			|| _ParseCondition(guard.Condition) is not { IsCatchAll: false } start
			|| !_Exits(guard.WhenTrue, model)) {
			return null;
		}
		return start;
	}

	private static GuardEffect _ReadGuard(IConditionalOperation guard, SemanticModel model,
		EnumValue value, HashSet<object?> members, ref bool coversNull) {
		var condition = _ParseCondition(guard.Condition);
		if (condition is null) {
			return _MentionsValue(guard.Condition, value.Key) ? GuardEffect.Silent : GuardEffect.Stops;
		}
		if (!condition.Value.Matches(value)) {
			return GuardEffect.Stops;
		}
		if (condition.IsCatchAll) {
			return _Exits(guard.WhenTrue, model) ? GuardEffect.Silent : GuardEffect.Stops;
		}
		if (!_Exits(guard.WhenTrue, model) || guard.WhenFalse is not null) {
			return GuardEffect.Silent;
		}
		members.UnionWith(condition.Members);
		coversNull |= condition.CoversNull;
		return GuardEffect.Extend;
	}

	private static ConditionInfo? _ParseCondition(IOperation operation) {
		operation = _Unwrap(operation);
		if (operation is IIsPatternOperation isPattern) {
			return _ParseIsPattern(isPattern);
		}
		if (operation is not IBinaryOperation binary) {
			return null;
		}
		if (binary.OperatorKind == BinaryOperatorKind.ConditionalOr) {
			var left = _ParseCondition(binary.LeftOperand);
			var right = _ParseCondition(binary.RightOperand);
			if (left is null || right is null || left.IsCatchAll || right.IsCatchAll
				|| !left.Value.Matches(right.Value)) {
				return null;
			}
			left.Members.UnionWith(right.Members);
			return new(left.Value, left.Members, left.CoversNull || right.CoversNull, false);
		}
		if (binary.OperatorKind is not (BinaryOperatorKind.Equals or BinaryOperatorKind.NotEquals)) {
			return null;
		}
		var isCatchAll = binary.OperatorKind == BinaryOperatorKind.NotEquals;
		return _GuardOperand(binary.LeftOperand, binary.RightOperand, isCatchAll)
			?? _GuardOperand(binary.RightOperand, binary.LeftOperand, isCatchAll);
	}
	private static ConditionInfo? _ParseIsPattern(IIsPatternOperation isPattern) {
		if (_TryGetValue(isPattern.Value) is not { } target) {
			return null;
		}
		if (isPattern.Pattern is INegatedPatternOperation { Pattern: IConstantPatternOperation constant }
			&& (_TryGetMember(constant.Value, target.Type, out _)
				|| (target.IsNullable && _IsNullConstant(constant.Value)))) {
			return new(target, [], false, true);
		}
		return _ReadMembers(isPattern.Pattern, target);
	}
	private static ConditionInfo? _GuardOperand(IOperation value, IOperation other, bool isCatchAll) {
		if (_TryGetValue(value) is not { } target) {
			return null;
		}
		if (!_TryGetMember(other, target.Type, out var constant)) {
			return target.IsNullable && _IsNullConstant(other)
				? new(target, [], !isCatchAll, isCatchAll)
				: null;
		}
		return new(target, new HashSet<object?> { constant }, false, isCatchAll);
	}

	private static ConditionInfo? _ReadMembers(IPatternOperation pattern, EnumValue value) {
		if (pattern is IConstantPatternOperation constant) {
			return _TryGetMember(constant.Value, value.Type, out var member)
				? new(value, new HashSet<object?> { member }, false, false)
				: value.IsNullable && _IsNullConstant(constant.Value)
					? new(value, [], true, false)
					: null;
		}
		if (pattern is not IBinaryPatternOperation { OperatorKind: BinaryOperatorKind.Or } binary) {
			return null;
		}
		var left = _ReadMembers(binary.LeftPattern, value);
		var right = _ReadMembers(binary.RightPattern, value);
		if (left is null || right is null || !left.Value.Matches(right.Value)) {
			return null;
		}
		left.Members.UnionWith(right.Members);
		return new(left.Value, left.Members, left.CoversNull || right.CoversNull, false);
	}

	private static bool _Exits(IOperation body, SemanticModel model) {
		return !model.AnalyzeControlFlow(body.Syntax).EndPointIsReachable;
	}
	private static bool _MentionsValue(IOperation operation, string key) {
		return _ValueKey(operation) == key || operation.ChildOperations.Any(c => _MentionsValue(c, key));
	}
	private static EnumValue? _TryGetValue(IOperation operation) {
		operation = _Unwrap(operation);
		return _TryGetEnumType(operation.Type) is { } typed && _ValueKey(operation) is { } key
			? new(typed.Type, key, typed.IsNullable, operation.Syntax.ToString()) : null;
	}
	private static (INamedTypeSymbol Type, bool IsNullable)? _TryGetEnumType(ITypeSymbol? type) {
		if (type is INamedTypeSymbol nullable
			&& nullable.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T
			&& nullable.TypeArguments.Length == 1
			&& nullable.TypeArguments[0] is INamedTypeSymbol { TypeKind: TypeKind.Enum } target
			&& target.Locations.Any(location => location.IsInSource)
			&& !_IsFlags(target)) {
			return (target, true);
		}
		return type is INamedTypeSymbol { TypeKind: TypeKind.Enum } source
			&& source.Locations.Any(location => location.IsInSource)
			&& !_IsFlags(source)
			? (source, false)
			: null;
	}
	private static bool _IsFlags(INamedTypeSymbol type) {
		// A list of members can never cover the combinations of a [Flags] enum.
		return type.GetAttributes().Any(attribute =>
			attribute.AttributeClass?.ToDisplayString() == "System.FlagsAttribute");
	}

	private static string? _ValueKey(IOperation operation) {
		operation = _Unwrap(operation);
		if (operation is IInstanceReferenceOperation) {
			return "this";
		}
		var symbol = operation switch {
			ILocalReferenceOperation local => (ISymbol)local.Local,
			IParameterReferenceOperation parameter => parameter.Parameter,
			IFieldReferenceOperation field when !field.Field.HasConstantValue => field.Field,
			IPropertyReferenceOperation property when !property.Property.IsIndexer => property.Property,
			_ => null,
		};
		var receiver = operation switch {
			IMemberReferenceOperation { Instance: { } instance } => _ValueKey(instance),
			// The containing type symbol, fully qualified: static members of two types differ.
			IMemberReferenceOperation member => member.Member.ContainingType?.ToDisplayString(),
			_ => "static",
		};
		return symbol is null || receiver is null ? null : $"{symbol.Kind}:{symbol.Name}@{receiver}";
	}
	private static bool _TryGetMember(IOperation operand, INamedTypeSymbol type, out object? member) {
		member = null;
		if (_Unwrap(operand) is not IFieldReferenceOperation { Field.HasConstantValue: true } field
			|| !SymbolEqualityComparer.Default.Equals(field.Field.ContainingType, type)) {
			return false;
		}
		member = field.Field.ConstantValue;
		return true;
	}
	private static bool _AllMembersCovered(HashSet<object?> members, INamedTypeSymbol type) {
		var declared = type.GetMembers().OfType<IFieldSymbol>().Where(field => field.HasConstantValue);
		return declared.Any() && declared.All(field => members.Contains(field.ConstantValue));
	}
	private static bool _IsNullConstant(IOperation operation) {
		return _Unwrap(operation).ConstantValue is { HasValue: true, Value: null };
	}

	private static IOperation _Unwrap(IOperation operation) {
		while (operation is IConversionOperation conversion) {
			operation = conversion.Operand;
		}
		return operation;
	}

	private record struct EnumValue(
		INamedTypeSymbol Type, string Key, bool IsNullable, string Text) {
		public bool Matches(EnumValue other) {
			return this.IsNullable == other.IsNullable
				&& SymbolEqualityComparer.Default.Equals(this.Type, other.Type)
				&& string.Equals(this.Key, other.Key, StringComparison.Ordinal);
		}
	}

	private sealed class ConditionInfo(
		EnumValue value, HashSet<object?> members, bool coversNull, bool isCatchAll) {
		public EnumValue Value { get; } = value;
		public HashSet<object?> Members { get; } = members;
		public bool CoversNull { get; } = coversNull;
		public bool IsCatchAll { get; } = isCatchAll;
	}
}
