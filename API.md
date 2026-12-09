# API Reference

APIs used by the k6 load tests. This is an index only. For request and response schemas, see the official API spec.

- **Base URL:** set via `BASE_URL` in `.env` (currently the QA environment)
- **Auth:** all endpoints except login need `Authorization: Bearer <accessToken>`, which comes from the login response
- **Organization context:** organization-level endpoints also need the header `x-organization-id: <organization publicId>` (see below)
- **Secrets:** credentials live only in `.env`, which is git-ignored. Never put credentials, tokens or real user data in this file or in test scripts.

## Organization context (`x-organization-id`)

The login token never carries an organization: its `organizationId` claim is always `null`, in the web app too. Instead, the admin web app sends the selected organization on every organization-level request as:

```
x-organization-id: <organization publicId>
```

Without this header, those endpoints return `403 ERR-UMR-001` ("You do not have permission to perform this action") or `400 ERR-LL-016` ("Choose an organization to work in…").

The tests send it from `ORGANIZATION_ID` (default **OrgFlow9**, `69a3bec5-8ae2-4046-a814-51bbb3f42a19`, see [lib/config.js](lib/config.js)). Platform endpoints (`/organizations…`) are called without it. Each test checks once in `setup()` that the organization exists and is `LIVE`.

## Endpoints

| # | Method | Path | Purpose | Org header | k6 helper | Status |
|---|--------|------|---------|-----------|-----------|--------|
| 1 | `POST` | `/api/v1/auth/login` | Log in and get an access token | No | `login()` in [lib/auth.js](lib/auth.js) | ✅ Verified |
| 2 | `GET` | `/api/v1/organizations?page={n}&pageSize={n}` | List organizations (paginated) | No | `getOrganizations()` | ✅ Verified (not used by tests now) |
| 3 | `GET` | `/api/v1/users?filter[]=STATUS:ACTIVE&page={n}&pageSize={n}` | List active users (paginated) | **Yes** | `getActiveUsers()` | ✅ Verified |
| 4 | `POST` | `/api/v1/users` | Create a user | **Yes** | `createUser()` | ✅ Verified (201) |
| 5 | `GET` | `/api/v1/learning-library/topics?page={n}&pageSize={n}` | List learning modules (paginated) | **Yes** | `getLearningTopics()` | ✅ Verified |
| 6 | `POST` | `/api/v1/organizations` | Create an organization | No | `createOrganization()` | ✅ Verified (201) (not used by tests now) |
| 7 | `GET` | `/api/v1/hierarchy-nodes[?parentPublicId={id}]` | List hierarchy nodes (source of `nodePublicId`) | **Yes** | `getHierarchyNodes()` | ✅ Verified |
| 8 | `GET` | `/api/v1/organizations/{publicId}` | Get one organization's details | No | `getOrganization()`, `requireLiveOrganization()` | ✅ Verified |

Helpers are in [lib/api.js](lib/api.js) unless noted.

## Notes

### 1. Login
- Body contains `usernameOrEmail` and `password`, read from `LOGIN_USERNAME` / `LOGIN_PASSWORD`.
- Returns `accessToken`, `refreshToken`, `mustChangePassword`. The access token is valid for about 15 minutes.
- Each virtual user logs in once and reuses the token. On a 401, the helper logs in again once.
- A 401/403 at login stops the whole test so the account doesn't get locked out.

### 2. List organizations
- Response: `{ total, items[], page, pageSize }`.

### 3. List users (filters, search, paging)
- Response: `{ rows[], page, pageSize, totalPages, footerCount: { shown, matching }, scopeCount: { inScope, organizationTotal }, hierarchyColumns[] }`. Note `rows`, not `items`. `footerCount.matching` is the total number of matching users.
- Each row has `publicId`, `username`, `employeeId`, `fullName`, `email`, `jobTitle`, `status`, `roles[]`, and `hierarchyCells` (keyed by level: `"1"` region, `"2"` location, `"3"`, `"4"`).
- **Filters:** `filter[]=COLUMN:value`, URL-encoded. Columns: `STATUS`, `ROLES`, `REGION`, `LOCATION`, `LEVEL_3`, `LEVEL_4`, `EMPLOYEE` (full name), `EMPLOYEE_ID`. The values for each come from `GET /users/filter-values?column=COLUMN` → `[{ label, value }]`.
  - Filters on different columns are combined with **AND**.
  - There is no OR: two values for the same column (repeated or comma-separated) return 0 rows.
  - ⚠️ An **unknown column is silently ignored** (returns all users) instead of a 400.
- **Search:** `search=text`, case-insensitive, matches employee ID, username, name and email (partial matches work).
- **Paging:** `page` starts at 1 (`page=0` → 400). A page after the last returns 0 rows. ⚠️ `pageSize` above 100 is **silently capped at 100**.
- **Sorting:** not supported. `sort`, `sortBy`, `orderBy` are rejected with 400 (unknown query parameters are rejected in general).
- Tested by [tests/users-list.js](tests/users-list.js).

### 4. Create user
- The web app sends `employeeId`, `nodePublicId`, optional `teamLeaderPublicId`, and `fields` (`username`, `firstName`, `lastName`, `startDate`, `isTeamLeader`, `jobTitle`). The spec also allows `email`, `phoneNumber`, `language`, `endDate`, `department`, `shift`, `customAttribute1/2` and `grantRoles`.
- `nodePublicId` is a **hierarchy node** ID (from endpoint 7), not the organization ID.
- Dates (`startDate`, `endDate`) use `MM-DD-YYYY`.
- Each `grantRoles` entry has `roleName` (for example `"Node Admin"`), plus optional `nodePublicId` and `scopeRefs[]` to scope the role.
- Returns `201` with `{ publicId }`.
- **Writes real data.** Each call needs a unique username and employee ID. Test users are named `lt<runId><NNN>` / employee ID `LT<runId><NNN>`, and are sent without email or phone.
- Avoid granting high-privilege roles (for example `ENTERPRISE_ADMIN`) to load-test users unless the test specifically needs it.

### 5. List learning topics
- Response: `{ items[], page, pageSize, total }`. Each item has `publicId`, `name`, `itemCount`, `category`, `author`, `contentTypes[]`, `levels[]`, `languageCount`.

### 6. Create organization
- Body has the organization name, a unique `domainName`, address fields, and main/primary/secondary contact fields. See the API spec for details.
- Returns `201` with `publicId`, `name`, `domainName`, `status`, `version`, `createdAt`.
- New organizations are not `LIVE`, and users can only be added to a LIVE organization, so the tests use an existing organization instead.

### 7. List hierarchy nodes
- Without parameters: the top-level nodes, as a plain array of `{ publicId, name, level }`.
- With `?parentPublicId={id}`: that node's children, each also with `parentPublicId`.
- For OrgFlow9 the top level is regions (e.g. "Asia Pacific"), with sites (e.g. "Busan Plant") below them.

### 8. Get organization
- Returns the same fields as the create body, plus `publicId`, `status`, `version`, `createdAt`.
- The browser adds `?previousOrganizationId=...`. This does not select an organization; the `x-organization-id` header does.

## Open questions

- **Role for test users:** which `roleName` should load-test users get? The test currently sends no roles unless `USER_ROLE` is set.
- **Cleanup:** is there a delete or deactivate endpoint for organizations and users? Test users (`lt…`) and earlier test organizations (`lt-mxdkiinmjh`, `lt-mxebn08pna`) need removing.

## Error format

Errors return `{ "code": "ERR-...", "message": "..." }`. The k6 helpers log the code and message when a check fails.
