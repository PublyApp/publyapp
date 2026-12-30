using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public enum PeopleListKind {
	StaffUsers,
	TenantUsers,
	StaffRoleUsers,
	TenantRoleUsers,
}

/// <summary>
/// One search rule for every list of people (#3105): each word typed must match the first name,
/// the last name or the e-mail, in any order. One spec per rule, run on every list.
/// </summary>
public sealed class PersonNameSearchSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public PersonNameSearchSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	// Three people share the marker: two "Nadia" and one "Karim".
	private sealed record Scenario(
		string Marker,
		Func<string, int?, string?, string> UrlFor,
		List<string> NadiaEmails
	);

	public static TheoryData<PeopleListKind> Kinds() {
		return new TheoryData<PeopleListKind> {
			PeopleListKind.StaffUsers,
			PeopleListKind.TenantUsers,
			PeopleListKind.StaffRoleUsers,
			PeopleListKind.TenantRoleUsers,
		};
	}

	[Theory]
	[MemberData(nameof(PersonNameSearchSpec.Kinds))]
	public async Task ItShouldFindAFullNameInBothOrdersWithExtraSpaces(PeopleListKind kind) {
		var s = await this._SeedAsync(kind);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		foreach (var query in new[] {
			$"Nadia Rivière{s.Marker}",
			$"Rivière{s.Marker} Nadia",
			$"  Nadia   Rivière{s.Marker}  ",
			$"NADIA rivière{s.Marker}",
		}) {
			(await this._SearchAsync(s, token, query))
				.Should().BeEquivalentTo(s.NadiaEmails, $"'{query}' must find both Nadias");
		}
	}

	[Theory]
	[MemberData(nameof(PersonNameSearchSpec.Kinds))]
	public async Task ItShouldMatchEachWordOnTheNameOrTheEmail(PeopleListKind kind) {
		var s = await this._SeedAsync(kind);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		(await this._SearchAsync(s, token, $"Nadia nadia-a-{s.Marker}"))
			.Should().BeEquivalentTo([s.NadiaEmails[0]]);
		(await this._SearchAsync(s, token, $"Nadia Karim{s.Marker}")).Should().BeEmpty();
		(await this._SearchAsync(s, token, $"Rivière{s.Marker}")).Should().HaveCount(3);
	}

	[Theory]
	[MemberData(nameof(PersonNameSearchSpec.Kinds))]
	public async Task ItShouldTreatWildcardCharactersAsLiterals(PeopleListKind kind) {
		var s = await this._SeedAsync(kind);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		(await this._SearchAsync(s, token, $"Nadia %")).Should().BeEmpty();
		(await this._SearchAsync(s, token, $"Rivière{s.Marker} _")).Should().BeEmpty();
		(await this._SearchAsync(s, token, $"N_dia Rivière{s.Marker}")).Should().BeEmpty();
	}

	[Theory]
	[MemberData(nameof(PersonNameSearchSpec.Kinds))]
	public async Task ItShouldIgnoreWordsBeyondTheBound(PeopleListKind kind) {
		var s = await this._SeedAsync(kind);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// Six words are used; the seventh (matching nobody) is dropped, so the person is found
		// (a bound of 7 would fail here) and a long query cannot build an unbounded predicate.
		(await this._SearchAsync(s, token, $"Nadia Rivière{s.Marker} a n d r zzz{s.Marker}"))
			.Should().BeEquivalentTo(s.NadiaEmails);
		(await this._SearchAsync(s, token, $"Nadia Rivière{s.Marker} a n d zzz{s.Marker}"))
			.Should().BeEmpty();
	}

	[Theory]
	[MemberData(nameof(PersonNameSearchSpec.Kinds))]
	public async Task ItShouldPageAndCountTheFullNameResultsExactly(PeopleListKind kind) {
		var s = await this._SeedAsync(kind);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var seen = new List<string>();
		string? cursor = null;
		int? total = null;

		for (var page = 0; page < 5; page++) {
			using var response = await this._Http.SendWithSessionAsync(
				HttpMethod.Get, s.UrlFor($"Nadia Rivière{s.Marker}", 1, cursor), token
			);
			response.EnsureSuccessStatusCode();
			using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
			var root = json.RootElement;
			var items = PersonNameSearchSpec._Items(root);
			items.Should().HaveCountLessThanOrEqualTo(1);
			seen.AddRange(items.Select(item => item.GetProperty("email").GetString() ?? ""));
			total ??= PersonNameSearchSpec._Total(root);

			if (kind is PeopleListKind.StaffRoleUsers or PeopleListKind.TenantRoleUsers) {
				cursor = (page + 2).ToString(System.Globalization.CultureInfo.InvariantCulture); // pages are 1-based; the first call has none
				continue;
			}

			if (root.GetProperty("nextCursor").ValueKind == JsonValueKind.Null) {
				break;
			}
			cursor = root.GetProperty("nextCursor").GetString();
		}

		seen.Should().BeEquivalentTo(s.NadiaEmails, o => o.WithoutStrictOrdering());
		seen.Should().OnlyHaveUniqueItems();
		if (total is not null) {
			total.Should().Be(2);
		}
	}

	private async Task<List<string>> _SearchAsync(Scenario s, string token, string query) {
		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get, s.UrlFor(query, 50, null), token
		);
		response.EnsureSuccessStatusCode();
		using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		return [.. PersonNameSearchSpec._Items(json.RootElement)
			.Select(item => item.GetProperty("email").GetString() ?? "")];
	}

	private static List<JsonElement> _Items(JsonElement root) {
		var array = root.TryGetProperty("data", out var data) ? data : root.GetProperty("users");
		return [.. array.EnumerateArray()];
	}

	private static int? _Total(JsonElement root) {
		foreach (var name in new[] { "totalCount", "count", "total" }) {
			if (root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number) {
				return value.GetInt32();
			}
		}
		return null;
	}

	// ---------------------------------------------------------------------------------------
	// Seeding
	// ---------------------------------------------------------------------------------------

	private async Task<Scenario> _SeedAsync(PeopleListKind kind) {
		var marker = Guid.NewGuid().ToString("N")[..8];
		var people = new[] {
			(Email: $"nadia-a-{marker}@example.com", First: "Nadia", Last: $"Rivière{marker}"),
			(Email: $"nadia-b-{marker}@example.com", First: "Nadia", Last: $"Rivière{marker}"),
			(Email: $"karim-{marker}@example.com", First: "Karim", Last: $"Rivière{marker}"),
		};
		var nadias = new List<string> { people[0].Email, people[1].Email };
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		if (kind is PeopleListKind.StaffUsers or PeopleListKind.StaffRoleUsers) {
			var accountIds = new List<Guid>();
			foreach (var person in people) {
				var userId = await StaffUserTestHelper.SeedStaffUserAsync(
					this._Fixture, person.Email, person.First, person.Last
				);
				accountIds.Add(await this._GetStaffAccountIdAsync(userId));
			}

			if (kind == PeopleListKind.StaffUsers) {
				return new Scenario(
					marker,
					(q, limit, cursor) => StaffUserTestHelper.GetFindUrl(cursor, limit, q: q),
					nadias
				);
			}

			var roleId = await this._CreateRoleAsync(Role.CreateStaffRole(
				"Search Staff " + marker, "Name search spec"
			), accountIds);
			return new Scenario(
				marker,
				(q, limit, page) => PersonNameSearchSpec._RoleUsersUrl(
					PathUtils.Join(Routes.Staff.Root, Routes.Roles.ForStaff.Root, Routes.Roles.ForStaff.Users.FindFn(roleId.ToString())),
					q, limit, page
				),
				nadias
			);
		}

		var tenantId = await TenantTestHelper.GetTenantIdByNameAsync(
			this._Http, token, SeedConstants.Tenants.AcmeName
		);
		var memberIds = new List<Guid>();
		foreach (var person in people) {
			memberIds.Add(await this._CreateTenantMemberAsync(tenantId, person.Email, person.First, person.Last));
		}

		if (kind == PeopleListKind.TenantUsers) {
			return new Scenario(
				marker,
				(q, limit, cursor) => TenantUserTestHelper.GetFindUrl(tenantId, cursor: cursor, limit: limit, search: q),
				nadias
			);
		}

		var tenantRoleId = await this._CreateRoleAsync(Role.CreateTenantRole(
			tenantId, "Search Tenant " + marker, "Name search spec"
		), memberIds);
		return new Scenario(
			marker,
			(q, limit, page) => PersonNameSearchSpec._RoleUsersUrl(
				PathUtils.Join(
					Routes.Staff.Root,
					Routes.Roles.ForTenantAsStaff.RootFn(tenantId.ToString()),
					Routes.Roles.ForTenantAsStaff.Users.FindFn(tenantRoleId.ToString())
				),
				q, limit, page
			),
			nadias
		);
	}

	private static string _RoleUsersUrl(string path, string q, int? limit, string? page) {
		var url = $"{path}?q={Uri.EscapeDataString(q)}&limit={limit ?? 50}";
		return page is null ? url : $"{url}&page={page}";
	}

	private async Task<Guid> _GetStaffAccountIdAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await (
			from account in db.Context.UserAccount
			where account.UserId == userId && account.Scope == AccountScope.Staff && !account.IsDeleted
			select account.GetRequiredId()
		).FirstAsync();
	}

	private async Task<Guid> _CreateRoleAsync(Role role, List<Guid> accountIds) {
		await using var db = this._Fixture.OpenDb();
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		foreach (var accountId in accountIds) {
			_ = db.Context.UserAccountRole.Add(new UserAccountRole {
				UserAccountId = accountId,
				RoleId = role.GetRequiredId(),
			});
		}
		_ = await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<Guid> _CreateTenantMemberAsync(
		Guid tenantId, string email, string first, string last
	) {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = email,
			Password = "hash",
			FirstName = first,
			LastName = last,
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();

		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		return account.GetRequiredId();
	}
}
