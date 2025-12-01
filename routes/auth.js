// routes/auth.js
const express = require('express');
const store = require('../utils/store');

const router = express.Router();

// 회원가입
router.post('/register', async (req, res) => {
  try {
    const { studentId, password } = req.body || {};

    if (!/^\d+$/.test(String(studentId || ''))) {
      return res.status(400).json({ error: 'invalid_student_id' });
    }
    if (String(password || '').length < 4) {
      return res.status(400).json({ error: 'password_too_short' });
    }

    await store.addUser(String(studentId), String(password));
    return res.status(201).json({ ok: true });
  } catch (err) {
    if (err.code === 'user_exists') {
      return res.status(409).json({ error: 'user_exists' });
    }
    console.error(err);
    return res.status(500).json({ error: 'register_failed' });
  }
});

// 로그인
router.post('/login', async (req, res) => {
  try {
    const { studentId, password } = req.body || {};
    if (!studentId || !password) {
      return res.status(400).json({ error: 'missing_credentials' });
    }

    const user = await store.findUser(String(studentId));
    if (!user) return res.status(404).json({ error: 'user_not_found' });

    const ok = store.verifyPassword(user.passwordHash, String(password));
    if (!ok) return res.status(401).json({ error: 'invalid_password' });

    const session = await store.createSession(String(studentId));

    // httpOnly 쿠키로 세션 전달
    res.cookie('laundry_session', session.sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      // secure: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    const isAdmin = session.studentId === '3701';

    return res.json({
      ok: true,
      studentId: session.studentId,
      sessionId: session.sessionId,
      isAdmin,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'login_failed' });
  }
});

// /me
router.get('/me', async (req, res) => {
  try {
    const sid = req.cookies?.laundry_session;
    if (!sid) return res.status(401).json({ authenticated: false });

    const data = await store.getData();
    const session = data.sessions.find((s) => s.sessionId === sid);
    if (!session) return res.status(401).json({ authenticated: false });

    const isAdmin = session.studentId === "3701"; // 🔥 관리자 조건

    return res.json({
      authenticated: true,
      studentId: session.studentId,
      sessionId: session.sessionId,
      isAdmin, // 🔥 추가
    });
  } catch (err) {
    return res.status(500).json({ error: 'me_failed' });
  }
});

// 로그아웃
router.post('/logout', async (req, res) => {
  try {
    const sid = req.cookies?.laundry_session;
    if (sid) {
      await store.removeSession(sid);
      res.clearCookie('laundry_session');
    }
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'logout_failed' });
  }
});

module.exports = router;
