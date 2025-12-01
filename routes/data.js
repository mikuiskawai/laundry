const express = require('express');
const store = require('../utils/store');


const router = express.Router();


// 전체 데이터 확인 (미리보기 용)
router.get('/data', async (_req, res) => {
    try {
        const data = await store.getData();
        return res.json(data);
    } catch (err) {
        return res.status(500).json({ error: 'read_failed' });
    }
});


// user.json 다운로드
router.get('/export', async (_req, res) => {
    try {
        const data = await store.getData();
        const text = JSON.stringify(data, null, 2);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="user.json"');
        return res.status(200).send(text);
    } catch (err) {
        return res.status(500).json({ error: 'export_failed' });
    }
});


// user.json 가져와 병합 (import)
router.post('/import', async (req, res) => {
    try {
        const payload = req.body;
        if (typeof payload !== 'object' || payload === null) {
            return res.status(400).json({ error: 'invalid_payload' });
        }
        const merged = await store.importMerge(payload);
        return res.json({ ok: true, merged });
    } catch (err) {
        return res.status(500).json({ error: 'import_failed' });
    }
});


module.exports = router;