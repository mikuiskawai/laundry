// utils/store.js
const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'user.json');
// 학년별 기본 제출 요일/시간 (없을 때 fallback용)
const DEFAULT_GRADE_LAUNDRY_SCHEDULE = {
  "1": { weekday: 7, hour: 18, minute: 30 }, // 1학년: 일요일 18:30
  "2": { weekday: 3, hour: 18, minute: 30 }, // 2학년: 수요일 18:30
  "3": { weekday: 6, hour: 18, minute: 30 }, // 3학년: 토요일 18:30
};

const DEFAULT_DATA = {
  users: [],
  sessions: [],
  // 전역 빨래 제출일 (기본값: 수요일 21:00, 옛날 호환용)
  laundrySchedule: {
    weekday: 3,  // 0=일요일, 3=수요일
    hour: 21,
    minute: 0,
  },
  // 🔹 새로 추가: 학년별 개별 날짜 리스트 (타임스탬프 배열)
  gradeLaundrySchedule: {
    "1": [],
    "2": [],
    "3": [],
  },
};

// ---------- 파일 IO 기본 ----------
async function ensureFile() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch (_) {
    await writeJsonAtomic(DEFAULT_DATA);
  }
}

async function readJson() {
  await ensureFile();
  const buf = await fs.readFile(DATA_FILE);

  const tryDecode = (encoding) => {
    try {
      const raw = buf.toString(encoding);
      const cleaned = raw
        .replace(/^\uFEFF/, '')
        .replace(/\u0000/g, '')
        .trim();
      return JSON.parse(cleaned);
    } catch (e) {
      return null;
    }
  };

  let parsed = tryDecode('utf8');
  if (!parsed) parsed = tryDecode('utf16le');
  if (!parsed) {
    const raw = buf.toString();
    try {
      parsed = JSON.parse(
        raw.replace(/^\uFEFF/, '').replace(/\u0000/g, '').trim()
      );
    } catch (_) {
      /* ignore */
    }
  }

  if (!parsed) {
    throw new Error(
      'user.json이 손상되었거나 잘못된 인코딩입니다. UTF-8로 저장해 주세요.'
    );
  }

  return normalizeData(parsed);
}

async function writeJsonAtomic(data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  const text = JSON.stringify(normalizeData(data), null, 2);
  await fs.writeFile(tmp, text, 'utf-8');
  await fs.rename(tmp, DATA_FILE);
}

function normalizeData(data) {
  const users = Array.isArray(data?.users)
    ? data.users
        .map((u) => ({
          studentId: String(u.studentId ?? '').trim(),
          passwordHash: String(u.passwordHash ?? ''),
          createdAt: u.createdAt || new Date().toISOString(),
        }))
        .filter((u) => u.studentId && u.passwordHash)
    : [];

  const sessions = Array.isArray(data?.sessions)
    ? data.sessions
        .map((s) => ({
          studentId: String(s.studentId ?? '').trim(),
          loggedInAt: s.loggedInAt || new Date().toISOString(),
          sessionId: s.sessionId || randomId(),
        }))
        .filter((s) => s.studentId)
    : [];

  // 🔹 laundrySchedule 정규화 (옛날 전역 설정)
  const rawLs = data?.laundrySchedule || {};
  const toIntOrDefault = (v, def) =>
    Number.isInteger(v) ? v : def;

  const laundrySchedule = {
    weekday: toIntOrDefault(rawLs.weekday, DEFAULT_DATA.laundrySchedule.weekday),
    hour: toIntOrDefault(rawLs.hour, DEFAULT_DATA.laundrySchedule.hour),
    minute: toIntOrDefault(rawLs.minute, DEFAULT_DATA.laundrySchedule.minute),
  };

  // 🔹 새로 추가: 학년별 날짜 리스트 정규화
  const rawGradeLs = data?.gradeLaundrySchedule || {};
  const normalizeGradeList = (g) => {
    const arr = Array.isArray(rawGradeLs[g]) ? rawGradeLs[g] : [];
    return arr
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
  };

  const gradeLaundrySchedule = {
    "1": normalizeGradeList("1"),
    "2": normalizeGradeList("2"),
    "3": normalizeGradeList("3"),
  };

  // 키 중복 제거 (마지막 wins)
  const uniqBy = (arr, key) =>
    Array.from(new Map(arr.map((x) => [x[key], x])).values());

  return {
    users: uniqBy(users, 'studentId'),
    sessions: uniqBy(sessions, 'sessionId'),
    laundrySchedule,
    gradeLaundrySchedule,
  };
}

// ---------- 유틸 ----------
function randomId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : 'session-' + Math.random().toString(36).slice(2, 10);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(String(password), salt, 64);
  return `s1$${salt}$${key.toString('hex')}`;
}

function verifyPassword(storedHash, candidate) {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length === 3 && parts[0] === 's1') {
    const [, salt, hex] = parts;
    const key = crypto
      .scryptSync(String(candidate), salt, 64)
      .toString('hex');
    return crypto.timingSafeEqual(
      Buffer.from(hex, 'hex'),
      Buffer.from(key, 'hex')
    );
  }
  return false;
}

// ---------- 외부에 노출할 기본 함수들 ----------
async function getData() {
  return await readJson();
}

async function setData(data) {
  await writeJsonAtomic(data);
  return await readJson();
}

async function findUser(studentId) {
  const data = await readJson();
  return (
    data.users.find((u) => u.studentId === String(studentId)) || null
  );
}

async function addUser(studentId, password) {
  const data = await readJson();
  if (data.users.some((u) => u.studentId === studentId)) {
    const err = new Error('user_exists');
    err.code = 'user_exists';
    throw err;
  }
  data.users.push({
    studentId,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  });
  await writeJsonAtomic(data);
  return true;
}

async function createSession(studentId) {
  const data = await readJson();
  const session = {
    studentId,
    loggedInAt: new Date().toISOString(),
    sessionId: randomId(),
  };
  data.sessions.push(session);
  await writeJsonAtomic(data);
  return session;
}

async function removeSession(sessionId) {
  const data = await readJson();
  const next = {
    ...data,
    sessions: data.sessions.filter((s) => s.sessionId !== sessionId),
  };
  await writeJsonAtomic(next);
}

// 🔹 user.json import/merge
async function importMerge(payload) {
  const incoming = normalizeData(payload || {});
  const current = await readJson();

  const mergeByKey = (a1, a2, key) => {
    const m = new Map();
    a1.forEach((x) => m.set(x[key], x));
    a2.forEach((x) => m.set(x[key], x));
    return Array.from(m.values());
  };

  const mergeArray = (a = [], b = []) => {
    return Array.from(
      new Set(
        [...a, ...b].map((v) => Number(v)).filter((n) => Number.isFinite(n))
      )
    ).sort((x, y) => x - y);
  };

  const merged = {
    users: mergeByKey(incoming.users, current.users, 'studentId'),
    sessions: mergeByKey(incoming.sessions, current.sessions, 'sessionId'),
    // 전역 설정은 현재 파일 것을 우선
    laundrySchedule:
      current.laundrySchedule ||
      incoming.laundrySchedule ||
      DEFAULT_DATA.laundrySchedule,
    // 🔹 학년별 날짜 리스트는 합집합으로 병합
    gradeLaundrySchedule: {
      "1": mergeArray(
        incoming.gradeLaundrySchedule?.["1"],
        current.gradeLaundrySchedule?.["1"]
      ),
      "2": mergeArray(
        incoming.gradeLaundrySchedule?.["2"],
        current.gradeLaundrySchedule?.["2"]
      ),
      "3": mergeArray(
        incoming.gradeLaundrySchedule?.["3"],
        current.gradeLaundrySchedule?.["3"]
      ),
    },
  };

  await writeJsonAtomic(merged);
  return merged;
}

// 🔹 전역 빨래 제출일 getter / setter (옛날 주간 스케줄용)
async function getLaundrySchedule() {
  const data = await readJson();
  return data.laundrySchedule;
}

async function updateLaundrySchedule(newSchedule) {
  const data = await readJson();
  const ls = data.laundrySchedule || DEFAULT_DATA.laundrySchedule;

  const weekday = Number(newSchedule.weekday);
  const hour = Number(newSchedule.hour);
  const minute = Number(newSchedule.minute);

  const safe = (cond, v, def) => (cond ? v : def);

  const updated = {
    weekday: safe(
      Number.isInteger(weekday) && weekday >= 0 && weekday <= 6,
      weekday,
      ls.weekday
    ),
    hour: safe(
      Number.isInteger(hour) && hour >= 0 && hour <= 23,
      hour,
      ls.hour
    ),
    minute: safe(
      Number.isInteger(minute) && minute >= 0 && minute <= 59,
      minute,
      ls.minute
    ),
  };

  data.laundrySchedule = updated;
  await writeJsonAtomic(data);
  return updated;
}

// 🔹 새로 추가: 학년별 개별 날짜 리스트용 함수들

// 전체 { "1": [...], "2": [...], "3": [...] } 반환
async function getGradeLaundrySchedule() {
  const data = await readJson();
  return data.gradeLaundrySchedule || DEFAULT_DATA.gradeLaundrySchedule;
}

// 특정 학년의 날짜 배열만 반환
async function getGradeLaundryDates(grade) {
  const g = String(grade);
  const data = await readJson();
  const all = data.gradeLaundrySchedule || DEFAULT_DATA.gradeLaundrySchedule;
  const arr = Array.isArray(all[g]) ? all[g] : [];
  return arr
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
}

// 특정 학년에 날짜 하나 추가
async function addGradeLaundryDate(grade, timestamp) {
  const g = String(grade);
  if (!['1', '2', '3'].includes(g)) {
    const err = new Error('invalid_grade');
    err.code = 'invalid_grade';
    throw err;
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    const err = new Error('invalid_timestamp');
    err.code = 'invalid_timestamp';
    throw err;
  }

  const data = await readJson();
  const all = data.gradeLaundrySchedule || { ...DEFAULT_DATA.gradeLaundrySchedule };
  const list = Array.isArray(all[g]) ? all[g].map(Number) : [];

  if (!list.includes(ts)) {
    list.push(ts);
  }

  all[g] = list
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  data.gradeLaundrySchedule = all;
  await writeJsonAtomic(data);
  return all[g];
}

// 특정 학년에서 날짜 하나 제거
async function removeGradeLaundryDate(grade, timestamp) {
  const g = String(grade);
  if (!['1', '2', '3'].includes(g)) {
    const err = new Error('invalid_grade');
    err.code = 'invalid_grade';
    throw err;
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    const err = new Error('invalid_timestamp');
    err.code = 'invalid_timestamp';
    throw err;
  }

  const data = await readJson();
  const all = data.gradeLaundrySchedule || { ...DEFAULT_DATA.gradeLaundrySchedule };
  let list = Array.isArray(all[g]) ? all[g].map(Number) : [];

  list = list
    .filter((n) => Number.isFinite(n) && n !== ts)
    .sort((a, b) => a - b);

  all[g] = list;
  data.gradeLaundrySchedule = all;
  await writeJsonAtomic(data);
  return all[g];
}

// ====== Push Notification 구독 정보 저장용 코드 ======

// 구독 정보를 따로 저장할 파일 (프로젝트 루트에 push-store.json 생성됨)
const PUSH_STORE_FILE = path.join(__dirname, '..', 'push-store.json');

// push-store.json 읽기
async function readPushStore() {
  try {
    const raw = await fs.readFile(PUSH_STORE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (e) {
    // 파일이 없거나 깨졌으면 빈 객체로 시작
    return {};
  }
}

// push-store.json 쓰기
async function writePushStore(data) {
  await fs.writeFile(
    PUSH_STORE_FILE,
    JSON.stringify(data, null, 2),
    'utf-8'
  );
}

// 서버에서 사용하는: 최신 구독 정보 가져오기
async function getSubscription() {
  const data = await readPushStore();
  return data.subscription || null;
}

// 서버에서 사용하는: 구독 정보 저장하기
async function saveSubscription(subscription) {
  const data = await readPushStore();
  data.subscription = subscription;
  await writePushStore(data);
}

module.exports = {
  getData,
  setData,
  findUser,
  addUser,
  verifyPassword,
  createSession,
  removeSession,
  importMerge,
  getLaundrySchedule,
  updateLaundrySchedule,
  // 🔹 학년별 날짜 리스트용 새 함수들
  getGradeLaundrySchedule,
  getGradeLaundryDates,
  addGradeLaundryDate,
  removeGradeLaundryDate,
  getSubscription,
  saveSubscription,
};
