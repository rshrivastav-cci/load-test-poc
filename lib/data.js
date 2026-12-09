// Synthetic test data. Everything is clearly fake and traceable:
// - names/IDs carry an "LT" prefix plus a run ID so test records can be found and cleaned up
// - emails use example.com (reserved, never delivers)
// - phone numbers use the 555-01xx fictional range

export function newRunId() {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`.toLowerCase();
}

export function buildOrganization(runId) {
  return {
    name: `LT Load Test Org ${runId}`,
    domainName: `lt-${runId}`,
    streetAddress: '100 Test Street',
    city: 'Testville',
    stateTerritory: 'Nebraska',
    postalCode: '68025',
    countryRegion: 'US',
    contactCountry: 'US',
    contactDialCode: '+1',
    contactNationalNumber: '4025550100',
    primaryContactName: 'LT Primary Contact',
    primaryContactCountry: 'US',
    primaryContactDialCode: '+1',
    primaryContactNationalNumber: '4025550101',
    secondaryContactName: 'LT Secondary Contact',
    secondaryContactCountry: 'US',
    secondaryContactDialCode: '+1',
    secondaryContactNationalNumber: '4025550102',
  };
}

// n: 1-based user number within the run.
// Mirrors the admin web app's create-user request: employeeId, nodePublicId and the required
// fields only. No email or phone, so no invitations or messages are triggered.
// Dates are MM-DD-YYYY. Roles (only if roleName is given) are scoped to the user's node.
export function buildUser(runId, n, nodePublicId, roleName) {
  const id = `${runId}${String(n).padStart(3, '0')}`;
  return {
    employeeId: `LT${id}`,
    nodePublicId,
    fields: {
      username: `lt${id}`,
      firstName: 'LT User',
      lastName: String(n),
      startDate: '12-01-2026',
      isTeamLeader: false,
      jobTitle: 'Load Test User',
    },
    ...(roleName ? { grantRoles: [{ roleName, nodePublicId }] } : {}),
  };
}
