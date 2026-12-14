/* live-harem.js v3 — Yatırım Takip Pro canlı veri eklentisi
 * index.html'de ana <script> bloğundan SONRA, </body> öncesine ekle:
 *   <script src="./live-harem.js"></script>
 * Kaynak sırası (altın/gümüş/döviz): 1) Truncgil (CORS açık)  2) Harem soketi  3) senin eski Harem/proxy kodun
 * Sol altta küçük bir durum etiketi çıkar; dokununca son kayıtları gösterir.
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

    // ---------- yardımcılar ----------
    const logs = [];
    const log = (...a) => {
        const line = new Date().toTimeString().slice(0, 8) + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
        logs.push(line); if (logs.length > 12) logs.shift();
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

    // ---------- fiyat uygulama ----------
    function applyQuote(symbol, buy, sell, chg) {
        if (!(buy > 0 && sell > 0)) return false;
        const b = Number(buy.toFixed(2)), s = Number(sell.toFixed(2));
        const list = MARKET_CATALOG['Altın & Kıymetli Maden'] || [];
        const item = list.find(i => i.symbol === symbol);
        if (item) {
            item.buyPrice = b; item.sellPrice = s;
            item.price = appState.goldValuationMode === 'sell' ? s : b;
            if (chg !== null && !isNaN(chg)) item.change = chg;
        }
        const key = 'Altın & Kıymetli Maden::' + symbol;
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

    function setFx(id, sellVal) {
        const t = tickerItems.find(x => x.id === id);
        if (t && sellVal > 0) t.price = Number(sellVal.toFixed(2));
    }

    // ---------- Truncgil ----------
    const TG_MAP = [
        { symbol: 'Gram altın', keys: ['GRA', 'GRAMALTIN'] },
        { symbol: '22 Ayar Bilezik', keys: ['22AYARBILEZIK', 'BILEZIK22'] },
        { symbol: 'Çeyrek altın', keys: ['CEYREKALTIN'] },
        { symbol: 'Yarım altın', keys: ['YARIMALTIN'] },
        { symbol: 'Tam altın', keys: ['TAMALTIN'] },
        { symbol: 'Cumhuriyet altını', keys: ['CUMHURIYETALTINI'] },
        { symbol: 'Ata altın', keys: ['ATAALTIN'] },
        { symbol: 'Gram gümüş', keys: ['GUMUS'] }
    ];

    function applyTruncgil(json) {
        let root = json && (json.data && typeof json.data === 'object' && !Array.isArray(json.data) ? json.data : json);
        if (!root || typeof root !== 'object') return 0;
        let n = 0;
        TG_MAP.forEach(rule => {
            for (const k of rule.keys) {
                const o = getCI(root, k);
                if (!o) continue;
                let b = parseNum(getCI(o, 'buying')), s = parseNum(getCI(o, 'selling'));
                const chg = parseNum(getCI(o, 'change'));
                if (rule.symbol === 'Gram gümüş' && b > 500) { b /= 31.1035; s /= 31.1035; }
                if (applyQuote(rule.symbol, b, s, isNaN(chg) ? null : chg)) { n++; break; }
            }
        });
        const usd = getCI(root, 'USD'), eur = getCI(root, 'EUR'), ons = getCI(root, 'ONS');
        if (usd) setFx('usd', parseNum(getCI(usd, 'selling')));
        if (eur) setFx('eur', parseNum(getCI(eur, 'selling')));
        if (ons) {
            const ob = parseNum(getCI(ons, 'buying')), os = parseNum(getCI(ons, 'selling'));
            if (ob > 0 && os > 0) {
                const m = ob < 10000 ? getUsdRate() : 1;
                applyQuote('Ons altın ($)', ob * m, os * m, null);
            }
        }
        return n;
    }

    async function fetchTruncgil() {
        const tries = [];
        CFG.TRUNCGIL_URLS.forEach(u => {
            tries.push(u);
            tries.push('https://api.allorigins.win/raw?url=' + encodeURIComponent(u));
        });
        try {
            const json = await Promise.any(tries.map(async (u) => {
                const res = await fetchWithTimeout(u + (u.includes('?') ? '&' : '?') + '_=' + Date.now(), 6000);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const j = await res.json();
                const root = (j && j.data && typeof j.data === 'object') ? j.data : j;
                if (!getCI(root, 'GRA') && !getCI(root, 'CEYREKALTIN')) throw new Error('beklenen alan yok');
                return j;
            }));
            const n = applyTruncgil(json);
            log('Truncgil OK, güncellenen kalem:', n);
            return n > 0;
        } catch (e) {
            log('Truncgil başarısız:', (e && e.errors ? e.errors.map(x => x.message).join(' | ') : e && e.message) || String(e));
            return false;
        }
    }

    // ---------- Harem soketi (opsiyonel) ----------
    const RULES = [
        { symbol: 'Gram altın', keys: ['ALTIN'] },
        { symbol: '22 Ayar Bilezik', keys: ['AYAR22'] },
        { symbol: 'Çeyrek altın', keys: ['CEYREK_YENI', 'CEYREK_ESKI'] },
        { symbol: 'Yarım altın', keys: ['YARIM_YENI', 'YARIM_ESKI'] },
        { symbol: 'Tam altın', keys: ['TEK_YENI', 'TEK_ESKI'] },
        { symbol: 'Cumhuriyet altını', keys: ['CUMHURIYET', 'ATA5_YENI'] },
        { symbol: 'Ata altın', keys: ['ATA_YENI', 'ATA_ESKI'] },
        { symbol: 'Gram gümüş', keys: ['GUMUSTRY', 'GUMUS'] }
    ];

    function handleSocketPayload(msg) {
        let p = msg;
        if (Array.isArray(p)) p = p[0];
        if (p && p.data && typeof p.data === 'object') p = p.data;
        if (!p || typeof p !== 'object') return 0;
        let n = 0;
        RULES.forEach(rule => {
            for (const k of rule.keys) {
                const o = p[k];
                if (!o) continue;
                let b = parseNum(o.alis), s = parseNum(o.satis);
                const chg = parseNum(o.degisim);
                if (rule.symbol === 'Gram gümüş' && b > 500) { b /= 31.1035; s /= 31.1035; }
                if (applyQuote(rule.symbol, b, s, isNaN(chg) ? null : chg)) { n++; break; }
            }
        });
        if (p.USDTRY) setFx('usd', parseNum(p.USDTRY.satis));
        if (p.EURTRY) setFx('eur', parseNum(p.EURTRY.satis));
        return n;
    }

    // ---------- durum etiketi ----------
    let badge = null, badgeOpen = false;
    function ensureBadge() {
        if (badge) return badge;
        badge = document.createElement('div');
        badge.id = 'live-src-badge';
        badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:45;max-width:92vw;padding:4px 8px;border-radius:8px;font:600 10px/1.3 Inter,system-ui,sans-serif;background:rgba(15,23,42,.88);color:#cbd5e1;white-space:pre-wrap;cursor:pointer;';
        badge.addEventListener('click', () => { badgeOpen = !badgeOpen; paintBadge(); });
        document.body.appendChild(badge);
        return badge;
    }
    let lastStatus = 'Canlı veri başlatılıyor…';
    function paintBadge() {
        ensureBadge().textContent = badgeOpen ? lastStatus + '\n' + logs.join('\n') : lastStatus;
    }
    function setStatus(txt) { lastStatus = txt; paintBadge(); }

    // ---------- akış ----------
    let socket = null, pollTimer = null, renderTimer = null, lastSocketMsg = 0, running = false;

    function touchAndRender() {
        const d = new Date();
        appState.lastUpdated = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        if (renderTimer) return;
        renderTimer = setTimeout(() => { renderTimer = null; saveState(); renderAll(); }, 1500);
    }

    function setUi(on) {
        const ping = document.getElementById('live-ping'), dot = document.getElementById('live-dot');
        const btn = document.getElementById('toggle-live-btn'), knob = document.getElementById('toggle-live-knob');
        if (ping) ping.classList.toggle('hidden', !on);
        if (dot) { dot.classList.toggle('bg-emerald-500', on); dot.classList.toggle('bg-slate-400', !on); }
        if (btn) { btn.setAttribute('aria-checked', String(on)); btn.classList.toggle('bg-emerald-500', on); btn.classList.toggle('bg-slate-200', !on); }
        if (knob) { knob.classList.toggle('translate-x-4', on); knob.classList.toggle('translate-x-0', !on); }
        try { isLiveStreaming = on; } catch (e) {}
    }

    function loadSocketLib() {
        return new Promise((resolve, reject) => {
            if (window.io) return resolve();
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/socket.io-client@4.7.5/dist/socket.io.min.js';
            s.onload = resolve; s.onerror = reject;
            document.head.appendChild(s);
        });
    }

    async function connectSocket() {
        try { await loadSocketLib(); } catch (e) { log('socket.io yüklenemedi'); return; }
        socket = io(CFG.SOCKET_URL, { transports: ['websocket'], reconnection: true, reconnectionDelay: 3000, reconnectionAttempts: 5 });
        socket.on('connect', () => log('soket bağlandı'));
        socket.on('connect_error', (err) => log('soket hata:', err && err.message));
        socket.onAny((event, msg) => {
            if (handleSocketPayload(msg) > 0) {
                lastSocketMsg = Date.now();
                setStatus('● Harem soketi canlı · ' + new Date().toTimeString().slice(0, 8));
                touchAndRender();
            }
        });
    }

    // index.html'in bootstrapLiveMarketData'sı altın dışındakileri (BIST, ABD, kripto, döviz) çeker
    async function refreshAll() {
        try {
            await bootstrapLiveMarketData();
            if (Date.now() - lastSocketMsg > 60000) {
                setStatus('● Canlı (HTTP) · ' + new Date().toTimeString().slice(0, 8));
            }
        } catch (e) { log('yenileme hatası', e && e.message); setStatus('⚠ Veri alınamadı — dokun, ayrıntıyı gör'); }
    }

    // index'in altın çekicisini değiştir: önce Truncgil, olmazsa senin eski Harem/proxy kodun
    const originalFetchHarem = window.fetchHaremAltinPrices;
    window.fetchHaremAltinPrices = async function (usdRate) {
        const ok = await fetchTruncgil();
        if (ok) { setStatus('● Altın: Truncgil canlı · ' + new Date().toTimeString().slice(0, 8)); return; }
        log('Eski Harem koduna düşüldü');
        if (typeof originalFetchHarem === 'function') await originalFetchHarem(usdRate);
    };

    function startLive() {
        if (running) return;
        running = true;
        setUi(true);
        connectSocket();
        refreshAll();
        pollTimer = setInterval(refreshAll, CFG.POLL_MS);
    }

    function stopLive() {
        running = false;
        setUi(false);
        if (socket) { socket.disconnect(); socket = null; }
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        setStatus('Canlı akış durduruldu');
    }

    window.toggleLiveStream = function () { running ? stopLive() : startLive(); };

    window.addEventListener('load', () => { ensureBadge(); paintBadge(); setTimeout(startLive, 1200); });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && running) {
            if (socket && !socket.connected) socket.connect();
            refreshAll();
        }
    });
})();
