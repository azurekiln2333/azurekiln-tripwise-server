'use strict';

/**
 * 行程有谱 · 独立酒店聚合搜索与沉浸式详情比价模块（合规只读参考价 + CPS 外链跳转）。
 *
 * 浏览器通过 <script src="assets/hotels.js"> 挂到 window.TW_HOTELS；
 * Node 测试可通过 require('../../web/assets/hotels') 直接验证纯逻辑与渲染。
 */
(function (root) {
  const CHANNEL_META = Object.freeze({
    ctrip: {
      id: 'ctrip',
      name: '携程',
      fullName: '携程分销联盟',
      fulfillment: '由携程提供预订与履约服务',
      defaultUrl: 'https://hotels.ctrip.com/',
    },
    fliggy: {
      id: 'fliggy',
      name: '飞猪',
      fullName: '飞猪旅行',
      fulfillment: '由飞猪提供预订与履约服务',
      defaultUrl: 'https://hotel.fliggy.com/',
    },
  });

  const PRICE_DISCLAIMER = '参考价以跳转后官方页面实时展示为准';
  const FOOTER_FULFILLMENT = '由携程/飞猪提供预订与履约服务';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(url, fallback) {
    const text = String(url || '').trim();
    if (/^https?:\/\//i.test(text)) return text;
    return fallback || 'https://hotels.ctrip.com/';
  }

  function fmtPrice(price, currency) {
    if (price == null || !Number.isFinite(Number(price))) return '查看官方实时价';
    const cur = String(currency || 'CNY').toUpperCase();
    const prefix = cur === 'CNY' ? '¥' : cur + ' ';
    return prefix + Number(price).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
  }

  function fmtTime(iso) {
    if (!iso) return '刚刚更新';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '刚刚更新';
    const pad = (n) => String(n).padStart(2, '0');
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function channelMeta(channel) {
    return CHANNEL_META[channel] || {
      id: String(channel || 'ota'),
      name: String(channel || '官方渠道'),
      fullName: String(channel || '官方渠道'),
      fulfillment: FOOTER_FULFILLMENT,
      defaultUrl: 'https://hotels.ctrip.com/',
    };
  }

  function buildDemoUrl(channel, hotelName, city, checkIn, checkOut) {
    const q = encodeURIComponent((city ? city + ' ' : '') + (hotelName || ''));
    if (channel === 'fliggy') {
      const qs = new URLSearchParams();
      if (city) qs.set('cityName', city);
      if (hotelName) qs.set('keywords', hotelName);
      if (checkIn) qs.set('checkIn', checkIn);
      if (checkOut) qs.set('checkOut', checkOut);
      return 'https://hotel.fliggy.com/hotel_list3.htm?' + qs.toString();
    }
    const qs = new URLSearchParams();
    if (q) qs.set('keyword', (city ? city + ' ' : '') + (hotelName || ''));
    if (checkIn) qs.set('checkin', checkIn);
    if (checkOut) qs.set('checkout', checkOut);
    return 'https://hotels.ctrip.com/hotels/list?' + qs.toString();
  }

  // ---------- 内置演示/降级酒店目录（全部使用同源静态图，零 CSP 拦截） ----------
  function sampleHotels(checkIn, checkOut) {
    const now = new Date().toISOString();
    const makeOffer = (channel, channelHotelId, roomName, meal, cancelPolicy, price, hotelName, city) => ({
      channel,
      channelHotelId,
      roomName,
      meal,
      cancelPolicy,
      mode: 'realtime_quote',
      referencePrice: price,
      currency: 'CNY',
      fetchedAt: now,
      cached: true,
      h5Url: buildDemoUrl(channel, hotelName, city, checkIn, checkOut),
      deeplinkUrl: null,
      disclaimer: PRICE_DISCLAIMER,
    });

    return [
      {
        hotelId: 'htl_demo_kyoto_gion',
        name: '祇园花见町屋酒店',
        city: '京都',
        district: '祇园 · 花见小路商圈',
        address: '京都市东山区祇园町南侧 570-8',
        starRating: 5,
        score: 4.9,
        latitude: 35.0037,
        longitude: 135.7756,
        coverImage: 'assets/stock/kyoto.jpg',
        images: ['assets/stock/kyoto.jpg', 'assets/stock/santorini.jpg', 'assets/stock/dali.jpg'],
        facilities: ['免费 Wi-Fi', '含日式早餐', '庭院汤池', '近地铁祇园四条站', '中文前台'],
        description: '步行 5 分钟直达花见小路与清水寺步道，保留传统京町屋木格栅与枯山水庭院。',
        lowestReferencePrice: 1280,
        currency: 'CNY',
        offers: [
          makeOffer('ctrip', 'ct_kyoto_01', '庭院大床房 · 32㎡', '含双早', '入住前 3 天免费取消', 1280, '祇园花见町屋酒店', '京都'),
          makeOffer('fliggy', 'fg_kyoto_01', '庭院大床房 · 32㎡', '含双早', '入住前 2 天免费取消', 1318, '祇园花见町屋酒店', '京都'),
          makeOffer('ctrip', 'ct_kyoto_02', '露台私汤套房 · 48㎡', '含双早', '不可取消', 1860, '祇园花见町屋酒店', '京都'),
        ],
        priceDisclaimer: PRICE_DISCLAIMER,
        demo: true,
      },
      {
        hotelId: 'htl_demo_kyoto_arashiyama',
        name: '岚山渡月溪景温泉旅馆',
        city: '京都',
        district: '岚山 · 渡月桥商圈',
        address: '京都市右京区嵯峨天龙寺芒之马场町 12',
        starRating: 4,
        score: 4.7,
        latitude: 35.0136,
        longitude: 135.6777,
        coverImage: 'assets/stock/kyoto.jpg',
        images: ['assets/stock/kyoto.jpg', 'assets/stock/iceland.jpg'],
        facilities: ['免费 Wi-Fi', '天然温泉', '近岚电车站', '免费行李寄存'],
        description: '紧邻桂川与渡月桥，推窗可望岚山红叶与竹林晨雾。',
        lowestReferencePrice: 890,
        currency: 'CNY',
        offers: [
          makeOffer('ctrip', 'ct_kyoto_03', '溪景和式双床房 · 28㎡', '含早', '入住前 1 天免费取消', 920, '岚山渡月溪景温泉旅馆', '京都'),
          makeOffer('fliggy', 'fg_kyoto_03', '溪景和式双床房 · 28㎡', '含早', '入住前 1 天免费取消', 890, '岚山渡月溪景温泉旅馆', '京都'),
        ],
        priceDisclaimer: PRICE_DISCLAIMER,
        demo: true,
      },
      {
        hotelId: 'htl_demo_dali_erhai',
        name: '洱海生态廊道海景度假民宿',
        city: '大理',
        district: '才村 · 洱海西岸商圈',
        address: '大理市大理镇才村码头北侧 88 号',
        starRating: 4,
        score: 4.8,
        latitude: 25.7161,
        longitude: 100.1892,
        coverImage: 'assets/stock/dali.jpg',
        images: ['assets/stock/dali.jpg', 'assets/stock/santorini.jpg'],
        facilities: ['免费 Wi-Fi', '一线海景露台', '含云南米线早餐', '免费自行车', '免费停车'],
        description: '出门即达洱海生态廊道，顶楼观景露台可看苍山日落与海鸥。',
        lowestReferencePrice: 468,
        currency: 'CNY',
        offers: [
          makeOffer('ctrip', 'ct_dali_01', '270° 海景大床房 · 38㎡', '含双早', '当天 18:00 前免费取消', 488, '洱海生态廊道海景度假民宿', '大理'),
          makeOffer('fliggy', 'fg_dali_01', '270° 海景大床房 · 38㎡', '含双早', '当天 18:00 前免费取消', 468, '洱海生态廊道海景度假民宿', '大理'),
        ],
        priceDisclaimer: PRICE_DISCLAIMER,
        demo: true,
      },
      {
        hotelId: 'htl_demo_chengdu_taikooli',
        name: '太古里宽窄设计精品酒店',
        city: '成都',
        district: '春熙路 · 太古里商圈',
        address: '成都市锦江区中纱帽街 8 号附 16 号',
        starRating: 5,
        score: 4.8,
        latitude: 30.6535,
        longitude: 104.0816,
        coverImage: 'assets/stock/chengdu.jpg',
        images: ['assets/stock/chengdu.jpg', 'assets/stock/chiangmai.jpg'],
        facilities: ['免费 Wi-Fi', '近地铁 2/3 号线', '含川味早餐', '健身房', '自助洗衣'],
        description: '步行 3 分钟到太古里与春熙路地铁站，夜晚逛建设路或宽窄巷子都非常便捷。',
        lowestReferencePrice: 520,
        currency: 'CNY',
        offers: [
          makeOffer('ctrip', 'ct_cd_01', '高级城景大床房 · 35㎡', '含双早', '入住当天 18:00 前免费取消', 520, '太古里宽窄设计精品酒店', '成都'),
          makeOffer('fliggy', 'fg_cd_01', '高级城景大床房 · 35㎡', '含双早', '入住前 1 天免费取消', 536, '太古里宽窄设计精品酒店', '成都'),
        ],
        priceDisclaimer: PRICE_DISCLAIMER,
        demo: true,
      },
      {
        hotelId: 'htl_demo_chiangmai_oldtown',
        name: '清迈古城兰纳花园度假酒店',
        city: '清迈',
        district: '塔佩门 · 古城中心商圈',
        address: '128 Ratchadamnoen Rd, Si Phum, Chiang Mai',
        starRating: 4,
        score: 4.7,
        latitude: 18.7883,
        longitude: 98.9853,
        coverImage: 'assets/stock/chiangmai.jpg',
        images: ['assets/stock/chiangmai.jpg', 'assets/stock/dali.jpg'],
        facilities: ['免费 Wi-Fi', '热带泳池', '含早', '步行可达周日夜市'],
        description: '隐于古城安静巷弄，柚木建筑与热带庭院泳池相映，步行 6 分钟到塔佩门。',
        lowestReferencePrice: 380,
        currency: 'CNY',
        offers: [
          makeOffer('ctrip', 'ct_cm_01', '泳池花园房 · 34㎡', '含双早', '入住前 2 天免费取消', 395, '清迈古城兰纳花园度假酒店', '清迈'),
          makeOffer('fliggy', 'fg_cm_01', '泳池花园房 · 34㎡', '含双早', '入住前 2 天免费取消', 380, '清迈古城兰纳花园度假酒店', '清迈'),
        ],
        priceDisclaimer: PRICE_DISCLAIMER,
        demo: true,
      },
      {
        hotelId: 'htl_demo_hangzhou_xihu',
        name: '西湖湖滨人文精选酒店',
        city: '杭州',
        district: '西湖湖滨 · 龙翔桥商圈',
        address: '杭州市上城区平海路 58 号',
        starRating: 4,
        score: 4.8,
        latitude: 30.2562,
        longitude: 120.1631,
        coverImage: 'assets/stock/dali.jpg',
        images: ['assets/stock/dali.jpg', 'assets/stock/kyoto.jpg'],
        facilities: ['免费 Wi-Fi', '近地铁龙翔桥站', '含早', '免费停车', '行李寄存'],
        description: '步行 5 分钟至西湖音乐喷泉，高铁杭州东站乘地铁 1 号线直达。',
        lowestReferencePrice: 438,
        currency: 'CNY',
        offers: [
          makeOffer('ctrip', 'ct_hz_01', '雅致大床房 · 30㎡', '含双早', '当天 18:00 前免费取消', 438, '西湖湖滨人文精选酒店', '杭州'),
          makeOffer('fliggy', 'fg_hz_01', '雅致大床房 · 30㎡', '含双早', '当天 18:00 前免费取消', 452, '西湖湖滨人文精选酒店', '杭州'),
        ],
        priceDisclaimer: PRICE_DISCLAIMER,
        demo: true,
      },
    ];
  }

  function matchSampleHotels(params) {
    const city = String((params && params.city) || '').trim().toLowerCase();
    const keyword = String((params && params.keyword) || '').trim().toLowerCase();
    const all = sampleHotels(params && params.checkIn, params && params.checkOut);
    let list = all.filter((h) => {
      if (city && !h.city.toLowerCase().includes(city) && !city.includes(h.city.toLowerCase())) {
        return false;
      }
      if (keyword) {
        const hay = [h.name, h.city, h.district, h.address, h.description].concat(h.facilities || []).join(' ').toLowerCase();
        if (!hay.includes(keyword)) return false;
      }
      return true;
    });
    if (!list.length && city) {
      // 若用户输入了示例目录外的城市，生成两条清晰的演示比价卡片，避免空白。
      const cName = String(params.city).trim();
      const now = new Date().toISOString();
      list = [
        {
          hotelId: 'htl_demo_custom_' + encodeURIComponent(cName) + '_1',
          name: cName + '中心精选设计酒店',
          city: cName,
          district: cName + '核心商圈',
          address: cName + '市中心主干道 88 号',
          starRating: 4,
          score: 4.7,
          coverImage: 'assets/stock/kyoto.jpg',
          images: ['assets/stock/kyoto.jpg', 'assets/stock/dali.jpg'],
          facilities: ['免费 Wi-Fi', '含双早', '近交通枢纽', '免费取消'],
          description: '位于' + cName + '核心商圈，交通便利，适合自由行与商旅住宿。',
          lowestReferencePrice: 458,
          currency: 'CNY',
          offers: [
            {
              channel: 'ctrip', channelHotelId: 'ct_custom_1', roomName: '精选大床房 · 32㎡', meal: '含双早',
              cancelPolicy: '入住当天 18:00 前免费取消', mode: 'cps_redirect_only', referencePrice: 458, currency: 'CNY',
              fetchedAt: now, cached: true, h5Url: buildDemoUrl('ctrip', cName + '中心精选设计酒店', cName, params.checkIn, params.checkOut),
              disclaimer: PRICE_DISCLAIMER,
            },
            {
              channel: 'fliggy', channelHotelId: 'fg_custom_1', roomName: '精选大床房 · 32㎡', meal: '含双早',
              cancelPolicy: '入住前 1 天免费取消', mode: 'cps_redirect_only', referencePrice: 472, currency: 'CNY',
              fetchedAt: now, cached: true, h5Url: buildDemoUrl('fliggy', cName + '中心精选设计酒店', cName, params.checkIn, params.checkOut),
              disclaimer: PRICE_DISCLAIMER,
            },
          ],
          priceDisclaimer: PRICE_DISCLAIMER,
          demo: true,
        },
        {
          hotelId: 'htl_demo_custom_' + encodeURIComponent(cName) + '_2',
          name: cName + '云栖度假精品酒店',
          city: cName,
          district: cName + '风景度假区',
          address: cName + '滨水大道 168 号',
          starRating: 5,
          score: 4.9,
          coverImage: 'assets/stock/santorini.jpg',
          images: ['assets/stock/santorini.jpg', 'assets/stock/dali.jpg'],
          facilities: ['免费 Wi-Fi', '观景阳台', '含双早', '免费停车', '健身房'],
          description: '高评分景观度假酒店，配备宽敞观景房与安静庭院。',
          lowestReferencePrice: 920,
          currency: 'CNY',
          offers: [
            {
              channel: 'ctrip', channelHotelId: 'ct_custom_2', roomName: '景观豪华大床房 · 45㎡', meal: '含双早',
              cancelPolicy: '入住前 2 天免费取消', mode: 'cps_redirect_only', referencePrice: 940, currency: 'CNY',
              fetchedAt: now, cached: true, h5Url: buildDemoUrl('ctrip', cName + '云栖度假精品酒店', cName, params.checkIn, params.checkOut),
              disclaimer: PRICE_DISCLAIMER,
            },
            {
              channel: 'fliggy', channelHotelId: 'fg_custom_2', roomName: '景观豪华大床房 · 45㎡', meal: '含双早',
              cancelPolicy: '入住前 2 天免费取消', mode: 'cps_redirect_only', referencePrice: 920, currency: 'CNY',
              fetchedAt: now, cached: true, h5Url: buildDemoUrl('fliggy', cName + '云栖度假精品酒店', cName, params.checkIn, params.checkOut),
              disclaimer: PRICE_DISCLAIMER,
            },
          ],
          priceDisclaimer: PRICE_DISCLAIMER,
          demo: true,
        },
      ];
    }
    return list;
  }

  function findSampleHotel(hotelId, params) {
    const checkIn = params && params.checkIn;
    const checkOut = params && params.checkOut;
    const all = sampleHotels(checkIn, checkOut);
    const exact = all.find((h) => h.hotelId === hotelId);
    if (exact) return exact;
    if (String(hotelId || '').startsWith('htl_demo_custom_')) {
      const m = /^htl_demo_custom_(.+)_([12])$/.exec(hotelId);
      if (m) {
        const city = decodeURIComponent(m[1]);
        const list = matchSampleHotels({ city, checkIn, checkOut });
        return list.find((h) => h.hotelId === hotelId) || list[0] || null;
      }
    }
    return null;
  }

  // ---------- 本地筛选与排序 ----------
  function filterAndSortHotels(hotels, filters) {
    const f = filters || {};
    const channel = f.channel || 'all';
    const star = f.star || 'all';
    const priceRange = f.priceRange || 'all';
    const sort = f.sort || 'default';

    const list = (Array.isArray(hotels) ? hotels : []).filter((h) => {
      const offers = Array.isArray(h.offers) ? h.offers : [];
      if (channel !== 'all' && !offers.some((o) => o.channel === channel)) return false;
      if (star !== 'all') {
        const minStar = Number(star);
        if (Number.isFinite(minStar) && Number(h.starRating || 0) < minStar) return false;
      }
      const price = h.lowestReferencePrice;
      if (priceRange === 'under500' && !(price != null && price < 500)) return false;
      if (priceRange === '500-1000' && !(price != null && price >= 500 && price <= 1000)) return false;
      if (priceRange === 'over1000' && !(price != null && price > 1000)) return false;
      return true;
    }).slice();

    if (sort === 'price_asc') {
      list.sort((a, b) => (a.lowestReferencePrice ?? Infinity) - (b.lowestReferencePrice ?? Infinity));
    } else if (sort === 'price_desc') {
      list.sort((a, b) => (b.lowestReferencePrice ?? -1) - (a.lowestReferencePrice ?? -1));
    } else if (sort === 'score_desc') {
      list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    }
    return list;
  }

  // ---------- API 调用（自动兼容 PR #32 与演示/降级模式） ----------
  let cachedSessionId = null;
  function getSessionId() {
    if (cachedSessionId) return cachedSessionId;
    try {
      const existing = root.sessionStorage && root.sessionStorage.getItem('tw.ota.sid');
      if (existing) { cachedSessionId = existing; return cachedSessionId; }
    } catch (e) { /* ignore */ }
    cachedSessionId = 'web_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36);
    try { if (root.sessionStorage) root.sessionStorage.setItem('tw.ota.sid', cachedSessionId); } catch (e) { /* ignore */ }
    return cachedSessionId;
  }

  function isDemoMode(TW) {
    try {
      if (root.location && new URLSearchParams(root.location.search).get('demo') === '1') return true;
    } catch (e) { /* ignore */ }
    const conn = TW && typeof TW.conn === 'function' ? TW.conn() : null;
    return Boolean(conn && conn.mode === 'demo');
  }

  async function searchHotels(params, TW) {
    const city = String((params && params.city) || '').trim() || '京都';
    const query = { ...params, city };
    const fallback = (reason) => ({
      hotels: matchSampleHotels(query),
      channels: [
        { channel: 'ctrip', status: 'demo', mode: 'cps_redirect_only', degraded: true, degradedReason: reason },
        { channel: 'fliggy', status: 'demo', mode: 'cps_redirect_only', degraded: true, degradedReason: reason },
      ],
      meta: { cached: true, fetchedAt: new Date().toISOString(), disclaimer: PRICE_DISCLAIMER, demo: true, fallbackReason: reason },
    });

    if (isDemoMode(TW) || !TW || typeof TW.get !== 'function') {
      return fallback('demo_mode');
    }
    const qs = new URLSearchParams();
    qs.set('city', city);
    if (query.keyword) qs.set('keyword', query.keyword);
    if (query.checkIn) qs.set('checkIn', query.checkIn);
    if (query.checkOut) qs.set('checkOut', query.checkOut);
    if (query.channel && query.channel !== 'all') qs.set('channels', query.channel);
    qs.set('limit', '20');
    try {
      const data = await TW.get('/api/ota/hotels/search?' + qs.toString());
      if (data && Array.isArray(data.hotels) && data.hotels.length) {
        return data;
      }
      return fallback('ota_unconfigured');
    } catch (e) {
      return fallback(e && e.code ? e.code : 'api_unavailable');
    }
  }

  async function getHotelDetail(hotelId, params, TW, cachedHotel) {
    if (cachedHotel && cachedHotel.hotelId === hotelId && cachedHotel.demo) {
      return { hotel: cachedHotel, meta: { cached: true, fetchedAt: new Date().toISOString(), disclaimer: PRICE_DISCLAIMER, demo: true } };
    }
    const sample = findSampleHotel(hotelId, params);
    if (isDemoMode(TW) || !TW || typeof TW.get !== 'function' || String(hotelId).startsWith('htl_demo_')) {
      if (sample) return { hotel: sample, meta: { cached: true, fetchedAt: new Date().toISOString(), disclaimer: PRICE_DISCLAIMER, demo: true } };
    }
    if (TW && typeof TW.get === 'function') {
      const qs = new URLSearchParams();
      if (params && params.city) qs.set('city', params.city);
      if (params && params.checkIn) qs.set('checkIn', params.checkIn);
      if (params && params.checkOut) qs.set('checkOut', params.checkOut);
      const q = qs.toString();
      try {
        const data = await TW.get('/api/ota/hotels/' + encodeURIComponent(hotelId) + (q ? '?' + q : ''));
        if (data && data.hotel) return data;
      } catch (e) {
        /* 降级到缓存或演示样本 */
      }
    }
    if (cachedHotel && cachedHotel.hotelId === hotelId) {
      return { hotel: cachedHotel, meta: { cached: true, fetchedAt: new Date().toISOString(), disclaimer: PRICE_DISCLAIMER, demo: true } };
    }
    if (sample) {
      return { hotel: sample, meta: { cached: true, fetchedAt: new Date().toISOString(), disclaimer: PRICE_DISCLAIMER, demo: true } };
    }
    return null;
  }

  function recordOutboundClick(payload, TW) {
    if (!payload || !payload.channel || !payload.hotelId) return;
    if (isDemoMode(TW)) return;
    const body = {
      channel: String(payload.channel),
      hotelId: String(payload.hotelId),
      clientType: 'web',
      currency: String(payload.currency || 'CNY').toUpperCase(),
      sessionId: payload.sessionId || getSessionId(),
    };
    if (payload.referencePrice != null && Number.isFinite(Number(payload.referencePrice))) {
      body.referencePrice = Number(payload.referencePrice);
    }
    if (payload.city) body.city = String(payload.city);
    if (payload.checkIn) body.checkIn = String(payload.checkIn);
    if (payload.checkOut) body.checkOut = String(payload.checkOut);
    if (payload.channelHotelId) body.channelHotelId = String(payload.channelHotelId);
    if (payload.hotelName) body.hotelName = String(payload.hotelName);

    // 非阻塞上报：不阻止用户新标签页打开官方链接
    try {
      if (TW && typeof TW.post === 'function') {
        Promise.resolve(TW.post('/api/ota/clicks', body)).catch(() => {});
        return;
      }
      if (typeof root.fetch === 'function') {
        const base = TW && typeof TW.conn === 'function' ? (TW.conn().base || '') : '';
        root.fetch(base + '/api/ota/clicks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          keepalive: true,
        }).catch(() => {});
      }
    } catch (e) { /* ignore */ }
  }

  // ---------- 视图渲染 ----------
  function renderHotelSearchHTML(state, ic) {
    const icon = typeof ic === 'function' ? ic : () => '';
    const s = state || {};
    const filtered = filterAndSortHotels(s.results || [], s);
    const demoNotice = s.meta && s.meta.demo
      ? '<div class="alert hotel-notice" role="status">' + icon('info')
        + '<span>当前展示演示/示例酒店比价数据（配置 OTA 渠道凭据后自动切换实时聚合结果）。所有预订均跳转官方平台完成。</span></div>'
      : '';

    const hotCities = ['京都', '大理', '成都', '清迈', '杭州'];
    const cards = filtered.length
      ? '<div class="od-grid cards hotel-grid">' + filtered.map((h) => {
          const offers = Array.isArray(h.offers) ? h.offers : [];
          const channels = Array.from(new Set(offers.map((o) => o.channel)));
          const cover = h.coverImage || (Array.isArray(h.images) && h.images[0]) || 'assets/stock/kyoto.jpg';
          return '<article class="card hotel-card hover-lift">'
            + '<button type="button" class="open" data-go="hotel" data-id="' + esc(h.hotelId) + '">'
            + '<span class="media"><img class="od-media od-media-cover" style="--od-ratio:16/10" src="' + esc(cover) + '" alt="' + esc(h.name) + '" loading="lazy" decoding="async">'
            + (h.starRating ? '<span class="badge badge-photo">' + esc(h.starRating) + ' 星</span>' : '') + '</span>'
            + '<span class="body"><span class="hotel-card-top"><b class="od-clamp-2">' + esc(h.name) + '</b>'
            + (h.score ? '<span class="hotel-score">' + esc(Number(h.score).toFixed(1)) + '</span>' : '') + '</span>'
            + '<span class="sub">' + icon('pin') + '<span class="od-truncate">' + esc(h.district || h.address || h.city) + '</span></span>'
            + '<span class="od-cluster" style="--od-gap:6px;margin-top:4px">'
            + channels.map((ch) => '<span class="tag hotel-ch-tag is-' + esc(ch) + '">' + esc(channelMeta(ch).name) + '</span>').join('')
            + (h.facilities || []).slice(0, 2).map((fac) => '<span class="tag">' + esc(fac) + '</span>').join('')
            + '</span>'
            + '<span class="hotel-card-foot"><span class="hotel-price"><strong>' + esc(fmtPrice(h.lowestReferencePrice, h.currency)) + '</strong><small>起 / 晚</small></span>'
            + '<span class="muted small">共 ' + offers.length + ' 条参考报价</span></span>'
            + '<span class="hotel-card-disclaimer">' + esc(FOOTER_FULFILLMENT) + ' · ' + esc(PRICE_DISCLAIMER) + '</span>'
            + '</span></button></article>';
        }).join('') + '</div>'
      : '<div class="empty">' + icon('bed') + '<h2 class="h3">没有找到符合条件的酒店</h2>'
        + '<p>试试切换城市、放宽价格或星级筛选条件。</p>'
        + '<button type="button" class="btn btn-ghost" data-act="hotel-reset-filters">重置筛选</button></div>';

    return '<div class="wrap">'
      + '<section class="page-head"><div class="od-stack"><span class="eyebrow">探索 · 酒店比价</span>'
      + '<h1 class="h1">酒店比价</h1>'
      + '<p class="lead">聚合携程与飞猪参考报价，一键对比后直达官方页面预订。</p></div>'
      + '<button type="button" class="btn btn-ghost" data-go="dests">' + icon('compass') + '<span>目的地目录</span></button></section>'
      + '<div class="card card-pad hotel-search-bar">'
      + '<div class="hotel-search-grid">'
      + '<div class="field"><label for="htl-city">目的地城市</label><input class="input" id="htl-city" type="text" value="' + esc(s.city || '京都') + '" placeholder="例如:京都 / 大理 / 成都" maxlength="60" data-enter="hotel-search"></div>'
      + '<div class="field"><label for="htl-checkin">入住日期</label><input class="input" id="htl-checkin" type="date" value="' + esc(s.checkIn || '') + '"></div>'
      + '<div class="field"><label for="htl-checkout">离店日期</label><input class="input" id="htl-checkout" type="date" value="' + esc(s.checkOut || '') + '"></div>'
      + '<div class="field"><label for="htl-guests">入住人数</label><select class="select" id="htl-guests">'
      + [1, 2, 3, 4].map((n) => '<option value="' + n + '"' + (Number(s.guests || 2) === n ? ' selected' : '') + '>' + n + ' 人</option>').join('')
      + '</select></div>'
      + '<div class="field"><label for="htl-keyword">关键词</label><input class="input" id="htl-keyword" type="search" value="' + esc(s.keyword || '') + '" placeholder="酒店名 / 商圈 / 温泉" maxlength="100" data-enter="hotel-search"></div>'
      + '<div class="hotel-search-submit"><button type="button" class="btn btn-primary btn-block" data-act="hotel-search">' + icon('search') + '<span>搜索酒店</span></button></div>'
      + '</div>'
      + '<div class="hotel-filter-row od-cluster">'
      + '<span class="muted small">热门城市：</span>'
      + hotCities.map((c) => '<button type="button" class="chip" data-act="hotel-quick-city" data-city="' + esc(c) + '" aria-pressed="' + (s.city === c) + '">' + esc(c) + '</button>').join('')
      + '</div>'
      + '<div class="hotel-filter-controls">'
      + '<div class="field"><label for="htl-channel">比价平台</label><select class="select" id="htl-channel">'
      + [['all', '全部平台'], ['ctrip', '仅看携程'], ['fliggy', '仅看飞猪']].map(([v, l]) => '<option value="' + v + '"' + ((s.channel || 'all') === v ? ' selected' : '') + '>' + l + '</option>').join('')
      + '</select></div>'
      + '<div class="field"><label for="htl-price">价格区间</label><select class="select" id="htl-price">'
      + [['all', '不限价格'], ['under500', '¥500 以下'], ['500-1000', '¥500 – ¥1000'], ['over1000', '¥1000 以上']].map(([v, l]) => '<option value="' + v + '"' + ((s.priceRange || 'all') === v ? ' selected' : '') + '>' + l + '</option>').join('')
      + '</select></div>'
      + '<div class="field"><label for="htl-star">星级要求</label><select class="select" id="htl-star">'
      + [['all', '不限星级'], ['5', '5 星奢华'], ['4', '4 星及以上'], ['3', '3 星及以上']].map(([v, l]) => '<option value="' + v + '"' + ((s.star || 'all') === v ? ' selected' : '') + '>' + l + '</option>').join('')
      + '</select></div>'
      + '<div class="field"><label for="htl-sort">排序方式</label><select class="select" id="htl-sort">'
      + [['default', '综合推荐'], ['price_asc', '参考价从低到高'], ['price_desc', '参考价从高到低'], ['score_desc', '评分最高']].map(([v, l]) => '<option value="' + v + '"' + ((s.sort || 'default') === v ? ' selected' : '') + '>' + l + '</option>').join('')
      + '</select></div>'
      + '</div></div>'
      + demoNotice
      + '<div id="hotel-results" style="margin-top:20px" aria-live="polite">' + cards + '</div>'
      + '<footer class="hotel-compliance-foot">' + icon('info') + '<span>' + esc(FOOTER_FULFILLMENT) + ' · ' + esc(PRICE_DISCLAIMER) + '。本平台不提供站内下单、支付结算或资金托管服务。</span></footer>'
      + '</div>';
  }

  function renderOfferCardHTML(hotel, offer, searchState, ic) {
    const icon = typeof ic === 'function' ? ic : () => '';
    const ch = channelMeta(offer.channel);
    const href = safeHref(offer.h5Url || offer.deeplinkUrl, ch.defaultUrl);
    const priceText = fmtPrice(offer.referencePrice, offer.currency || hotel.currency);
    const roomTitle = offer.roomName || (ch.name + ' 官方实时房型');
    const policy = [offer.meal, offer.cancelPolicy].filter(Boolean).join(' · ') || '以官方详情页展示为准';
    return '<article class="card hotel-offer-card">'
      + '<div class="hotel-offer-main">'
      + '<div class="od-cluster" style="--od-gap:8px"><span class="tag hotel-ch-tag is-' + esc(ch.id) + '">' + esc(ch.name) + '</span>'
      + '<b>' + esc(roomTitle) + '</b></div>'
      + '<p class="muted small" style="margin-top:4px">' + esc(policy) + '</p>'
      + '<p class="hotel-offer-meta muted small">采集时间：' + esc(fmtTime(offer.fetchedAt)) + ' · ' + esc(ch.fulfillment) + '</p>'
      + '</div>'
      + '<div class="hotel-offer-right">'
      + '<div class="hotel-offer-price"><strong>' + esc(priceText) + '</strong><small>' + esc(PRICE_DISCLAIMER) + '</small></div>'
      + '<a class="btn btn-primary" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer"'
      + ' data-ota-click="1" data-channel="' + esc(ch.id) + '" data-hotel-id="' + esc(hotel.hotelId) + '"'
      + ' data-channel-hotel-id="' + esc(offer.channelHotelId || '') + '"'
      + ' data-hotel-name="' + esc(hotel.name) + '" data-city="' + esc(hotel.city || (searchState && searchState.city) || '') + '"'
      + ' data-price="' + esc(offer.referencePrice != null ? offer.referencePrice : '') + '"'
      + ' data-currency="' + esc(offer.currency || hotel.currency || 'CNY') + '">'
      + '<span>前往' + esc(ch.name) + '查看</span>' + icon('arrow') + '</a>'
      + '</div></article>';
  }

  function renderHotelDetailHTML(hotel, searchState, activePhotoIdx, ic) {
    const icon = typeof ic === 'function' ? ic : () => '';
    if (!hotel) {
      return '<div class="wrap error-page"><div class="empty">' + icon('bed')
        + '<h2 class="h3">未找到该酒店信息</h2><p>请返回酒店比价列表重新搜索。</p>'
        + '<button type="button" class="btn btn-primary" data-go="hotels">返回酒店比价</button></div></div>';
    }
    const imgs = (Array.isArray(hotel.images) && hotel.images.length ? hotel.images : [hotel.coverImage || 'assets/stock/kyoto.jpg']).filter(Boolean);
    const idx = Math.max(0, Math.min(Number(activePhotoIdx) || 0, imgs.length - 1));
    const offers = Array.isArray(hotel.offers) ? hotel.offers : [];
    const ctripOffers = offers.filter((o) => o.channel === 'ctrip');
    const fliggyOffers = offers.filter((o) => o.channel === 'fliggy');
    const otherOffers = offers.filter((o) => o.channel !== 'ctrip' && o.channel !== 'fliggy');

    const groupBlock = (channelKey, list) => {
      const ch = channelMeta(channelKey);
      return '<section class="hotel-offer-group"><div class="section-head"><h3 class="h3">' + esc(ch.name) + '参考报价</h3>'
        + '<span class="muted small">' + esc(ch.fulfillment) + '</span></div>'
        + (list.length
          ? '<div class="od-stack" style="--od-gap:12px">' + list.map((o) => renderOfferCardHTML(hotel, o, searchState, icon)).join('') + '</div>'
          : '<div class="alert" role="status">' + icon('info') + '<span>' + esc(ch.name) + '当前暂无报价，可查看其他平台报价或前往官方页面查询。</span></div>')
        + '</section>';
    };

    return '<div class="wrap hotel-detail-page">'
      + '<div class="creation-breadcrumb"><button type="button" class="link-btn" data-go="hotels">' + icon('left') + '返回酒店比价</button></div>'
      + '<div class="hotel-detail-grid">'
      + '<div class="od-stack" style="--od-gap:20px">'
      + '<section class="card hotel-gallery">'
      + '<div class="hotel-gallery-main"><img id="hotel-main-photo" class="od-media od-media-cover" style="--od-ratio:16/9" src="' + esc(imgs[idx]) + '" alt="' + esc(hotel.name) + '"></div>'
      + (imgs.length > 1 ? '<div class="hotel-gallery-thumbs od-rail" role="group" aria-label="酒店照片">'
        + imgs.map((src, i) => '<button type="button" class="hotel-thumb' + (i === idx ? ' is-active' : '') + '" data-act="hotel-photo" data-i="' + i + '" aria-pressed="' + (i === idx) + '">'
          + '<img src="' + esc(src) + '" alt="' + esc(hotel.name) + ' 照片 ' + (i + 1) + '" loading="lazy"></button>').join('') + '</div>' : '')
      + '</section>'
      + '<section class="card card-pad od-stack" style="--od-gap:12px">'
      + '<div class="od-row" style="justify-content:space-between;align-items:flex-start;flex-wrap:wrap">'
      + '<div class="od-stack" style="--od-gap:6px"><h1 class="h1">' + esc(hotel.name) + '</h1>'
      + '<div class="od-cluster" style="--od-gap:8px">'
      + (hotel.starRating ? '<span class="badge">' + esc(hotel.starRating) + ' 星级</span>' : '')
      + (hotel.score ? '<span class="badge badge-ok">评分 ' + esc(Number(hotel.score).toFixed(1)) + '</span>' : '')
      + '<span class="muted small">' + icon('pin') + esc(hotel.city || '') + (hotel.district ? ' · ' + esc(hotel.district) : '') + '</span></div></div>'
      + '<div class="hotel-detail-price"><span>最低参考价</span><strong>' + esc(fmtPrice(hotel.lowestReferencePrice, hotel.currency)) + '</strong><small>' + esc(PRICE_DISCLAIMER) + '</small></div>'
      + '</div>'
      + (hotel.description ? '<p class="muted">' + esc(hotel.description) + '</p>' : '')
      + (hotel.address ? '<div class="hotel-location-box">' + icon('pin') + '<div><b>地理位置</b><p class="muted small">' + esc(hotel.address)
        + (hotel.latitude != null && hotel.longitude != null ? '（' + Number(hotel.latitude).toFixed(4) + ', ' + Number(hotel.longitude).toFixed(4) + '）' : '') + '</p></div></div>' : '')
      + (Array.isArray(hotel.facilities) && hotel.facilities.length
        ? '<div class="od-stack" style="--od-gap:8px"><h2 class="h3">酒店设施</h2><div class="od-cluster" style="--od-gap:6px">'
          + hotel.facilities.map((fac) => '<span class="tag">' + esc(fac) + '</span>').join('') + '</div></div>' : '')
      + '</section>'
      + '<section class="od-stack" style="--od-gap:20px" aria-label="多平台参考报价">'
      + groupBlock('ctrip', ctripOffers)
      + groupBlock('fliggy', fliggyOffers)
      + (otherOffers.length ? '<div class="od-stack" style="--od-gap:12px">' + otherOffers.map((o) => renderOfferCardHTML(hotel, o, searchState, icon)).join('') + '</div>' : '')
      + '</section>'
      + '</div>'
      + '<aside><div class="card card-pad od-stack" style="--od-gap:14px">'
      + '<h2 class="h3">加入我的行程</h2>'
      + '<p class="muted small">将「' + esc(hotel.name) + '」一键保存为指定行程某一天的住宿安排（type: hotel），并可选同步写入预订记录。</p>'
      + '<button type="button" class="btn btn-primary btn-block" data-act="hotel-add-to-trip">' + icon('bed') + '<span>加入行程住宿</span></button>'
      + '<div class="hotel-compliance-box">' + icon('info')
      + '<p class="small">' + esc(FOOTER_FULFILLMENT) + '。' + esc(PRICE_DISCLAIMER) + '。本平台仅提供信息聚合与官方外链跳转。</p></div>'
      + '</div></aside>'
      + '</div></div>';
  }

  const api = {
    CHANNEL_META,
    PRICE_DISCLAIMER,
    FOOTER_FULFILLMENT,
    sampleHotels,
    matchSampleHotels,
    findSampleHotel,
    filterAndSortHotels,
    searchHotels,
    getHotelDetail,
    recordOutboundClick,
    renderHotelSearchHTML,
    renderHotelDetailHTML,
    renderOfferCardHTML,
    getSessionId,
  };

  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
    return;
  }
  root.TW_HOTELS = api;
})(typeof globalThis === 'object' ? globalThis : this);
