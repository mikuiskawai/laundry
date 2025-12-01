// public/sw.js

// 서버에서 푸시를 보내면 여기서 받는다
self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = {};
  }

  const title = data.title || '세탁 알림';
  const body = data.body || '세탁물 제출 시간입니다.';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: 'laundry-reminder',
      renotify: true,
    })
  );
});

// 알림 클릭 시 앱 다시 열기
self.addEventListener('notificationclick', event => {
  event.notification.close();

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientsArr => {
      const url = '/home.html'; // 홈 화면 경로로 바꾸고 싶으면 수정
      const existing = clientsArr.find(c => c.url.includes(url));
      if (existing) {
        return existing.focus();
      }
      return clients.openWindow(url);
    })
  );
});
