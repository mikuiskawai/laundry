// routes/admin.js
const express = require('express');
const router = express.Router();
const store = require('../utils/store');

// ====== 공통: 로그인된 사용자에서 studentId 꺼내기 ======
async function getCurrentStudentId(req) {
  try {
    // 🔥 세션 쿠키 이름을 laundry_session으로統一
    const sessionId = req.cookies?.laundry_session;
    if (!sessionId) return null;

    const data = await store.getData();
    const session = data.sessions.find((s) => s.sessionId === sessionId);
    return session ? session.studentId : null;
  } catch (e) {
    console.error('getCurrentStudentId error:', e);
    return null;
  }
}

// ====== 관리자 체크 (studentId === '3701') ======
async function ensureAdmin(req, res, next) {
  const studentId = await getCurrentStudentId(req);
  if (studentId === '3701') {
    req.adminStudentId = studentId;
    return next();
  }
  return res.status(403).json({ ok: false, error: 'not_admin' });
}

// -------------------------------
// 1) 전역 주간 스케줄 (요일+시간) API
// -------------------------------
router.get('/admin/laundry-schedule', ensureAdmin, async (req, res) => {
  try {
    const sched = await store.getLaundrySchedule();
    return res.json({ ok: true, schedule: sched });
  } catch (e) {
    console.error('/admin/laundry-schedule GET error:', e);
    return res.status(500).json({ ok: false, error: 'get_failed' });
  }
});

router.post('/admin/laundry-schedule', ensureAdmin, async (req, res) => {
  try {
    const { weekday, hour, minute } = req.body || {};
    const updated = await store.updateLaundrySchedule({ weekday, hour, minute });
    return res.json({ ok: true, schedule: updated });
  } catch (e) {
    console.error('/admin/laundry-schedule POST error:', e);
    return res.status(500).json({ ok: false, error: 'update_failed' });
  }
});

// -------------------------------
// 2) 학년별 개별 날짜 리스트 API
// -------------------------------

// 전체 {"1":[...], "2":[...], "3":[...]} 반환
router.get('/admin/grade-laundry', ensureAdmin, async (req, res) => {
  try {
    const all = await store.getGradeLaundrySchedule();
    return res.json({ ok: true, gradeLaundrySchedule: all });
  } catch (e) {
    console.error('/admin/grade-laundry GET error:', e);
    return res.status(500).json({ ok: false, error: 'get_grade_laundry_failed' });
  }
});

// 특정 학년에 날짜 추가
router.post('/admin/grade-laundry/add', ensureAdmin, async (req, res) => {
  try {
    const { grade, timestamp } = req.body || {};
    const list = await store.addGradeLaundryDate(grade, timestamp);
    return res.json({ ok: true, grade, dates: list });
  } catch (e) {
    console.error('/admin/grade-laundry/add error:', e);
    if (e.code === 'invalid_grade' || e.code === 'invalid_timestamp') {
      return res.status(400).json({ ok: false, error: e.code });
    }
    return res.status(500).json({ ok: false, error: 'add_failed' });
  }
});

// 특정 학년에서 날짜 제거
router.post('/admin/grade-laundry/remove', ensureAdmin, async (req, res) => {
  try {
    const { grade, timestamp } = req.body || {};
    const list = await store.removeGradeLaundryDate(grade, timestamp);
    return res.json({ ok: true, grade, dates: list });
  } catch (e) {
    console.error('/admin/grade-laundry/remove error:', e);
    if (e.code === 'invalid_grade' || e.code === 'invalid_timestamp') {
      return res.status(400).json({ ok: false, error: e.code });
    }
    return res.status(500).json({ ok: false, error: 'remove_failed' });
  }
});

module.exports = router;
