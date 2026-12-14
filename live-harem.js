/* live-harem.js — Yatırım Takip Pro için Harem Altın canlı veri eklentisi
 * Kullanım: index.html'de ana <script> bloğundan SONRA, </body> öncesine:
 *   <script src="./live-harem.js"></script>
 * Sıra: 1) Socket.IO canlı akış  2) 30 sn'de bir HTTP (mevcut proxy kodun) yedeği
 */
(function () {
    const CFG = {
        SOCKET_URL: 'https://hrmsocketonly.haremaltin.com', // DevTools > Network > WS ile doğrula
        EVENT: 'price_changed',
        POLL_MS: 45000,
        DEBUG: true
    };

    const log = (...a) => { if (CFG.DEBUG) console.log('[harem]', ...a); };

    const parseNum = (val) => {
        if (typeof val === 'number') return val;
        if (!val) return 0;
        const str = String(val).replace(/[^\d.,-]/g, '').trim();
        if (!str) return 0;
        if (str.includes(',') && str.includes('.')) return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
        if (str.includes(',')) return parseFloat(str.replace(',', '.')) || 0;
        return parseFloat(str) || 0;
    };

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

    function applyQuote(symbol, buy, sell, chg) {
        if (!(buy > 0 && sell > 0)) return false;
        const b = Number(buy.toFixed(2));
        const s = Number(sell.toFixed(2));
        const list = MARKET_CATALOG['Altın & Kıymetli Maden'] || [];
        const item = list.find(i => i.symbol === symbol);
        if (item) {
            item.buyPrice = b;
            item.sellPrice = s;
            item.price = appState.goldValuationMode === 'sell' ? s : b;
            if (chg !== null && !isNaN(chg)) item.change = chg;
        }
        const key = 'Altın & Kıymetli Maden::' + symbol;
        appState.marketSpreadPrices[key] = { buyPrice: b, sellPrice: s, source: 'Harem Canlı' };
        // Portföyde bu varlık varsa güncel değeri de güncelle
        if (appState.customPrices[key] !== undefined) {
            appState.customPrices[key] = appState.goldValuationMode === 'sell' ? s : b;
        }
        const tid = symbol === 'Gram altın' ? 'gram' : symbol === 'Gram gümüş' ? 'gumus' : null;
        if (tid) {
            const t = tickerItems.find(x => x.id === tid);
            if (t) {
                t.price = b;
                if (chg !== null && !isNaN(chg)) t.change = chg;
            }
        }
        return true;
    }

    // Gelen veriyi (soket ya da HTTP) işler; kaç kalem güncellediğini döner
    function handlePayload(msg) {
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

        if (p.ONS) {
            const ob = parseNum(p.ONS.alis), os = parseNum(p.ONS.satis);
            if (ob > 0 && os > 0) {
                const mult = ob < 10000 ? getUsdRate() : 1;
                applyQuote('Ons altın ($)', ob * mult, os * mult, null);
            }
        }
        if (p.USDTRY) {
            const v = parseNum(p.USDTRY.satis);
            const t = tickerItems.find(x => x.id === 'usd');
            if (v > 0 && t) t.price = Number(v.toFixed(2));
        }
        if (p.EURTRY) {
            const v = parseNum(p.EURTRY.satis);
            const t = tickerItems.find(x => x.id === 'eur');
            if (v > 0 && t) t.price = Number(v.toFixed(2));
        }
        return n;
    }

    let socket = null, pollTimer = null, renderTimer = null, lastSocketMsg = 0, running = false;

    function touchAndRender() {
        const d = new Date();
        appState.lastUpdated = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        if (renderTimer) return;
        renderTimer = setTimeout(() => {
            renderTimer = null;
            saveState();
            renderAll();
        }, 2000); // soket sık mesaj atar, ekranı en fazla 2 sn'de bir çiz
    }

    function setUi(on) {
        const ping = document.getElementById('live-ping');
        const dot = document.getElementById('live-dot');
        const btn = document.getElementById('toggle-live-btn');
        const knob = document.getElementById('toggle-live-knob');
        if (ping) ping.classList.toggle('hidden', !on);
        if (dot) { dot.classList.toggle('bg-emerald-500', on); dot.classList.toggle('bg-slate-400', !on); }
        if (btn) {
            btn.setAttribute('aria-checked', String(on));
            btn.classList.toggle('bg-emerald-500', on);
            btn.classList.toggle('bg-slate-200', !on);
        }
        if (knob) { knob.classList.toggle('translate-x-4', on); knob.classList.toggle('translate-x-0', !on); }
        try { isLiveStreaming = on; } catch (e) {}
    }

    function loadSocketLib() {
        return new Promise((resolve, reject) => {
            if (window.io) return resolve();
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/socket.io-client@4.7.5/dist/socket.io.min.js';
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
        });
    }

    // index.html'deki bootstrapLiveMarketData: Harem + BTC + portföydeki tüm varlıkları
    // (BIST, ABD, kripto, döviz) gerçek kaynaklardan sessizce çekip ekranı yeniler
    async function pollHttp() {
        try {
            await bootstrapLiveMarketData();
            log('Periyodik gerçek veri yenilemesi tamam');
        } catch (e) { log('HTTP hata', e); }
    }

    async function connectSocket() {
        try {
            await loadSocketLib();
        } catch (e) {
            showToast('Socket.IO kütüphanesi yüklenemedi, HTTP yedeği kullanılacak.', 'error');
            return;
        }
        socket = io(CFG.SOCKET_URL, { transports: ['websocket'], reconnection: true, reconnectionDelay: 2000 });

        socket.on('connect', () => { log('bağlandı'); showToast('Harem canlı akışı bağlandı.', 'success'); });
        socket.on('disconnect', () => { log('koptu'); });
        socket.on('connect_error', (err) => {
            log('bağlantı hatası', err && err.message);
            if (!lastSocketMsg) showToast('Harem soketine bağlanılamadı, HTTP yedeği kullanılıyor.', 'info');
        });

        // Olay adından bağımsız dinle: ALTIN anahtarı içeren her mesajı işle
        socket.onAny((event, msg) => {
            log('olay:', event, msg);
            if (handlePayload(msg) > 0) {
                lastSocketMsg = Date.now();
                touchAndRender();
            }
        });
    }

    async function startLive() {
        if (running) return;
        running = true;
        setUi(true);
        connectSocket();
        // İlk yükleme zaten index.html tarafından yapıldı; sonrası periyodik
        pollTimer = setInterval(pollHttp, CFG.POLL_MS);
    }

    function stopLive() {
        running = false;
        setUi(false);
        if (socket) { socket.disconnect(); socket = null; }
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        showToast('Canlı akış durduruldu.', 'info');
    }

    // Mevcut "Canlı Akış" anahtarını bu eklentiye bağla
    window.toggleLiveStream = function () { running ? stopLive() : startLive(); };

    // Sayfa açılınca otomatik başlat
    window.addEventListener('load', () => setTimeout(startLive, 1500));

    // Uygulama arka plandan telefona dönünce bağlantıyı tazele
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && running) {
            if (socket && !socket.connected) socket.connect();
            pollHttp();
        }
    });
})();
