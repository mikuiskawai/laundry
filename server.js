// server.js

require('dotenv').config();

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const webpush = require('web-push');

const authRoutes = require('./routes/auth');
const dataRoutes = require('./routes/data');
const adminRoutes = require('./routes/admin'); 
const store = require('./utils/store');

const app = express();
const PORT = process.env.PORT || 3000;

// ====== VAPID 설정 ======
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;


let pushEnabled = false;

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  console.warn('⚠ VAPID 키가 설정되지 않았습니다. 푸시 알림이 비활성화됩니다. (.env 확인)');
} else {
  try {
    webpush.setVapidDetails(
      'mailto:admin@example.com',
      VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY
    );
    pushEnabled = true;
    console.log('✅ web-push VAPID 설정 완료');
  } catch (e) {
    pushEnabled = false;
    console.error('❌ VAPID 설정 중 에러, 푸시 알림 비활성화:', e.message);
  }
}

// ✅ 푸시 구독 정보를 메모리에 저장 (파일 아님)
let lastSubscription = null;

// ====== 기본 미들웨어 ======
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

// ====== 정적 파일 (public 폴더) ======
app.use(express.static(path.join(__dirname, 'public')));

// ====== 기존 API 라우트 ======
app.use('/api', authRoutes);
app.use('/api', dataRoutes);
app.use('/api', adminRoutes);

// ====== /user.json (기존 호환용) ======
app.get('/user.json', async (req, res) => {
  try {
    const data = await store.getData();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(JSON.stringify(data, null, 2));
  } catch (err) {
    console.error('❌ /user.json 읽기 에러:', err);
    return res.status(500).json({ error: 'failed_to_read_user_json' });
  }
});

// ====== Push 구독 저장 API ======
app.post('/api/push/subscribe', async (req, res) => {
  try {
    if (!pushEnabled) {
      console.warn('⚠ /api/push/subscribe 호출됨 - 하지만 푸시가 설정되지 않음(VAPID 없음)');
    }

    const subscription = req.body;
    console.log('📥 /api/push/subscribe body:', subscription);

    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ ok: false, error: 'invalid_subscription' });
    }

    // 메모리에 저장
    lastSubscription = subscription;
    console.log('✅ 구독 정보 저장 완료 (메모리)');

    return res.status(201).json({ ok: true });
  } catch (e) {
    console.error('❌ saveSubscription error:', e);
    return res.status(500).json({ ok: false, error: 'failed_to_save_subscription' });
  }
});
// ====== 빨래 제출일 조회 (전체 사용자 공용) ======
app.get('/api/laundry/schedule', async (_req, res) => {
  try {
    // utils/store.js 에 있는 getLaundrySchedule 사용
    const schedule = await store.getLaundrySchedule(); // { weekday, hour, minute }
    return res.json({
      ok: true,
      schedule,
    });
  } catch (e) {
    console.error('❌ /api/laundry/schedule error:', e);
    return res.status(500).json({ ok: false, error: 'get_schedule_failed' });
  }
});



// ====== 알림 스케줄 API ======
app.post('/api/push/schedule', async (req, res) => {
  try {
    console.log('📨 /api/push/schedule body:', req.body);

    if (!pushEnabled) {
      console.warn('⚠ 푸시 설정이 안 되어 있어서 알림을 보낼 수 없습니다.');
      return res.status(500).json({
        ok: false,
        error: 'push_not_configured',
      });
    }

    let { timestamp, title, body } = req.body;

    const ts = Number(timestamp);
    if (!ts || !Number.isFinite(ts)) {
      console.warn('⚠ invalid timestamp:', timestamp);
      return res.status(400).json({
        ok: false,
        error: 'invalid_timestamp',
        got: timestamp,
      });
    }

    const subscription = lastSubscription;
    console.log('🔍 subscription in memory:', subscription ? '있음' : '없음');

    if (!subscription) {
      return res.status(400).json({
        ok: false,
        error: 'no_subscription',
      });
    }

    const delay = ts - Date.now();
    console.log('⏱ delay(ms):', delay);

    const payload = JSON.stringify({
      title: title || '세탁 알림',
      body: body || '세탁물 제출 시간입니다.',
    });

    if (delay <= 0) {
      console.log('⚡ 이미 지난 시각 → 즉시 푸시 전송');
      await webpush.sendNotification(subscription, payload);
      return res.json({ ok: true, sentImmediately: true });
    }

    setTimeout(async () => {
      try {
        console.log('🚀 예약된 푸시 전송 시도:', new Date(ts).toISOString());
        await webpush.sendNotification(subscription, payload);
        console.log('✅ 예약 푸시 전송 성공');
      } catch (err) {
        console.error('❌ push send error:', err);
      }
    }, delay);

    return res.json({
      ok: true,
      scheduled: true,
      fireAt: new Date(ts).toISOString(),
    });
  } catch (e) {
    console.error('❌ schedule error:', e);
    return res.status(500).json({
      ok: false,
      error: 'schedule_failed',
      detail: e.message,
    });
  }
});

// ====== 기본 라우팅 ======
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// ====== 서버 시작 ======
app.listen(PORT, () => {
  console.log(`✅ LaundryApp server listening on http://localhost:${PORT}`);
});
