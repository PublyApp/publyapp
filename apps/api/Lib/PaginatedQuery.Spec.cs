using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib;

public sealed class PaginatedQuerySpec {
	[Fact]
	public void ItShouldDefaultTheSortOrderToDescending() {
		new CursorPaginatedQuery().GetSortOrder().Should().Be(SortOrder.Desc);
		new OffsetPaginatedQuery().GetSortOrder().Should().Be(SortOrder.Desc);
	}

	[Theory]
	[InlineData("asc", SortOrder.Asc)]
	[InlineData("ASC", SortOrder.Asc)]
	[InlineData("desc", SortOrder.Desc)]
	[InlineData("DESC", SortOrder.Desc)]
	public void ItShouldParseTheSortOrderCaseInsensitively(
		string raw,
		SortOrder expected
	) {
		var query = new CursorPaginatedQuery { SortOrder = raw };

		query.GetSortOrder().Should().Be(expected);
	}

	[Fact]
	public void ItShouldRejectAnUnknownSortOrder() {
		var query = new OffsetPaginatedQuery { SortOrder = "sideways" };

		query.Invoking(value => value.GetSortOrder())
			.Should()
			.Throw<ArgumentException>()
			.WithMessage("SortOrder must equal 'asc' or 'desc'*");
	}

	[Fact]
	public void ItShouldReturnNullForAnAbsentLimitOrSortId() {
		var query = new CursorPaginatedQuery();

		query.GetLimit().Should().BeNull();
		query.GetSortId().Should().BeNull();
	}

	[Fact]
	public void ItShouldParseTheLimit() {
		new CursorPaginatedQuery { Limit = "25" }.GetLimit().Should().Be(25);
	}

	[Fact]
	public void ItShouldRejectANonNumericLimit() {
		var query = new OffsetPaginatedQuery { Limit = "many" };

		query.Invoking(value => value.GetLimit())
			.Should()
			.Throw<ArgumentException>()
			.WithMessage("Limit must be a valid number*");
	}

	[Fact]
	public void ItShouldReturnTheSortId() {
		new OffsetPaginatedQuery { SortId = "created_at" }
			.GetSortId()
			.Should()
			.Be("created_at");
	}

	[Fact]
	public void ItShouldParseTheOffsetPage() {
		new OffsetPaginatedQuery { Page = "3" }.GetPage().Should().Be(3);
	}

	[Fact]
	public void ItShouldRejectANonNumericOffsetPage() {
		var query = new OffsetPaginatedQuery { Page = "next" };

		query.Invoking(value => value.GetPage())
			.Should()
			.Throw<ArgumentException>()
			.WithMessage("Page must be a valid number*");
	}

	[Fact]
	public void ItShouldReturnTheCursor() {
		new CursorPaginatedQuery { Cursor = "abc" }.GetCursor().Should().Be("abc");
	}
}
