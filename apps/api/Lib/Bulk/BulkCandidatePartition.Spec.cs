using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Bulk;

public sealed class BulkCandidatePartitionSpec {
	[Fact]
	public void ItShouldSplitRequestedIdsInOrderWithPerItemErrors() {
		var requested = new List<Guid> {
			Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid()
		};
		var statuses = new Dictionary<Guid, int> {
			[requested[0]] = 1,
			[requested[1]] = 0,
			[requested[3]] = 2
		};

		var (failedItems, candidateIds) = BulkCandidatePartition.Partition(
			requested,
			statuses,
			"not found",
			status => status == 0 ? "inactive" : null,
			(id, error) => $"{id}:{error}"
		);

		candidateIds.Should().Equal(requested[0], requested[3]);
		failedItems.Should().Equal(
			$"{requested[1]}:inactive",
			$"{requested[2]}:not found"
		);
	}

	[Fact]
	public void ItShouldReturnNoItemsForAnEmptyRequest() {
		var (failedItems, candidateIds) = BulkCandidatePartition.Partition(
			new List<Guid>(),
			new Dictionary<Guid, int>(),
			"not found",
			_ => null,
			(id, error) => (id, error)
		);

		failedItems.Should().BeEmpty();
		candidateIds.Should().BeEmpty();
	}
}
