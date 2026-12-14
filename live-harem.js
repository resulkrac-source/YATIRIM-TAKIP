/* live-harem.js v4 — Yatırım Takip Pro canlı veri eklentisi (Harem Altın isimlendirmesiyle)
 * index.html'de ana <script> bloğundan SONRA, </body> öncesine ekle:
 *   <script src="./live-harem.js"></script>
 * Bu dosya, katalogdaki altın kalemlerini Harem'in adlarına çevirir, eksik Harem kalemlerini
 * (Has, Eski Çeyrek/Yarım/Tam/Ata, Ata 5'li, Gremse, 14 Ayar) ekler ve gelen veriyi anahtar
 * koduna VEYA ürün adına göre eşleştirir. Sol alttaki etikete dokunursan eşleşme raporu çıkar.
 */
(function () {
    const CFG = {
        TRUNCGIL_URLS: [
            'https://finans.truncgil.com/v4/today.json',
            'https://finans.truncgil.com/v3/today.json',
            'https://finans.truncgil.com/today.json'
        ],
        SOCKET_URL: 'https://hrmsocketonly.haremaltin.com',
        POLL_MS: 45000,
        DEBUG: true
    };
    const CAT = 'Altın & Kıymetli Maden';

    // ---------- Harem isimlendirmesi: sembol (portföydeki anahtar) -> Harem adı + olası kodlar/adlar ----------
    // Mevcut sembollerin adı DEĞİŞMEZ (kayıtlı işlemlerin bozulmaması için), sadece görünen ad Harem'e çevrilir.
    const RULES = [
        { symbol: 'Gram altın',        label: 'Gram Altın',          keys: ['GAU', 'GRAMALTIN', 'ALTIN', 'GRA'],            names: ['Gram Altın'] },
        { symbol: 'Has altın',         label: 'Has Altın',           keys: ['HAS', 'HASALTIN'],                              names: ['Has Altın'],            like: ['Gram altın', 1] },
        { symbol: '22 Ayar Bilezik',   label: '22 Ayar Bilezik',     keys: ['22B', 'AYAR22', '22AYARBILEZIK'],               names: ['22 Ayar Bilezik'] },
        { symbol: '14 Ayar Bilezik',   label: '14 Ayar Bilezik',     keys: ['14B', 'AYAR14', '14AYARBILEZIK'],               names: ['14 Ayar Bilezik'],      like: ['22 Ayar Bilezik', 0.64] },
        { symbol: 'Çeyrek altın',      label: 'Yeni Çeyrek Altın',   keys: ['CEYREK_YENI', 'CEY', 'CEYREKALTIN'],            names: ['Yeni Çeyrek Altın', 'Çeyrek Altın', 'Yeni Çeyrek'] },
        { symbol: 'Eski çeyrek altın', label: 'Eski Çeyrek Altın',   keys: ['CEYREK_ESKI', 'ECEY'],                          names: ['Eski Çeyrek Altın', 'Eski Çeyrek'], like: ['Çeyrek altın', 1] },
        { symbol: 'Yarım altın',       label: 'Yeni Yarım Altın',    keys: ['YARIM_YENI', 'YAR', 'YARIMALTIN'],              names: ['Yeni Yarım Altın', 'Yarım Altın', 'Yeni Yarım'] },
        { symbol: 'Eski yarım altın',  label: 'Eski Yarım Altın',    keys: ['YARIM_ESKI', 'EYAR'],                           names: ['Eski Yarım Altın', 'Eski Yarım'], like: ['Yarım altın', 1] },
        { symbol: 'Tam altın',         label: 'Yeni Tam Altın',      keys: ['TEK_YENI', 'TAM', 'TAMALTIN'],                  names: ['Yeni Tam Altın', 'Tam Altın', 'Yeni Tam'] },
        { symbol: 'Eski tam altın',    label: 'Eski Tam Altın',      keys: ['TEK_ESKI', 'ETAM'],                             names: ['Eski Tam Altın', 'Eski Tam'], like: ['Tam altın', 1] },
        { symbol: 'Ata altın',         label: 'Yeni Ata Altın',      keys: ['ATA_YENI', 'ATA', 'ATAALTIN'],                  names: ['Yeni Ata Altın', 'Ata Altın', 'Yeni Ata'] },
        { symbol: 'Eski ata altın',    label: 'Eski Ata Altın',      keys: ['ATA_ESKI', 'EATA'],                             names: ['Eski Ata Altın', 'Eski Ata'], like: ['Ata altın', 1] },
        { symbol: 'Ata 5\'li altın',   label: 'Ata 5\'li Altın',     keys: ['ATA5_YENI', 'ATA5', 'BESLIALTIN'],              names: ['Yeni Ata 5\'li', 'Ata 5\'li', 'Beşli Altın'], like: ['Ata altın', 5] },
        { symbol: 'Gremse altın',      label: 'Yeni Gremse Altın',   keys: ['GREMSE_YENI', 'GRE', 'GREMSEALTIN'],            names: ['Yeni Gremse Altın', 'Gremse Altın', 'Yeni Gremse'], like: ['Çeyrek altın', 10] },
        { symbol: 'Eski gremse altın', label: 'Eski Gremse Altın',   keys: ['GREMSE_ESKI', 'EGRE'],                          names: ['Eski Gremse Altın', 'Eski Gremse'], like: ['Çeyrek altın', 10] },
        { symbol: 'Cumhuriyet altını', label: 'Cumhuriyet Altını (Harem listesinde yok)', keys: ['CUMHURIYET', 'CUMHURIYETALTINI'], names: ['Cumhuriyet Altını'] },
        { symbol: 'Gram gümüş',        label: 'Gümüş (TL/gr)',       keys: ['GUMUSTRY', 'GUMUSTL', 'GUMUS'],                 names: ['Gümüş TL', 'Gümüş (TL)', 'Gümüş'], silver: true }
    ];

    // ---------- yardımcılar ----------
    const logs = [];
    const log = (...a) => {
        logs.push(new Date().toTimeString().slice(0, 8) + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
        if (logs.length > 10) logs.shift();
        if (CFG.DEBUG) console.log('[canlı]', ...a);
    };
    const parseNum = (val) => {
        if (typeof val === 'number') return val;
        if (!val) return 0;
        const str = String(val).replace(/[^\d.,-]/g, '').trim();
        if (!str) return 0;
        if (str.includes(',') && str.includes('.')) return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
        if (str.includes(',')) return parseFloat(str.replace(',', '.')) || 0;
        return parseFloat(str) || 0;
    };
    const norm = (s) => String(s).toUpperCase()
        .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C')
        .replace(/[^A-Z0-9]/g, '');
    const getCI = (obj, name) => {
        if (!obj || typeof obj !== 'object') return undefined;
        const n = norm(name);
        const k = Object.keys(obj).find(x => norm(x) === n);
        return k === undefined ? undefined : obj[k];
    };
    const pick = (o, names) => {
        for (const n of names) { const v = getCI(o, n); if (v !== undefined && v !== null && v !== '') return parseNum(v); }
        return 0;
    };

    // ---------- katalogu Harem adlarına çevir (sayfa açılmadan önce çalışır) ----------
    (function patchCatalog() {
        try {
            const list = MARKET_CATALOG[CAT];
            if (!list) return;
            RULES.forEach(r => {
                let it = list.find(i => i.symbol === r.symbol);
                if (!it) {
                    const base = r.like && list.find(i => i.symbol === r.like[0]);
                    const k = r.like ? r.like[1] : 1;
                    it = {
                        symbol: r.symbol, name: r.label,
                        buyPrice: base ? Number((base.buyPrice * k).toFixed(2)) : 0,
                        sellPrice: base ? Number((base.sellPrice * k).toFixed(2)) : 0,
                        price: base ? Number((base.buyPrice * k).toFixed(2)) : 0,
                        change: 0, liveType: 'harem'
                    };
                    list.push(it);
                }
                it.name = r.label;
            });
            const ons = list.find(i => i.symbol === 'Ons altın ($)'); if (ons) ons.name = 'Ons Altın (₺ karşılığı)';
        } catch (e) { console.warn('katalog yaması', e); }
    })();

    // ---------- fiyat uygulama ----------
    function applyQuote(symbol, buy, sell, chg) {
        if (!(buy > 0 && sell > 0)) return false;
        const b = Number(buy.toFixed(2)), s = Number(sell.toFixed(2));
        const item = (MARKET_CATALOG[CAT] || []).find(i => i.symbol === symbol);
        if (item) {
            item.buyPrice = b; item.sellPrice = s;
            item.price = appState.goldValuationMode === 'sell' ? s : b;
            if (chg !== null && !isNaN(chg)) item.change = chg;
        }
        const key = CAT + '::' + symbol;
        appState.marketSpreadPrices[key] = { buyPrice: b, sellPrice: s, source: 'Canlı' };
        if (appState.customPrices[key] !== undefined) {
            appState.customPrices[key] = appState.goldValuationMode === 'sell' ? s : b;
        }
        const tid = symbol === 'Gram altın' ? 'gram' : symbol === 'Gram gümüş' ? 'gumus' : null;
        if (tid) {
            const t = tickerItems.find(x => x.id === tid);
            if (t) { t.price = b; if (chg !== null && !isNaN(chg)) t.change = chg; }
        }
        return true;
    }
    const setFx = (id, v) => { const t = tickerItems.find(x => x.id === id); if (t && v > 0) t.price = Number(v.toFixed(2)); };

    // ---------- ortak eşleştirici (kod VEYA ad ile) ----------
    let lastReport = null;
    function applyRoot(root, src) {
        if (!root || typeof root !== 'object') return 0;
        const ents = Object.entries(root).filter(([k, v]) => v && typeof v === 'object' && !Array.isArray(v));
        const used = new Set(), ok = [], miss = [];

        RULES.forEach(r => {
            let hit = null;
            for (const k of r.keys) { const o = getCI(root, k); if (o && typeof o === 'object') { hit = { o, k: Object.keys(root).find(x => norm(x) === norm(k)) }; break; } }
            if (!hit) {
                const wanted = r.names.map(norm);
                for (const [k, v] of ents) {
                    const nm = getCI(v, 'name') || getCI(v, 'adi') || getCI(v, 'title') || '';
                    if (nm && wanted.includes(norm(nm))) { hit = { o: v, k }; break; }
                }
            }
            if (!hit) { miss.push(r.label); return; }
            let b = pick(hit.o, ['alis', 'buying']), s = pick(hit.o, ['satis', 'selling']);
            const chg = pick(hit.o, ['degisim', 'change']);
            if (r.silver && b > 500) { b /= 31.1035; s /= 31.1035; }
            if (applyQuote(r.symbol, b, s, isNaN(chg) ? null : chg)) { ok.push(r.label); used.add(hit.k); } else miss.push(r.label + ' (fiyat 0)');
        });

        const fx = (id, keys) => { for (const k of keys) { const o = getCI(root, k); if (o) { setFx(id, pick(o, ['satis', 'selling'])); used.add(Object.keys(root).find(x => norm(x) === norm(k))); return; } } };
        fx('usd', ['USDTRY', 'USD']); fx('eur', ['EURTRY', 'EUR']);
        const ons = getCI(root, 'ONS');
        if (ons) {
            const ob = pick(ons, ['alis', 'buying']), os = pick(ons, ['satis', 'selling']);
            if (ob > 0 && os > 0) { const m = ob < 10000 ? getUsdRate() : 1; applyQuote('Ons altın ($)', ob * m, os * m, null); ok.push('Ons'); used.add('ONS'); }
        }

        lastReport = { src, at: new Date().toTimeString().slice(0, 8), ok, miss, unknown: ents.map(e => e[0]).filter(k => !used.has(k)).slice(0, 30) };
        log(src + ': ' + ok.length + ' eşleşti, ' + miss.length + ' eşleşmedi');
        return ok.length;
    }

    // ---------- Truncgil (CORS açık, ana HTTP kaynağı) ----------
    async function fetchTruncgil() {
        const tries = [];
        CFG.TRUNCGIL_URLS.forEach(u => { tries.push(u); tries.push('https://api.allorigins.win/raw?url=' + encodeURIComponent(u)); });
        try {
            const root = await Promise.any(tries.map(async (u) => {
                const res = await fetchWithTimeout(u + (u.includes('?') ? '&' : '?') + '_=' + Date.now(), 6000);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const j = await res.json();
                const r = (j && j.data && typeof j.data === 'object' && !Array.isArray(j.data)) ? j.data : j;
                if (!getCI(r, 'GRA') && !getCI(r, 'CEYREKALTIN') && !getCI(r, 'HAS')) throw new Error('beklenen alan yok');
                return r;
            }));
            return applyRoot(root, 'Truncgil') > 0;
        } catch (e) {
            log('Truncgil başarısız:', (e && e.errors ? e.errors.map(x => x.message).join(' | ') : e && e.message) || String(e));
            return false;
        }
    }

    // ---------- durum etiketi ----------
    let badge = null, badgeOpen = false, lastStatus = 'Canlı veri başlatılıyor…';
    function paintBadge() {
        if (!badge) {
            badge = document.createElement('div');
            badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:45;max-width:94vw;max-height:60vh;overflow:auto;padding:5px 9px;border-radius:8px;font:600 10px/1.35 Inter,system-ui,sans-serif;background:rgba(15,23,42,.92);color:#cbd5e1;white-space:pre-wrap;cursor:pointer;';
            badge.addEventListener('click', () => { badgeOpen = !badgeOpen; paintBadge(); });
            document.body.appendChild(badge);
        }
        let txt = lastStatus;
        if (badgeOpen) {
            if (lastReport) {
                txt += '\n\nKaynak: ' + lastReport.src + ' (' + lastReport.at + ')' +
                    '\n✔ Eşleşen: ' + (lastReport.ok.join(', ') || '-') +
                    '\n✖ Eşleşmeyen: ' + (lastReport.miss.join(', ') || '-') +
                    '\n? Kaynakta olup bilinmeyen: ' + (lastReport.unknown.join(', ') || '-');
            }
            txt += '\n\n' + logs.join('\n');
        }
        badge.textContent = txt;
    }
    const setStatus = (t) => { lastStatus = t; paintBadge(); };

    // ---------- akış ----------
    let socket = null, pollTimer = null, renderTimer = null, lastSocketMsg = 0, running = false;
    function touchAndRender() {
        const d = new Date();
        appState.lastUpdated = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        if (renderTimer) return;
        renderTimer = setTimeout(() => { renderTimer = null; saveState(); renderAll(); }, 1500);
    }
    function setUi(on) {
        const g = id => document.getElementById(id);
        if (g('live-ping')) g('live-ping').classList.toggle('hidden', !on);
        if (g('live-dot')) { g('live-dot').classList.toggle('bg-emerald-500', on); g('live-dot').classList.toggle('bg-slate-400', !on); }
        if (g('toggle-live-btn')) { g('toggle-live-btn').setAttribute('aria-checked', String(on)); g('toggle-live-btn').classList.toggle('bg-emerald-500', on); g('toggle-live-btn').classList.toggle('bg-slate-200', !on); }
        if (g('toggle-live-knob')) { g('toggle-live-knob').classList.toggle('translate-x-4', on); g('toggle-live-knob').classList.toggle('translate-x-0', !on); }
        try { isLiveStreaming = on; } catch (e) {}
    }
    function loadSocketLib() {
        return new Promise((resolve, reject) => {
            if (window.io) return resolve();
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/socket.io-client@4.7.5/dist/socket.io.min.js';
            s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
        });
    }
    async function connectSocket() {
        try { await loadSocketLib(); } catch (e) { log('socket.io yüklenemedi'); return; }
        socket = io(CFG.SOCKET_URL, { transports: ['websocket'], reconnection: true, reconnectionDelay: 3000, reconnectionAttempts: 5 });
        socket.on('connect', () => log('soket bağlandı'));
        socket.on('connect_error', (err) => log('soket hata:', err && err.message));
        socket.onAny((event, msg) => {
            let p = Array.isArray(msg) ? msg[0] : msg;
            if (p && p.data && typeof p.data === 'object') p = p.data;
            if (applyRoot(p, 'Harem soketi') > 0) {
                lastSocketMsg = Date.now();
                setStatus('● Harem soketi canlı · ' + new Date().toTimeString().slice(0, 8));
                touchAndRender();
            }
        });
    }
    async function refreshAll() {
        try {
            await bootstrapLiveMarketData();
            if (Date.now() - lastSocketMsg > 60000) setStatus('● Canlı (HTTP) · ' + new Date().toTimeString().slice(0, 8));
        } catch (e) { log('yenileme hatası', e && e.message); setStatus('⚠ Veri alınamadı — dokun, raporu gör'); }
    }

    // index'in altın çekicisini değiştir: önce Truncgil, olmazsa senin eski Harem/proxy kodun
    const originalFetchHarem = window.fetchHaremAltinPrices;
    window.fetchHaremAltinPrices = async function (usdRate) {
        if (await fetchTruncgil()) { setStatus('● Altın: Truncgil canlı · ' + new Date().toTimeString().slice(0, 8)); return; }
        log('Eski Harem koduna düşüldü');
        if (typeof originalFetchHarem === 'function') await originalFetchHarem(usdRate);
    };

    function startLive() {
        if (running) return;
        running = true; setUi(true); connectSocket(); refreshAll();
        pollTimer = setInterval(refreshAll, CFG.POLL_MS);
    }
    function stopLive() {
        running = false; setUi(false);
        if (socket) { socket.disconnect(); socket = null; }
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        setStatus('Canlı akış durduruldu');
    }
    window.toggleLiveStream = function () { running ? stopLive() : startLive(); };
    window.addEventListener('load', () => { paintBadge(); setTimeout(startLive, 1200); });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && running) { if (socket && !socket.connected) socket.connect(); refreshAll(); }
    });
})();
