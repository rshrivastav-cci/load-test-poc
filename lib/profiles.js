// Load shapes (VUs, durations) and think time for smoke/load/stress/spike/soak,
// read from load-profiles.json in the project root.
//
// Use a different file with:  ./run.sh load -e PROFILE_FILE=profiles/peak.json
// (relative paths are from the project root).
//
// Each profile has EITHER
//   "vus" + "duration"                     constant number of users, e.g. { "vus": 5, "duration": "2m" }
//   "stages": [{ "duration", "target" }]   ramping shape; target = VUs at the end of the stage
// and optionally its own "thinkTimeSeconds": { "min", "max" } overriding the top-level one.

const FILE = __ENV.PROFILE_FILE || 'load-profiles.json';
const DURATION_RE = /^(\d+(\.\d+)?(ms|s|m|h))+$/; // k6 duration: 30s, 2m, 1h30m, 500ms

// open() resolves relative paths from this file (lib/), so anchor them to the project root.
const resolvePath = (p) => (p.startsWith('/') ? p : `../${p}`);

function fail(msg) {
  throw new Error(`${FILE}: ${msg}`);
}

function readFile() {
  let text;
  try {
    text = open(resolvePath(FILE));
  } catch (e) {
    fail(`cannot read file (${e.message || e})`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    fail(`invalid JSON (${e.message || e})`);
  }
}

const isInt = (v, min) => Number.isInteger(v) && v >= min;
const isDuration = (v) => typeof v === 'string' && DURATION_RE.test(v);

function validateThinkTime(t, where) {
  if (t === undefined) return;
  if (!t || typeof t !== 'object') fail(`${where} must be an object like { "min": 1, "max": 3 }`);
  if (typeof t.min !== 'number' || t.min < 0) fail(`${where}.min must be a number >= 0`);
  if (typeof t.max !== 'number' || t.max < t.min) fail(`${where}.max must be a number >= min`);
}

function validateProfile(name, p) {
  const where = `profiles.${name}`;
  if (!p || typeof p !== 'object') fail(`${where} must be an object`);
  const hasStages = p.stages !== undefined;
  const hasConstant = p.vus !== undefined || p.duration !== undefined;
  if (hasStages === hasConstant) fail(`${where} needs either "stages" or "vus" + "duration" (not both)`);

  if (hasStages) {
    if (!Array.isArray(p.stages) || !p.stages.length) fail(`${where}.stages must be a non-empty array`);
    p.stages.forEach((s, i) => {
      if (!s || !isDuration(s.duration)) fail(`${where}.stages[${i}].duration must be a k6 duration like "30s", "2m" or "1h30m"`);
      if (!isInt(s.target, 0)) fail(`${where}.stages[${i}].target must be a whole number of VUs >= 0`);
    });
    if (!p.stages.some((s) => s.target > 0)) fail(`${where}.stages never go above 0 VUs`);
  } else {
    if (!isInt(p.vus, 1)) fail(`${where}.vus must be a whole number >= 1`);
    if (!isDuration(p.duration)) fail(`${where}.duration must be a k6 duration like "30s", "2m" or "1h30m"`);
  }
  validateThinkTime(p.thinkTimeSeconds, `${where}.thinkTimeSeconds`);
}

const config = readFile();
if (!config || typeof config.profiles !== 'object') fail('missing "profiles" object');
validateThinkTime(config.thinkTimeSeconds, 'thinkTimeSeconds');

// TARGET_VUS / SOAK_DURATION used to control the load shape; say so instead of silently ignoring
// them. Call from setup() (runs once), not at module level (which runs once per VU).
export function warnObsoleteEnv() {
  for (const v of ['TARGET_VUS', 'SOAK_DURATION']) {
    if (__ENV[v]) console.warn(`${v} is no longer used; set VUs and durations in ${FILE} instead.`);
  }
}

// Settings for tests/users-list.js, from the "usersList" section:
//   vus          concurrent virtual users
//   callsPerCase API calls per test case (total calls = callsPerCase x number of cases)
//   pageSize     rows per page, 1–100 (the API silently caps it at 100)
//   maxDuration  safety limit for the whole run
//   thinkTimeSeconds  pause after each call (default 0: as fast as possible)
export function loadUsersListSettings() {
  const s = config.usersList;
  const where = 'usersList';
  if (!s || typeof s !== 'object') fail(`missing "${where}" section`);
  if (!isInt(s.vus, 1)) fail(`${where}.vus must be a whole number >= 1`);
  if (!isInt(s.callsPerCase, 1)) fail(`${where}.callsPerCase must be a whole number >= 1`);
  if (s.pageSize !== undefined && !(isInt(s.pageSize, 1) && s.pageSize <= 100)) fail(`${where}.pageSize must be a whole number from 1 to 100`);
  if (s.maxDuration !== undefined && !isDuration(s.maxDuration)) fail(`${where}.maxDuration must be a k6 duration like "10m"`);
  validateThinkTime(s.thinkTimeSeconds, `${where}.thinkTimeSeconds`);
  return {
    name: where,
    file: FILE,
    description: s.description || '',
    vus: s.vus,
    callsPerCase: s.callsPerCase,
    pageSize: s.pageSize || 25,
    maxDuration: s.maxDuration || '10m',
    thinkTime: s.thinkTimeSeconds || { min: 0, max: 0 },
  };
}

// Returns { name, file, description, shape, thinkTime } for a profile.
// shape is the k6 options fragment ({ stages } or { vus, duration }).
export function loadProfile(name) {
  const p = config.profiles[name];
  if (!p) fail(`no profile named "${name}" (available: ${Object.keys(config.profiles).join(', ')})`);
  validateProfile(name, p);
  return {
    name,
    file: FILE,
    description: p.description || '',
    shape: p.stages ? { stages: p.stages.map((s) => ({ duration: s.duration, target: s.target })) } : { vus: p.vus, duration: p.duration },
    thinkTime: p.thinkTimeSeconds || config.thinkTimeSeconds || { min: 1, max: 3 },
  };
}
