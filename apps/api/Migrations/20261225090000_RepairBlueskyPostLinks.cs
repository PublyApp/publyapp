using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <summary>
/// Bluesky serves post pages under <c>/profile/</c>. For a while the API stored them under
/// <c>/role/</c>, which answers 404. Rewrites only that prefix, in the three columns that keep a
/// published post's address. Idempotent: a repaired row no longer starts with the wrong prefix.
/// Touches only the rows that carry it (a scan with no index, no rewrite of the others).
/// </summary>
public partial class RepairBlueskyPostLinks : Migration
{
    private static readonly string[] _Tables = [
        "publications",
        "publication_publish_attempts",
        "publication_segment_results",
    ];

    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        foreach (var table in _Tables)
        {
            migrationBuilder.Sql(
                $"""
                UPDATE {table}
                SET external_url = 'https://bsky.app/profile/' || substr(external_url, length('https://bsky.app/role/') + 1)
                WHERE starts_with(external_url, 'https://bsky.app/role/');
                """);
        }
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Nothing to undo: the old value was a dead link, and rows written correctly after the
        // fix are indistinguishable from repaired ones. Restoring "/role/" would only break them.
    }
}
