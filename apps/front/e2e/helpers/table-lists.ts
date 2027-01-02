/**
 * One wire row per list, made from the API's own schema (`apps/api/openapi.json`),
 * so a mocked list renders the real cells. `tableList` repeats it with distinct ids.
 */
const ROW_TEMPLATES = {
	users: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","userAccountId":"01900000-0000-7000-8000-455191957504","email":"personne0@example.com","lastName":"Camille Dupont","firstName":"Camille Dupont","avatarUrl":"https://example.com/x","status":"Active","isFullAccess":true,"canBeChanged":true,"canBeEdited":true,"roles":["Exemple","Exemple"],"roleItems":[{"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont","isDefault":true,"isFullAccess":true},{"id":"01900001-0000-7000-8000-000000010082","name":"Jean Martin","isDefault":true,"isFullAccess":true}]}',
	) as Record<string, unknown>,
	invitations: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","email":"personne0@example.com","scope":"Exemple","roleName":"Camille Dupont","roles":[{"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont","isFullAccess":true,"isDefault":true},{"id":"01900001-0000-7000-8000-000000010082","name":"Jean Martin","isFullAccess":true,"isDefault":true}],"status":"Pending","expiresAt":"2027-01-01T01:02:34.659Z","acceptedAt":"2027-01-01T01:02:34.659Z","createdAt":"2027-01-01T01:02:34.659Z","invitedByName":"Camille Dupont","canRevoke":true,"canSend":true}',
	) as Record<string, unknown>,
	roles: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont","description":"Exemple","icon":"Exemple","tone":"Exemple","isDefault":true,"isFullAccess":true,"userAccountCount":1,"permissionsCount":1,"createdAt":"2027-01-01T01:02:34.659Z","updatedAt":"2027-01-01T01:02:34.659Z"}',
	) as Record<string, unknown>,
	activity: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","userId":"01900000-0000-7000-8000-009671462157","userName":"Camille Dupont","userEmail":"personne0@example.com","action":"Exemple","targetId":"01900000-0000-7000-8000-251150324627","ipAddress":"Exemple","createdAt":"2027-01-01T01:02:34.659Z"}',
	) as Record<string, unknown>,
	orgs: JSON.parse(
		'{"tenantId":"01900000-0000-7000-8000-254580549740","tenantName":"Camille Dupont","tenantLogoUrl":"https://example.com/x","isFullAccess":true,"canBeChanged":true,"status":"Active","createdAt":"2027-01-01T01:02:34.659Z","updatedAt":"2027-01-01T01:02:34.659Z"}',
	) as Record<string, unknown>,
	roleMembers: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","userId":"01900000-0000-7000-8000-009671462157","email":"personne0@example.com","lastName":"Camille Dupont","firstName":"Camille Dupont","avatarUrl":"https://example.com/x","status":"Active","isFullAccess":true,"otherRoles":[{"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont"},{"id":"01900001-0000-7000-8000-000000010082","name":"Jean Martin"}],"joinedAt":"2027-01-01T01:02:34.659Z"}',
	) as Record<string, unknown>,
	drafts: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","projectId":"01900000-0000-7000-8000-839233264109","status":"Exemple","bodyPreview":"Exemple","createdByUserId":"01900000-0000-7000-8000-600005816320","createdAt":"2027-01-01T01:02:34.659Z","updatedAt":"2027-01-01T01:02:34.659Z","image":{"id":"01900000-0000-7000-8000-000000010082","position":1,"url":"https://example.com/x","altText":"Exemple","widthPx":1,"heightPx":1},"images":[{"id":"01900000-0000-7000-8000-000000010082","position":1,"url":"https://example.com/x","altText":"Exemple","widthPx":1,"heightPx":1},{"id":"01900001-0000-7000-8000-000000010082","position":2,"url":"https://example.com/x","altText":"Exemple","widthPx":2,"heightPx":2}]}',
	) as Record<string, unknown>,
	history: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","postId":"01900000-0000-7000-8000-009525041314","postExcerpt":"Exemple","status":"Exemple","socialAccountId":"01900000-0000-7000-8000-665808539648","accountLabel":"Exemple","accountProvider":"Exemple","externalUrl":"https://example.com/x","lastError":"Exemple","updatedAt":"2027-01-01T01:02:34.660Z","failureCategory":"Exemple","failureReason":"Exemple","failureSegment":1,"failureSegmentTotal":1,"failureImage":1,"attempts":1,"accountUsable":true,"superseded":true,"segmentsPublished":1,"segmentsTotal":1,"customized":true,"publishedCount":1,"destinationCount":1,"postStatus":"scheduled"}',
	) as Record<string, unknown>,
	queue: JSON.parse(
		'{"publicationId":"01900000-0000-7000-8000-081446637568","postId":"01900000-0000-7000-8000-009525041314","postBodyPreview":"Exemple","postStatus":"scheduled","publishedCount":1,"destinationCount":1,"superseded":true,"customized":true,"socialAccountId":"01900000-0000-7000-8000-665808539648","accountDisplayHandle":"Exemple","accountProvider":"Exemple","scheduledAtUtc":"2027-01-01T01:02:34.660Z","scheduledAtLocal":"2027-01-02T02:02:34","timeZone":"Indian/Antananarivo","status":"Exemple","lastError":"Exemple","failureCategory":"Exemple","failureReason":"Exemple","failureSegment":1,"failureSegmentTotal":1,"failureImage":1}',
	) as Record<string, unknown>,
	members: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","userAccountId":"01900000-0000-7000-8000-455191957504","email":"personne0@example.com","lastName":"Camille Dupont","firstName":"Camille Dupont","avatarUrl":"https://example.com/x","status":"Active","isFullAccess":true,"canBeChanged":true,"canBeEdited":true,"roles":["Exemple","Exemple"],"roleItems":[{"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont","isDefault":true,"isFullAccess":true},{"id":"01900001-0000-7000-8000-000000010082","name":"Jean Martin","isDefault":true,"isFullAccess":true}]}',
	) as Record<string, unknown>,
	memberInvites: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","email":"personne0@example.com","scope":"Exemple","roleName":"Camille Dupont","roles":[{"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont","isFullAccess":true,"isDefault":true},{"id":"01900001-0000-7000-8000-000000010082","name":"Jean Martin","isFullAccess":true,"isDefault":true}],"status":"Pending","expiresAt":"2027-01-01T01:02:34.660Z","acceptedAt":"2027-01-01T01:02:34.660Z","createdAt":"2027-01-01T01:02:34.660Z","invitedByName":"Camille Dupont","canRevoke":true,"canSend":true}',
	) as Record<string, unknown>,
	troles: JSON.parse(
		'{"mayGive":true,"id":"01900000-0000-7000-8000-000000010082","name":"Camille Dupont","description":"Exemple","icon":"Exemple","tone":"Exemple","isDefault":true,"isFullAccess":true,"userAccountCount":1,"permissionsCount":1,"createdAt":"2027-01-01T01:02:34.660Z","updatedAt":"2027-01-01T01:02:34.660Z"}',
	) as Record<string, unknown>,
	integrations: JSON.parse(
		'{"id":"01900000-0000-7000-8000-000000010082","provider":"Exemple","externalAccountId":"Exemple","displayHandle":"Exemple","status":"Exemple","credentialType":"Exemple","lastSuccessAt":"2027-01-01T01:02:34.660Z","lastError":"Exemple","failureReason":"Exemple","projectIds":["01900000-0000-7000-8000-016231187494","01900001-0000-7000-8000-016231187494"],"defaultVisibility":"Exemple","deliveryRoute":"Exemple","aggregatorKind":"Exemple"}',
	) as Record<string, unknown>,
};

/** The property that holds the rows in a list answer (`data`, or `users` for a role's members). */
const ROW_KEYS = {
	users: 'data',
	invitations: 'data',
	roles: 'data',
	activity: 'data',
	orgs: 'data',
	roleMembers: 'users',
	drafts: 'data',
	history: 'data',
	queue: 'data',
	members: 'data',
	memberInvites: 'data',
	troles: 'data',
	integrations: 'data',
};

export type ListKey = keyof typeof ROW_TEMPLATES;

/** A list answer of `count` rows: same template, own id. */
export const tableList = (key: ListKey, count: number) => ({
	[ROW_KEYS[key]]: Array.from({ length: count }, (_, index) => ({
		...ROW_TEMPLATES[key],
		id: `0197b8f0-9999-7ccc-8ccc-${String(index).padStart(12, '0')}`,
	})),
	count,
	nextCursor: null,
});
