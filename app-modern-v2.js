/* ============================================================================
   CREACIONES JJ — MODERNIZACIÓN INTEGRAL v2.0 (app-modern-v2.js)
   Arquitectura modular sin hinchar app-registrar-fix.js (100% retrocompatible)
   Pilares:
     A) Seguridad Moderna: PINs individuales SHA-256 + 3 Roles + Lock Screen
     B) Panel de Finanzas Multidivisa (USD / Bs.) + Flujo de Caja + Reporte Z
     C) Centro de Configuración con 4 Pestañas (Negocio, Tasas, Seguridad, Nube)
     D) Utilidades PWA, Respaldos JSON reales y mejoras UX
   ============================================================================ */
(function () {
  'use strict';

  const V2_VERSION = '2.1.0';
  const V2_CONFIG_KEY = 'jj_v2_config';
  const V2_FINANCE_KEY = 'jj_v2_finance_moves';
  const V2_LAST_SYNC_KEY = 'jj_v2_last_sync';
  const V2_WELCOME_DISMISS_KEY = 'jj_v2_welcome_dismissed';
  const PIN_SALT_PREFIX = 'CREACIONES_JJ_PIN_V2';

  const PAYMENT_METHODS = [
    { id: 'Divisa Efectivo', label: 'Divisa Efectivo ($)', icon: 'fa-money-bill-wave', currency: 'USD' },
    { id: 'Pago Móvil', label: 'Pago Móvil (Bs.)', icon: 'fa-mobile-screen-button', currency: 'VES' },
    { id: 'Zelle', label: 'Zelle ($)', icon: 'fa-bolt', currency: 'USD' },
    { id: 'Transferencia', label: 'Transferencia (Bs.)', icon: 'fa-building-columns', currency: 'VES' },
    { id: 'Punto', label: 'Punto de Venta (Bs.)', icon: 'fa-credit-card', currency: 'VES' }
  ];

  const INCOME_CATEGORIES = [
    'Venta Mostrador',
    'Abono Pedido',
    'Pago Final Pedido',
    'Delivery Cobrado',
    'Insumos / Repostería',
    'Otro Ingreso'
  ];

  const EXPENSE_CATEGORIES = [
    'Materiales / Insumos',
    'Imprenta Externa',
    'Pago Proveedor',
    'Delivery / Envíos',
    'Servicios / Alquiler',
    'Nómina / Comisiones',
    'Mantenimiento Equipo',
    'Otro Egreso'
  ];

  const ROLE_DEFS = {
    admin: {
      group: 'admin',
      label: 'Admin / Dirección',
      backendRole: 'manager',
      badgeClass: 'jj-badge--violet',
      desc: 'Acceso total: Finanzas, Proveedores, Cierre Caja, Reportes, Seguridad y Configuración.'
    },
    produccion: {
      group: 'produccion',
      label: 'Producción / Taller',
      backendRole: 'trabajador',
      badgeClass: 'jj-badge--sky',
      desc: 'Mesa activa, cronómetro, bandeja de pedidos, inventario, horarios e historial.'
    },
    ventas: {
      group: 'ventas',
      label: 'Ventas / Atención',
      backendRole: 'recepcionista',
      badgeClass: 'jj-badge--amber',
      desc: 'Mostrador rápido, toma de pedidos, precios y medidas, bandeja e historial.'
    }
  };

  // Estado reactivo interno del módulo v2.1
  const v2State = {
    finPeriod: 'mes',       // hoy | semana | mes | todo
    finType: 'todos',       // todos | ingreso | egreso
    finMethod: 'todos',
    finSearch: '',
    finIncludeProviders: true,
    repPeriod: 'mes',       // hoy | semana | mes | todo | rango
    repWorker: 'todos',
    repStatus: 'todos',     // todos | completados | activos | atrasados | pendientes | pausa
    repDateFrom: '',
    repDateTo: '',
    repShowOrders: false,
    ratesPopoverOpen: false,
    popRateSource: 'casa',  // casa | usd | eur
    cfgTab: 'negocio',      // negocio | tasas | seguridad | nube
    cloudV2Supported: null, // null = sin probar, true = soportado, false = legacy GAS
    lastSyncAt: localStorage.getItem(V2_LAST_SYNC_KEY) || '',
    locked: false,
    lastActivityTs: Date.now(),
    bcvFetching: false
  };

  // ==========================================================================
  // 1. CRIPTOGRAFÍA SHA-256 PURA (Funciona en HTTPS, localhost y file://)
  // ==========================================================================
  function sha256HexSync(str) {
    const utf8 = unescape(encodeURIComponent(String(str)));
    const rightRotate = (v, amt) => (v >>> amt) | (v << (32 - amt));
    const maxWord = Math.pow(2, 32);
    const words = [];
    const bitLen = utf8.length * 8;
    const hash = sha256HexSync._h || (sha256HexSync._h = []);
    const k = sha256HexSync._k || (sha256HexSync._k = []);

    if (hash.length === 0) {
      let primeCounter = 0;
      const isComp = {};
      for (let cand = 2; primeCounter < 64; cand++) {
        if (!isComp[cand]) {
          for (let i = 0; i < 313; i += cand) isComp[i] = cand;
          if (primeCounter < 8) hash[primeCounter] = (Math.pow(cand, 0.5) * maxWord) | 0;
          k[primeCounter++] = (Math.pow(cand, 1 / 3) * maxWord) | 0;
        }
      }
    }

    const h = hash.slice(0);
    let padStr = utf8 + '\x80';
    while ((padStr.length % 64) !== 56) padStr += '\x00';
    for (let i = 0; i < padStr.length; i++) {
      words[i >> 2] |= padStr.charCodeAt(i) << ((3 - (i % 4)) * 8);
    }
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen | 0;

    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldH = h.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = h[0];
        const e = h[4];
        const t1 = h[7]
          + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
          + ((e & h[5]) ^ ((~e) & h[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const t2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
          + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
        h.unshift((t1 + t2) | 0);
        h[4] = (h[4] + t1) | 0;
        h.pop();
      }
      for (let i = 0; i < 8; i++) h[i] = (h[i] + oldH[i]) | 0;
    }

    let out = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j >= 0; j--) {
        const b = (h[i] >> (j * 8)) & 255;
        out += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return out;
  }

  function normUserKey(name) {
    return String(name || '')
      .toLowerCase()
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ');
  }

  function hashUserPin(userName, rawPin) {
    const u = normUserKey(userName);
    const p = String(rawPin || '').trim();
    return 'sha256:' + sha256HexSync(`${PIN_SALT_PREFIX}:${u}:${p}`);
  }

  function hashRawPin(rawPin) {
    return sha256HexSync(String(rawPin || '').trim());
  }

  function esc(val) {
    return String(val ?? '').replace(/[&<>'"]/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    })[ch]);
  }

  function round2(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  }

  function fmtUsd(val) {
    const n = Number(val) || 0;
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtBs(val) {
    const n = Number(val) || 0;
    return 'Bs. ' + n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function todayYmd() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function normalizeRoleGroup(roleStr) {
    const r = String(roleStr || '').toLowerCase().trim();
    if (['admin', 'manager', 'jefe', 'jefa', 'direccion', 'dirección'].includes(r)) return 'admin';
    if (['ventas', 'recepcionista', 'mostrador', 'atencion', 'atención'].includes(r)) return 'ventas';
    return 'produccion';
  }

  function roleGroupToBackendRole(group, existingRole) {
    if (group === 'admin') {
      const ex = String(existingRole || '').toLowerCase().trim();
      return ['jefe', 'jefa', 'manager'].includes(ex) ? ex : 'manager';
    }
    if (group === 'ventas') return 'recepcionista';
    const ex = String(existingRole || '').toLowerCase().trim();
    return ex === 'trabajadora' ? 'trabajadora' : 'trabajador';
  }

  function getRoleMeta(roleOrGroup) {
    const g = ROLE_DEFS[roleOrGroup] ? roleOrGroup : normalizeRoleGroup(roleOrGroup);
    return ROLE_DEFS[g] || ROLE_DEFS.produccion;
  }

  function currentUserIsAdmin() {
    if (typeof isLead === 'function' && isLead()) return true;
    const sess = typeof state !== 'undefined' ? state.session : null;
    return normalizeRoleGroup(sess?.roleGroup || sess?.role || sess?.rol) === 'admin';
  }

  // ==========================================================================
  // 2. CONFIGURACIÓN PERSISTENTE v2 (LOCAL + SINCRONIZACIÓN GRACEFUL NUBE)
  // ==========================================================================
  function getDefaultV2Config() {
    const legacyTasa = parseFloat(typeof store !== 'undefined' ? store.get('pp_tasa_bcv', 0) : 0);
    return {
      schemaVersion: 2,
      brand: {
        name: 'Creaciones JJ — Ochoa & Risquez',
        shortName: 'Creaciones JJ',
        whatsapp: '584141646511',
        instagram: '@creacionesjj10',
        address: 'Urbanización El Soler, Lote 4, Calle 203, San Francisco, Zulia',
        deliveryNotes: 'Retiro en taller Lun-Vie 8AM-5PM | Sáb 9AM-1PM. Envíos nacionales MRW, Zoom, Tealca y Domesa.',
        christmasMode: true
      },
      rates: {
        houseRate: legacyTasa > 0 ? round2(legacyTasa) : 65.00,
        bcvUsd: 0,
        bcvEur: 0,
        bcvFechaValor: '',
        bcvSource: '',
        bcvUpdatedAt: ''
      },
      security: {
        autoLockMinutes: 0, // 0 = desactivado
        users: {} // normName -> { name, role, roleGroup, active, pinHash, updatedAt, updatedBy }
      },
      updatedAt: ''
    };
  }

  function getV2Config() {
    const def = getDefaultV2Config();
    try {
      const raw = JSON.parse(localStorage.getItem(V2_CONFIG_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return def;
      const merged = {
        schemaVersion: 2,
        brand: Object.assign({}, def.brand, raw.brand || {}),
        rates: Object.assign({}, def.rates, raw.rates || {}),
        security: {
          autoLockMinutes: Number(raw.security?.autoLockMinutes || 0),
          users: Object.assign({}, raw.security?.users || {})
        },
        updatedAt: raw.updatedAt || ''
      };
      // Sincronizar con tasa legacy si la casa no tiene valor válido
      const legacyTasa = parseFloat(typeof store !== 'undefined' ? store.get('pp_tasa_bcv', 0) : 0);
      if ((!merged.rates.houseRate || merged.rates.houseRate <= 0) && legacyTasa > 0) {
        merged.rates.houseRate = round2(legacyTasa);
      }
      return merged;
    } catch (e) {
      return def;
    }
  }

  function saveV2Config(cfg, pushCloud = true) {
    const next = Object.assign({}, getV2Config(), cfg || {});
    next.updatedAt = new Date().toISOString();
    localStorage.setItem(V2_CONFIG_KEY, JSON.stringify(next));

    // Mantener compatibilidad 100% con pp_tasa_bcv (Proveedores y Cierre Caja legacy)
    const rate = Number(next.rates?.houseRate || 0);
    if (rate > 0 && typeof store !== 'undefined') {
      store.set('pp_tasa_bcv', round2(rate));
    }
    updateHeaderRatePill();
    if (pushCloud) {
      syncAppConfigToCloud(next);
    }
    return next;
  }

  function getActiveHouseRate() {
    const cfg = getV2Config();
    const hr = Number(cfg.rates?.houseRate || 0);
    if (hr > 0) return hr;
    const bcv = Number(cfg.rates?.bcvUsd || 0);
    if (bcv > 0) return bcv;
    const legacy = parseFloat(typeof store !== 'undefined' ? store.get('pp_tasa_bcv', 0) : 0);
    return legacy > 0 ? legacy : 65.00;
  }

  async function syncAppConfigToCloud(cfg) {
    if (typeof api !== 'function' || !state?.session) return;
    if (v2State.cloudV2Supported === false) return;
    try {
      const res = await api('profile_save_app_config', {
        configJson: JSON.stringify(cfg)
      }, 15000);
      if (res && (res.ok || res.exito)) {
        v2State.cloudV2Supported = true;
      }
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('no reconocida')) {
        v2State.cloudV2Supported = false;
      }
    }
  }

  function mergeCloudAppConfig(remoteCfg) {
    if (!remoteCfg || typeof remoteCfg !== 'object') return;
    v2State.cloudV2Supported = true;
    const local = getV2Config();
    const remoteTs = remoteCfg.updatedAt ? new Date(remoteCfg.updatedAt).getTime() : 0;
    const localTs = local.updatedAt ? new Date(local.updatedAt).getTime() : 0;

    // Combinar usuarios de seguridad por timestamp individual
    const mergedUsers = Object.assign({}, local.security.users || {});
    const remoteUsers = (remoteCfg.security && remoteCfg.security.users) || {};
    Object.keys(remoteUsers).forEach((k) => {
      const ru = remoteUsers[k];
      const lu = mergedUsers[k];
      const rTime = ru?.updatedAt ? new Date(ru.updatedAt).getTime() : 0;
      const lTime = lu?.updatedAt ? new Date(lu.updatedAt).getTime() : 0;
      if (!lu || rTime >= lTime) {
        mergedUsers[k] = ru;
      }
    });

    const next = {
      schemaVersion: 2,
      brand: remoteTs >= localTs ? Object.assign({}, local.brand, remoteCfg.brand || {}) : local.brand,
      rates: remoteTs >= localTs ? Object.assign({}, local.rates, remoteCfg.rates || {}) : local.rates,
      security: {
        autoLockMinutes: remoteTs >= localTs
          ? Number(remoteCfg.security?.autoLockMinutes ?? local.security.autoLockMinutes)
          : local.security.autoLockMinutes,
        users: mergedUsers
      },
      updatedAt: remoteTs >= localTs ? (remoteCfg.updatedAt || local.updatedAt) : local.updatedAt
    };

    localStorage.setItem(V2_CONFIG_KEY, JSON.stringify(next));
    if (Number(next.rates?.houseRate) > 0 && typeof store !== 'undefined') {
      store.set('pp_tasa_bcv', round2(next.rates.houseRate));
    }
    updateHeaderRatePill();
  }

  // ==========================================================================
  // 3. CONSULTA BCV EN VIVO (HISTÓRICOS OFICIALES BCV $ + BCV € + FALLBACKS)
  //    Igual que Tiendas Yolo v32: prioriza última fecha valor publicada
  //    y JAMÁS sobrescribe la Tasa de la Casa sin acción manual.
  // ==========================================================================
  function pickLatestHistoricRate(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    let best = null;
    let bestFecha = '';
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (!item || typeof item !== 'object') continue;
      const avg = Number(item.promedio || item.venta || item.compra || 0);
      const fecha = String(item.fecha || '').slice(0, 10);
      if (avg > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        if (!best || fecha >= bestFecha) {
          best = { promedio: round2(avg), fecha };
          bestFecha = fecha;
        }
      }
    }
    return best;
  }

  function formatFechaValorVE(ymd) {
    const s = String(ymd || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
  }

  async function fetchLiveBcvRates(silent = false) {
    if (v2State.bcvFetching) return null;
    v2State.bcvFetching = true;
    const spinBtn = document.getElementById('jj-header-rate-refresh');
    if (spinBtn) spinBtn.classList.add('is-spinning');

    try {
      const fetchJson = async (url) => {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        try {
          const r = await fetch(url, { cache: 'no-cache', signal: ctrl.signal });
          clearTimeout(tid);
          if (!r.ok) return null;
          return await r.json();
        } catch (e) {
          clearTimeout(tid);
          return null;
        }
      };

      const [histUsdRaw, histEurRaw, curUsdRaw, curEurRaw] = await Promise.all([
        fetchJson('https://ve.dolarapi.com/v1/historicos/dolares/oficial'),
        fetchJson('https://ve.dolarapi.com/v1/historicos/euros/oficial'),
        fetchJson('https://ve.dolarapi.com/v1/dolares/oficial'),
        fetchJson('https://ve.dolarapi.com/v1/euros/oficial')
      ]);

      const histUsd = pickLatestHistoricRate(histUsdRaw);
      const histEur = pickLatestHistoricRate(histEurRaw);

      const curUsdVal = round2(Number(curUsdRaw?.promedio || curUsdRaw?.venta || curUsdRaw?.compra || 0));
      const curUsdFecha = String(curUsdRaw?.fechaActualizacion || '').slice(0, 10);
      const curEurVal = round2(Number(curEurRaw?.promedio || curEurRaw?.venta || curEurRaw?.compra || 0));
      const curEurFecha = String(curEurRaw?.fechaActualizacion || '').slice(0, 10);

      let usdVal = 0;
      let eurVal = 0;
      let fechaValor = '';
      let source = 'dolarapi';

      if (histUsd && (!curUsdFecha || histUsd.fecha >= curUsdFecha)) {
        usdVal = histUsd.promedio;
        fechaValor = histUsd.fecha;
        source = 'bcv.org.ve';
      } else if (curUsdVal > 1) {
        usdVal = curUsdVal;
        fechaValor = curUsdFecha;
        source = 'dolarapi';
      } else if (histUsd) {
        usdVal = histUsd.promedio;
        fechaValor = histUsd.fecha;
        source = 'bcv.org.ve';
      }

      if (histEur && (!curEurFecha || histEur.fecha >= curEurFecha)) {
        eurVal = histEur.promedio;
        if (!fechaValor) fechaValor = histEur.fecha;
      } else if (curEurVal > 1) {
        eurVal = curEurVal;
      } else if (histEur) {
        eurVal = histEur.promedio;
      }

      // Respaldo secundario si dolarapi falla
      if (usdVal <= 1) {
        const fbUsd = await fetchJson('https://open.er-api.com/v6/latest/USD');
        if (fbUsd?.rates?.VES > 1) {
          usdVal = round2(Number(fbUsd.rates.VES));
          source = 'er-api';
        }
      }
      if (eurVal <= 1) {
        const fbEur = await fetchJson('https://open.er-api.com/v6/latest/EUR');
        if (fbEur?.rates?.VES > 1) {
          eurVal = round2(Number(fbEur.rates.VES));
        }
      }

      if (usdVal > 1 || eurVal > 1) {
        const cfg = getV2Config();
        if (usdVal > 1) cfg.rates.bcvUsd = usdVal;
        if (eurVal > 1) cfg.rates.bcvEur = eurVal;
        if (fechaValor) cfg.rates.bcvFechaValor = fechaValor;
        cfg.rates.bcvSource = source;
        cfg.rates.bcvUpdatedAt = new Date().toISOString();
        saveV2Config(cfg, false);

        if (v2State.ratesPopoverOpen) renderRatesPopover();
        if (!silent) {
          const fvNote = fechaValor ? ` · Fecha valor ${formatFechaValorVE(fechaValor)}` : '';
          modernShowToast(`BCV actualizado: $ ${fmtBs(usdVal)}${eurVal > 1 ? ` · € ${fmtBs(eurVal)}` : ''}${fvNote}`, 'ok');
        }
        if (typeof render === 'function' && ['finances', 'reports', 'settings'].includes(state.screen)) {
          render();
        }
        return { usdVal, eurVal, fechaValor };
      }

      if (!silent) {
        modernShowToast('No se pudo obtener la tasa BCV en este momento. Puedes editar la Tasa de la Casa manualmente.', 'warn');
      }
      return null;
    } finally {
      v2State.bcvFetching = false;
      if (spinBtn) spinBtn.classList.remove('is-spinning');
    }
  }

  // ==========================================================================
  // 4. TOAST MODERNO (RETROCOMPATIBLE)
  // ==========================================================================
  let toastTimer = null;
  function modernShowToast(message, variant = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = String(message || '');
    el.className = 'toast show';
    if (variant && ['ok', 'warn', 'err', 'info'].includes(variant)) {
      el.classList.add('toast--' + variant);
    }
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3200);
  }
  window.showToast = modernShowToast;

  // ==========================================================================
  // 5. SEGURIDAD MODERNA: USUARIOS, ROLES, SHA-256 Y PANTALLA DE BLOQUEO
  // ==========================================================================
  function getMergedUsersList() {
    const cfg = getV2Config();
    const secUsers = cfg.security?.users || {};
    const map = {};

    // 1. Cargar usuarios desde Google Sheets (state.data.users)
    const sheetUsers = Array.isArray(state?.data?.users) ? state.data.users : [];
    sheetUsers.forEach((u) => {
      const name = String(u.name || u.nombre || '').trim();
      if (!name) return;
      const key = normUserKey(name);
      const role = String(u.role || u.rol || 'trabajador').toLowerCase().trim();
      map[key] = {
        key,
        name,
        role,
        roleGroup: normalizeRoleGroup(role),
        active: u.active !== false && u.activo !== false,
        pinHash: '',
        source: 'sheets'
      };
    });

    // 2. Superponer registros v2 (SHA-256 + roles actualizados)
    Object.keys(secUsers).forEach((k) => {
      const su = secUsers[k];
      if (!su || !su.name) return;
      const key = normUserKey(su.name);
      const existing = map[key] || {};
      const roleGroup = su.roleGroup || normalizeRoleGroup(su.role || existing.role);
      map[key] = {
        key,
        name: su.name || existing.name,
        role: su.role || roleGroupToBackendRole(roleGroup, existing.role),
        roleGroup,
        active: su.active !== undefined ? su.active !== false : (existing.active !== false),
        pinHash: su.pinHash || '',
        updatedAt: su.updatedAt || '',
        source: existing.source ? 'sheets+sha256' : 'local-sha256'
      };
    });

    // 3. Fallback si aún no hay usuarios cargados (primera carga offline)
    if (Object.keys(map).length === 0) {
      const defaults = [
        { name: 'Moises', role: 'manager', roleGroup: 'admin' },
        { name: 'Julieta', role: 'jefa', roleGroup: 'admin' },
        { name: 'Valentina', role: 'trabajadora', roleGroup: 'produccion' },
        { name: 'Jeanette', role: 'trabajadora', roleGroup: 'produccion' },
        { name: 'Camila', role: 'recepcionista', roleGroup: 'ventas' }
      ];
      defaults.forEach((d) => {
        const key = normUserKey(d.name);
        map[key] = Object.assign({ key, active: true, pinHash: '', source: 'default' }, d);
      });
    }

    return Object.values(map).sort((a, b) => {
      const order = { admin: 0, ventas: 1, produccion: 2 };
      const oa = order[a.roleGroup] ?? 9;
      const ob = order[b.roleGroup] ?? 9;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name);
    });
  }

  function findMergedUser(nameInput) {
    const q = normUserKey(nameInput);
    if (!q) return null;
    const list = getMergedUsersList();
    return (
      list.find((u) => u.key === q) ||
      list.find((u) => u.key.includes(q) || q.includes(u.key)) ||
      null
    );
  }

  function verifyLocalPinHash(userRec, rawPin) {
    if (!userRec || !userRec.pinHash) return false;
    const cleanPin = String(rawPin || '').trim();
    if (!cleanPin) return false;
    const expected = String(userRec.pinHash).trim();
    if (expected === hashUserPin(userRec.name, cleanPin)) return true;
    if (expected === hashRawPin(cleanPin)) return true;
    return false;
  }

  function sanitizeSessionObj(sess) {
    if (!sess || typeof sess !== 'object') return null;
    const clean = Object.assign({}, sess);
    delete clean.pin;
    delete clean.clave;
    const roleGroup = clean.roleGroup || normalizeRoleGroup(clean.role || clean.rol);
    clean.roleGroup = roleGroup;
    clean.role = roleGroupToBackendRole(roleGroup, clean.role || clean.rol);
    clean.rol = clean.role;
    return clean;
  }

  function renderLoginQuickProfiles() {
    const box = document.getElementById('jj-login-profiles');
    if (!box) return;
    const users = getMergedUsersList().filter((u) => u.active !== false);
    if (!users.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = users.map((u) => {
      const meta = getRoleMeta(u.roleGroup);
      return `
        <button type="button" class="jj-profile-chip" data-user-pick="${esc(u.name)}" onclick="window.JJModernV2.pickLoginUser('${esc(u.name)}')">
          <span class="jj-profile-chip-dot"></span>
          <span>${esc(u.name)}</span>
          <small style="opacity:0.65; font-size:10px;">${esc(meta.label.split(' ')[0])}</small>
        </button>
      `;
    }).join('');
  }

  function pickLoginUser(name) {
    const nameInp = document.getElementById('login-name');
    const pinInp = document.getElementById('login-pin');
    if (nameInp) nameInp.value = name;
    document.querySelectorAll('#jj-login-profiles .jj-profile-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-user-pick') === name);
    });
    if (pinInp) {
      pinInp.value = '';
      pinInp.focus();
    }
  }

  function toggleLoginPinEye() {
    const inp = document.getElementById('login-pin');
    const ic = document.getElementById('login-pin-eye-icon');
    if (!inp) return;
    const nextPwd = inp.type === 'password';
    inp.type = nextPwd ? 'text' : 'password';
    if (ic) ic.className = nextPwd ? 'fas fa-eye-slash' : 'fas fa-eye';
  }

  async function authenticateUser(nameVal, pinVal) {
    const cleanName = String(nameVal || '').trim();
    const cleanPin = String(pinVal || '').trim();
    if (!cleanName || !cleanPin) {
      throw new Error('Ingresa tu nombre de usuario y tu PIN personal.');
    }

    const userRec = findMergedUser(cleanName);
    if (userRec && userRec.active === false) {
      throw new Error(`El perfil "${userRec.name}" se encuentra desactivado.`);
    }

    // 1. Si el usuario tiene PIN SHA-256 configurado en v2, verificar criptográficamente primero
    if (userRec && userRec.pinHash) {
      if (!verifyLocalPinHash(userRec, cleanPin)) {
        throw new Error(`PIN incorrecto para ${userRec.name}. Verifica tu clave personal.`);
      }

      // Intentar obtener token en línea sin bloquear si está offline o si Code.gs aún es legacy
      let cloudSession = null;
      try {
        const res = await api('profile_login', {
          name: userRec.name,
          pin: cleanPin,
          pinHash: userRec.pinHash,
          rawHash: hashRawPin(cleanPin)
        }, 9000);
        if (res && res.session) cloudSession = res.session;
      } catch (e) {
        // Verificación local SHA-256 ya pasó; continuar en sesión segura verificada
      }

      const token = cloudSession?.token || btoa(unescape(encodeURIComponent(`${userRec.name}:${Date.now()}`)));
      return sanitizeSessionObj({
        name: userRec.name,
        nombre: userRec.name,
        role: userRec.role,
        rol: userRec.role,
        roleGroup: userRec.roleGroup,
        tipo: cloudSession?.tipo || userRec.role,
        token,
        authMethod: 'sha256'
      });
    }

    // 2. Fallback 100% compatible con Google Sheets (usuarios existentes antes de migrar a SHA-256)
    const res = await api('profile_login', { name: cleanName, pin: cleanPin });
    if (!res || !res.session) {
      throw new Error('Respuesta inválida del servidor al iniciar sesión.');
    }

    const cleanSess = sanitizeSessionObj(res.session);
    // Auto-registrar hash SHA-256 en el registro v2 (sin guardar nunca el PIN plano)
    const cfg = getV2Config();
    const key = normUserKey(cleanSess.name);
    cfg.security.users[key] = {
      name: cleanSess.name,
      role: cleanSess.role,
      roleGroup: cleanSess.roleGroup,
      active: true,
      pinHash: hashUserPin(cleanSess.name, cleanPin),
      updatedAt: new Date().toISOString(),
      updatedBy: cleanSess.name
    };
    saveV2Config(cfg, true);
    return cleanSess;
  }

  let isLoggingIn = false;
  function modernDoLogin(e) {
    if (e) {
      try { e.preventDefault(); e.stopPropagation(); } catch (errEv) {}
    }
    if (isLoggingIn) return false;

    const nameInput = document.getElementById('login-name');
    const pinInput = document.getElementById('login-pin');
    const errEl = document.getElementById('login-error');
    const btnEl = document.getElementById('login-btn-manual');

    const nameVal = (nameInput?.value || '').trim();
    const pinVal = (pinInput?.value || '').trim();

    if (!nameVal || !pinVal) {
      if (errEl) errEl.textContent = 'Ingresa tu nombre y tu PIN personal.';
      return false;
    }

    isLoggingIn = true;
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = 'Verificando SHA-256...';
    }
    if (errEl) errEl.textContent = '';

    authenticateUser(nameVal, pinVal).then((sess) => {
      isLoggingIn = false;
      state.session = sess;
      store.set('pp_profile_session', sess);
      v2State.locked = false;
      v2State.lastActivityTs = Date.now();
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = 'Iniciar sesión';
      }
      if (pinInput) pinInput.value = '';
      showWorkspace();
      render();
      refresh(false);
    }).catch((err) => {
      isLoggingIn = false;
      if (errEl) {
        errEl.textContent = err?.message || 'No se pudo iniciar sesión.';
        errEl.style.color = '#f87171';
      }
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = 'Iniciar sesión';
      }
    });

    return false;
  }

  // ---- PANTALLA DE BLOQUEO / CAMBIO RÁPIDO DE USUARIO ----
  function openLockScreen() {
    const overlay = document.getElementById('jj-lock-overlay');
    if (!overlay) return;
    v2State.locked = true;
    const activeName = state.session?.name || state.session?.nombre || '';
    const users = getMergedUsersList().filter((u) => u.active !== false);

    overlay.innerHTML = `
      <div class="jj-lock-card">
        <div class="jj-lock-avatar">
          <i class="fas fa-shield-halved"></i>
        </div>
        <h2>Sesión Bloqueada</h2>
        <p>Selecciona tu perfil e ingresa tu PIN personal (SHA-256) para continuar o cambiar de usuario.</p>

        <div class="jj-lock-users-grid" id="jj-lock-user-chips">
          ${users.map((u) => `
            <button type="button" class="jj-profile-chip ${normUserKey(u.name) === normUserKey(activeName) ? 'active' : ''}"
              onclick="window.JJModernV2.selectLockUser('${esc(u.name)}')">
              <span class="jj-profile-chip-dot"></span>
              <span>${esc(u.name)}</span>
            </button>
          `).join('')}
        </div>

        <form id="jj-lock-form" class="jj-lock-form" onsubmit="window.JJModernV2.handleLockUnlock(event)">
          <div>
            <label for="jj-lock-user-input">Usuario</label>
            <input id="jj-lock-user-input" type="text" value="${esc(activeName)}" autocomplete="off" required placeholder="Nombre del perfil" />
          </div>
          <div>
            <label for="jj-lock-pin-input">PIN Personal</label>
            <div class="jj-pin-field-wrap">
              <input id="jj-lock-pin-input" type="password" inputmode="numeric" autocomplete="off" required placeholder="Ingresa tu PIN" />
              <button type="button" class="jj-pin-eye-btn" onclick="const el=document.getElementById('jj-lock-pin-input'); el.type=el.type==='password'?'text':'password';" title="Mostrar u ocultar PIN">
                <i class="fas fa-eye"></i>
              </button>
            </div>
          </div>
          <div id="jj-lock-error" class="jj-lock-error"></div>
          <button type="submit" id="jj-lock-submit" class="jj-btn jj-btn--primary" style="width:100%; padding:12px;">
            <i class="fas fa-lock-open"></i> Desbloquear Taller
          </button>
          <button type="button" class="jj-login-btn-ghost" style="width:100%; padding:10px; border-radius:10px;" onclick="window.JJModernV2.exitFromLock()">
            <i class="fas fa-power-off"></i> Salir a Pantalla de Inicio
          </button>
        </form>
      </div>
    `;

    overlay.classList.add('is-open');
    setTimeout(() => {
      const pinEl = document.getElementById('jj-lock-pin-input');
      if (pinEl) pinEl.focus();
    }, 60);
  }

  function selectLockUser(name) {
    const inp = document.getElementById('jj-lock-user-input');
    const pin = document.getElementById('jj-lock-pin-input');
    if (inp) inp.value = name;
    document.querySelectorAll('#jj-lock-user-chips .jj-profile-chip').forEach((b) => {
      b.classList.toggle('active', b.textContent.trim() === name);
    });
    if (pin) {
      pin.value = '';
      pin.focus();
    }
  }

  async function handleLockUnlock(e) {
    if (e) e.preventDefault();
    const userVal = (document.getElementById('jj-lock-user-input')?.value || '').trim();
    const pinVal = (document.getElementById('jj-lock-pin-input')?.value || '').trim();
    const errEl = document.getElementById('jj-lock-error');
    const btn = document.getElementById('jj-lock-submit');

    if (errEl) errEl.textContent = '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Verificando...';
    }

    try {
      const prevUser = state.session?.name || '';
      const sess = await authenticateUser(userVal, pinVal);
      state.session = sess;
      store.set('pp_profile_session', sess);
      v2State.locked = false;
      v2State.lastActivityTs = Date.now();

      const overlay = document.getElementById('jj-lock-overlay');
      if (overlay) overlay.classList.remove('is-open');

      // Si cambió de usuario y el nuevo no es admin, sacarlo de pantallas restringidas
      if (!currentUserIsAdmin() && ['finances', 'providers', 'cash', 'reports'].includes(state.screen)) {
        state.screen = 'modules';
      }
      render();
      if (normUserKey(prevUser) !== normUserKey(sess.name)) {
        modernShowToast(`Sesión cambiada a ${sess.name} (${getRoleMeta(sess.roleGroup).label})`, 'ok');
        refresh(false);
      } else {
        modernShowToast('Sesión desbloqueada.', 'ok');
      }
    } catch (err) {
      if (errEl) errEl.textContent = err?.message || 'PIN incorrecto.';
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-lock-open"></i> Desbloquear Taller';
      }
    }
  }

  function exitFromLock() {
    const overlay = document.getElementById('jj-lock-overlay');
    if (overlay) overlay.classList.remove('is-open');
    v2State.locked = false;
    store.remove('pp_profile_session');
    state.session = null;
    showLogin(true);
    renderLoginQuickProfiles();
  }

  // ---- MODAL CAMBIO DE PIN INDIVIDUAL SHA-256 (PROPIO O ADMIN) ----
  function modernOpenChangePinModal(targetUserName = null) {
    const isTargetOther = Boolean(targetUserName && normUserKey(targetUserName) !== normUserKey(state.session?.name));
    if (isTargetOther && !currentUserIsAdmin()) {
      modernShowToast('Solo Admin / Dirección puede cambiar el PIN de otro usuario.', 'warn');
      return;
    }

    const userName = targetUserName || state.session?.name || state.session?.nombre || 'Usuario';
    const userRec = findMergedUser(userName);
    const hasExistingHash = Boolean(userRec && userRec.pinHash);

    openModal(`
      <div class="modal-head">
        <div>
          <h2 style="margin:0; display:flex; align-items:center; gap:8px;">
            <i class="fas fa-shield-halved" style="color:var(--jj-v2-accent);"></i>
            ${isTargetOther ? 'Asignar PIN Individual (SHA-256)' : 'Cambiar Mi PIN Personal'}
          </h2>
          <div style="font-size:12px; color:var(--text-muted); margin-top:3px;">
            Perfil: <strong>${esc(userName)}</strong> · Protección criptográfica SHA-256
          </div>
        </div>
        <button class="close-button" data-action="close">×</button>
      </div>

      <form id="jj-v2-pin-form" class="form-grid" style="margin-top:12px;">
        <div style="background:var(--jj-v2-accent-soft); border-left:4px solid var(--jj-v2-accent); padding:10px 12px; border-radius:8px; font-size:12px; line-height:1.45;">
          Tu PIN se almacena únicamente como huella <strong>SHA-256</strong>. Nunca se guarda ni muestra en texto plano.
        </div>

        ${!isTargetOther && hasExistingHash ? `
          <div class="jj-v2-field">
            <label for="jj-cur-pin">PIN Actual</label>
            <input type="password" id="jj-cur-pin" inputmode="numeric" maxlength="8" placeholder="Confirma tu PIN actual" required />
          </div>
        ` : ''}

        <div class="jj-v2-field">
          <label for="jj-new-pin">Nuevo PIN (4 a 8 dígitos)</label>
          <div class="jj-pin-field-wrap">
            <input type="password" id="jj-new-pin" inputmode="numeric" maxlength="8" placeholder="Ingresa nuevo PIN" required />
            <button type="button" class="jj-pin-eye-btn" style="color:var(--text-muted);" onclick="const a=document.getElementById('jj-new-pin'), b=document.getElementById('jj-conf-pin'); const t=a.type==='password'?'text':'password'; a.type=t; if(b) b.type=t;">
              <i class="fas fa-eye"></i>
            </button>
          </div>
        </div>

        <div class="jj-v2-field">
          <label for="jj-conf-pin">Confirmar Nuevo PIN</label>
          <input type="password" id="jj-conf-pin" inputmode="numeric" maxlength="8" placeholder="Repite el nuevo PIN" required />
        </div>

        <div id="jj-pin-form-err" style="display:none; color:#ef4444; font-size:12px; font-weight:700; padding:8px 10px; background:rgba(239,68,68,0.1); border-radius:8px;"></div>

        <div class="modal-footer" style="margin-top:8px;">
          <button type="button" class="jj-btn jj-btn--outline" data-action="close">Cancelar</button>
          <button type="submit" id="jj-pin-save-btn" class="jj-btn jj-btn--primary">
            <i class="fas fa-key"></i> Guardar PIN Cifrado
          </button>
        </div>
      </form>
    `);

    const form = document.getElementById('jj-v2-pin-form');
    if (!form) return;
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const errBox = document.getElementById('jj-pin-form-err');
      const curPin = (document.getElementById('jj-cur-pin')?.value || '').trim();
      const p1 = (document.getElementById('jj-new-pin')?.value || '').trim();
      const p2 = (document.getElementById('jj-conf-pin')?.value || '').trim();
      const showErr = (msg) => {
        if (errBox) {
          errBox.textContent = msg;
          errBox.style.display = 'block';
        }
      };

      if (!isTargetOther && hasExistingHash && !verifyLocalPinHash(userRec, curPin)) {
        return showErr('El PIN actual ingresado no es correcto.');
      }
      if (!/^\d{4,8}$/.test(p1)) {
        return showErr('El PIN debe tener entre 4 y 8 dígitos numéricos.');
      }
      if (p1 !== p2) {
        return showErr('La confirmación del PIN no coincide.');
      }

      const btn = document.getElementById('jj-pin-save-btn');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Cifrando y guardando...';
      }

      const newSaltedHash = hashUserPin(userName, p1);
      const newRawHash = hashRawPin(p1);

      // 1. Guardar hash SHA-256 en config local y sincronizar config nube
      const cfg = getV2Config();
      const key = normUserKey(userName);
      const prev = cfg.security.users[key] || {};
      const roleGroup = prev.roleGroup || userRec?.roleGroup || 'produccion';
      cfg.security.users[key] = {
        name: userRec?.name || userName,
        role: prev.role || userRec?.role || roleGroupToBackendRole(roleGroup),
        roleGroup,
        active: prev.active !== false,
        pinHash: newSaltedHash,
        updatedAt: new Date().toISOString(),
        updatedBy: state.session?.name || userName
      };
      saveV2Config(cfg, true);

      // 2. Actualizar también en Google Sheets (enviando hash SHA-256 para cero texto plano)
      try {
        await api('profile_change_pin', {
          user: userRec?.name || userName,
          newPin: newRawHash,
          pinHash: newSaltedHash,
          isHashed: true
        }, 12000);
      } catch (e) {
        // Si está offline o falla Sheets temporalmente, el hash local ya quedó guardado y activo
      }

      closeModal();
      modernShowToast(`PIN cifrado SHA-256 actualizado para ${userName}.`, 'ok');
      if (typeof render === 'function') render();
    });
  }

  function openNewUserV2Modal() {
    if (!currentUserIsAdmin()) {
      modernShowToast('Solo Admin / Dirección puede crear usuarios.', 'warn');
      return;
    }

    openModal(`
      <div class="modal-head">
        <div>
          <h2 style="margin:0; display:flex; align-items:center; gap:8px;">
            <i class="fas fa-user-plus" style="color:var(--jj-v2-accent);"></i> Nuevo Usuario con PIN SHA-256
          </h2>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
            Crea un perfil individual con permisos por rol y clave cifrada.
          </div>
        </div>
        <button class="close-button" data-action="close">×</button>
      </div>

      <form id="jj-v2-new-user-form" class="form-grid" style="margin-top:12px;">
        <div class="jj-v2-field">
          <label for="jj-nu-name">Nombre del Usuario</label>
          <input id="jj-nu-name" type="text" required placeholder="Ej. Valentina / Carlos" />
        </div>
        <div class="jj-v2-field">
          <label for="jj-nu-role">Rol y Permisos</label>
          <select id="jj-nu-role">
            <option value="admin">Admin / Dirección (Acceso Total)</option>
            <option value="produccion" selected>Producción / Taller (Mesa y Pedidos)</option>
            <option value="ventas">Ventas / Atención (Mostrador y Pedidos)</option>
          </select>
        </div>
        <div class="jj-v2-field">
          <label for="jj-nu-pin">PIN Personal Inicial (4 a 8 dígitos)</label>
          <input id="jj-nu-pin" type="password" inputmode="numeric" maxlength="8" required placeholder="Solo números (4 a 8 dígitos)" />
        </div>
        <div id="jj-nu-err" style="display:none; color:#ef4444; font-size:12px; font-weight:700;"></div>
        <div class="modal-footer">
          <button type="button" class="jj-btn jj-btn--outline" data-action="close">Cancelar</button>
          <button type="submit" id="jj-nu-submit" class="jj-btn jj-btn--primary">
            <i class="fas fa-check"></i> Crear Perfil
          </button>
        </div>
      </form>
    `);

    document.getElementById('jj-v2-new-user-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = (document.getElementById('jj-nu-name')?.value || '').trim();
      const roleGroup = document.getElementById('jj-nu-role')?.value || 'produccion';
      const pin = (document.getElementById('jj-nu-pin')?.value || '').trim();
      const errEl = document.getElementById('jj-nu-err');

      if (!name) {
        if (errEl) { errEl.textContent = 'Ingresa un nombre válido.'; errEl.style.display = 'block'; }
        return;
      }
      if (!/^\d{4,8}$/.test(pin)) {
        if (errEl) { errEl.textContent = 'El PIN debe contener entre 4 y 8 dígitos numéricos.'; errEl.style.display = 'block'; }
        return;
      }

      const btn = document.getElementById('jj-nu-submit');
      if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creando...'; }

      const backendRole = roleGroupToBackendRole(roleGroup);
      const saltedHash = hashUserPin(name, pin);
      const rawHash = hashRawPin(pin);

      const cfg = getV2Config();
      const key = normUserKey(name);
      cfg.security.users[key] = {
        name,
        role: backendRole,
        roleGroup,
        active: true,
        pinHash: saltedHash,
        updatedAt: new Date().toISOString(),
        updatedBy: state.session?.name || 'Admin'
      };
      saveV2Config(cfg, true);

      try {
        await api('profile_create_user', {
          name,
          role: backendRole,
          pin: rawHash,
          pinHash: saltedHash
        }, 12000);
      } catch (err) {
        // Persistido en configuración v2 local aunque la red falle
      }

      closeModal();
      modernShowToast(`Usuario "${name}" creado con PIN cifrado SHA-256.`, 'ok');
      render();
      refresh(false);
    });
  }

  async function updateUserRoleV2(userName, newGroup) {
    if (!currentUserIsAdmin()) return;
    const cfg = getV2Config();
    const key = normUserKey(userName);
    const existing = findMergedUser(userName) || { name: userName, active: true, pinHash: '' };
    const backendRole = roleGroupToBackendRole(newGroup, existing.role);

    cfg.security.users[key] = {
      name: existing.name,
      role: backendRole,
      roleGroup: newGroup,
      active: existing.active !== false,
      pinHash: existing.pinHash || '',
      updatedAt: new Date().toISOString(),
      updatedBy: state.session?.name || 'Admin'
    };
    saveV2Config(cfg, true);

    try {
      await api('profile_update_user_role', { name: existing.name, role: backendRole }, 10000);
    } catch (e) { /* graceful if legacy GAS */ }

    if (normUserKey(state.session?.name) === key) {
      state.session.role = backendRole;
      state.session.rol = backendRole;
      state.session.roleGroup = newGroup;
      store.set('pp_profile_session', state.session);
    }

    modernShowToast(`Rol de ${existing.name} actualizado a ${getRoleMeta(newGroup).label}.`, 'ok');
    render();
  }

  async function toggleUserActiveV2(userName, currentActive) {
    if (!currentUserIsAdmin()) return;
    const nextActive = !currentActive;
    const cfg = getV2Config();
    const key = normUserKey(userName);
    const existing = findMergedUser(userName) || { name: userName, role: 'trabajador', roleGroup: 'produccion', pinHash: '' };

    cfg.security.users[key] = {
      name: existing.name,
      role: existing.role,
      roleGroup: existing.roleGroup,
      active: nextActive,
      pinHash: existing.pinHash || '',
      updatedAt: new Date().toISOString(),
      updatedBy: state.session?.name || 'Admin'
    };
    saveV2Config(cfg, true);

    try {
      await api('profile_toggle_user', { name: existing.name, active: nextActive }, 10000);
    } catch (e) { /* graceful */ }

    modernShowToast(`Usuario ${existing.name} ${nextActive ? 'activado' : 'desactivado'}.`, nextActive ? 'ok' : 'warn');
    render();
  }

  // ==========================================================================
  // 6. PANEL DE FINANZAS MODERNO (MULTIDIVISA USD / Bs. + FLUJO + REPORTE Z)
  // ==========================================================================
  function getManualFinanceMovements() {
    try {
      const arr = JSON.parse(localStorage.getItem(V2_FINANCE_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveManualFinanceMovements(list) {
    const clean = Array.isArray(list) ? list : [];
    localStorage.setItem(V2_FINANCE_KEY, JSON.stringify(clean));
    return clean;
  }

  function mergeCloudFinanceMovements(remoteList) {
    if (!Array.isArray(remoteList) || remoteList.length === 0) return;
    v2State.cloudV2Supported = true;
    const local = getManualFinanceMovements();
    const map = {};
    local.forEach((m) => { if (m && m.id) map[m.id] = m; });
    remoteList.forEach((rm) => {
      if (!rm || !rm.id) return;
      if (!map[rm.id]) {
        map[rm.id] = {
          id: String(rm.id),
          fecha: String(rm.fecha || todayYmd()).slice(0, 10),
          tipo: String(rm.tipo || 'ingreso').toLowerCase() === 'egreso' ? 'egreso' : 'ingreso',
          categoria: String(rm.categoria || 'General'),
          concepto: String(rm.concepto || ''),
          montoUsd: round2(Number(rm.montoUsd || 0)),
          tasa: round2(Number(rm.tasa || getActiveHouseRate())),
          montoBs: round2(Number(rm.montoBs || 0)),
          metodoPago: String(rm.metodoPago || 'Divisa Efectivo'),
          referencia: String(rm.referencia || ''),
          registradoPor: String(rm.registradoPor || 'Sistema'),
          origen: 'manual',
          createdAt: rm.createdAt || new Date().toISOString()
        };
      }
    });
    const merged = Object.values(map).sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
    saveManualFinanceMovements(merged);
  }

  function dateMatchesPeriod(dateRaw, period) {
    if (period === 'todo') return true;
    const dStr = normalizeDateToYmd(dateRaw);
    if (!dStr) return false;
    const now = new Date();
    const todayStr = todayYmd();

    if (period === 'hoy') return dStr === todayStr;

    if (period === 'semana') {
      const day = now.getDay();
      const diffMon = day === 0 ? -6 : 1 - day;
      const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffMon);
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      const fromStr = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`;
      const toStr = `${sun.getFullYear()}-${String(sun.getMonth() + 1).padStart(2, '0')}-${String(sun.getDate()).padStart(2, '0')}`;
      return dStr >= fromStr && dStr <= toStr;
    }

    if (period === 'mes') {
      return dStr.slice(0, 7) === todayStr.slice(0, 7);
    }

    return true;
  }

  function normalizeDateToYmd(raw) {
    if (!raw) return '';
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    // Formato DD/MM/YYYY
    const dm = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dm) {
      return `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`;
    }
    const parsed = typeof safeParseDate === 'function' ? safeParseDate(raw) : new Date(raw);
    if (parsed && !isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    }
    return '';
  }

  function buildUnifiedFinanceEntries(includeProviders = true) {
    const activeRate = getActiveHouseRate();
    const entries = [];

    // 1. Movimientos manuales registrados en Finanzas v2
    getManualFinanceMovements().forEach((m) => {
      const usd = round2(Number(m.montoUsd || 0));
      const rate = Number(m.tasa) > 0 ? Number(m.tasa) : activeRate;
      const bs = Number(m.montoBs) > 0 ? round2(m.montoBs) : round2(usd * rate);
      entries.push({
        id: m.id,
        fecha: normalizeDateToYmd(m.fecha) || todayYmd(),
        tipo: m.tipo === 'egreso' ? 'egreso' : 'ingreso',
        origen: 'manual',
        categoria: m.categoria || (m.tipo === 'egreso' ? 'Egreso Operativo' : 'Ingreso Directo'),
        concepto: m.concepto || 'Movimiento registrado',
        metodoPago: m.metodoPago || 'Divisa Efectivo',
        referencia: m.referencia || '',
        responsable: m.registradoPor || 'Gerencia',
        montoUsd: usd,
        montoBs: bs,
        tasa: rate,
        editable: true
      });
    });

    // 2. Ingresos de pedidos finalizados con monto cobrado
    const finished = Array.isArray(state?.data?.finishedOrders) ? state.data.finishedOrders : [];
    finished.forEach((o) => {
      const est = String(o.estado || '').toLowerCase().trim();
      if (est === 'cancelado') return;
      const usd = round2(Number(o.costo || 0));
      if (usd <= 0) return;
      const fecha = normalizeDateToYmd(o.finProduccion || o.entrega) || todayYmd();
      entries.push({
        id: `ORD-${o.id}`,
        orderId: o.id,
        fecha,
        tipo: 'ingreso',
        origen: 'pedido',
        categoria: o.tipo || 'Pedido Taller',
        concepto: `${o.cliente || 'Cliente'}${o.motivo ? ` — ${o.motivo}` : ''} (${o.id})`,
        metodoPago: 'Pedido Taller',
        referencia: o.id,
        responsable: o.responsable || 'Taller',
        montoUsd: usd,
        montoBs: round2(usd * activeRate),
        tasa: activeRate,
        editable: false
      });
    });

    // 3. Abonos a proveedores (egresos reales registrados en módulo Proveedores)
    if (includeProviders && typeof getStoredProvidersData === 'function') {
      const invoices = getStoredProvidersData() || [];
      invoices.forEach((inv) => {
        const abonos = Array.isArray(inv.abonos) ? inv.abonos : [];
        abonos.forEach((ab, idx) => {
          const usd = round2(Number(ab.monto || 0));
          if (usd <= 0) return;
          const fecha = normalizeDateToYmd(ab.fecha || inv.fechaEntrega) || todayYmd();
          const moneda = String(ab.moneda || 'USD').toUpperCase();
          entries.push({
            id: `PROV-${inv.id}-${idx}`,
            providerInvoiceId: inv.id,
            fecha,
            tipo: 'egreso',
            origen: 'proveedor',
            categoria: 'Pago Proveedor',
            concepto: `Abono ${inv.proveedor || 'Proveedor'} (Nota ${inv.numeroNota || inv.id})`,
            metodoPago: moneda === 'BS' || moneda === 'VES' ? 'Pago Móvil' : 'Divisa Efectivo',
            referencia: ab.referencia || inv.numeroNota || '',
            responsable: ab.registradoPor || 'Gerencia',
            montoUsd: usd,
            montoBs: round2(usd * activeRate),
            tasa: activeRate,
            editable: false
          });
        });
      });
    }

    entries.sort((a, b) => {
      const cmp = String(b.fecha || '').localeCompare(String(a.fecha || ''));
      if (cmp !== 0) return cmp;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });

    return entries;
  }

  function getReceivablesSummary() {
    const allActive = (Array.isArray(state?.data?.allOrders) ? state.data.allOrders : []).filter((o) => {
      const est = String(o.estado || '').toLowerCase().trim();
      const cer = String(o.cerrado || '').toLowerCase().trim();
      return cer !== 'sí' && cer !== 'si' && est !== 'terminado' && est !== 'entregado' && est !== 'cancelado';
    });
    const priced = allActive.filter((o) => Number(o.costo || 0) > 0);
    const unpriced = allActive.filter((o) => Number(o.costo || 0) <= 0);
    const totalPendingUsd = round2(priced.reduce((s, o) => s + Number(o.costo || 0), 0));

    let providerDebtUsd = 0;
    let providerDebtCount = 0;
    if (typeof getStoredProvidersData === 'function') {
      const invs = getStoredProvidersData() || [];
      invs.forEach((i) => {
        const sal = Number(i.saldoPendiente || 0);
        if (sal > 0.01) {
          providerDebtUsd += sal;
          providerDebtCount++;
        }
      });
    }

    return {
      activeOrders: allActive,
      pricedCount: priced.length,
      unpricedCount: unpriced.length,
      totalPendingUsd,
      providerDebtUsd: round2(providerDebtUsd),
      providerDebtCount
    };
  }

  function computeFinanceSnapshot(period = v2State.finPeriod) {
    const rate = getActiveHouseRate();
    const allEntries = buildUnifiedFinanceEntries(v2State.finIncludeProviders);
    const periodEntries = allEntries.filter((e) => dateMatchesPeriod(e.fecha, period));

    const totalIngUsd = round2(periodEntries.filter((e) => e.tipo === 'ingreso').reduce((s, e) => s + e.montoUsd, 0));
    const totalEgrUsd = round2(periodEntries.filter((e) => e.tipo === 'egreso').reduce((s, e) => s + e.montoUsd, 0));
    const balanceUsd = round2(totalIngUsd - totalEgrUsd);

    const ingCount = periodEntries.filter((e) => e.tipo === 'ingreso').length;
    const egrCount = periodEntries.filter((e) => e.tipo === 'egreso').length;

    // Desglose por método de pago (solo ingresos y egresos)
    const byMethod = {};
    PAYMENT_METHODS.forEach((m) => {
      byMethod[m.id] = { label: m.label, icon: m.icon, ingresos: 0, egresos: 0, neto: 0 };
    });
    byMethod['Pedido Taller'] = { label: 'Pedidos Cerrados Taller', icon: 'fa-clipboard-check', ingresos: 0, egresos: 0, neto: 0 };

    periodEntries.forEach((e) => {
      const key = byMethod[e.metodoPago] ? e.metodoPago : 'Divisa Efectivo';
      if (e.tipo === 'ingreso') {
        byMethod[key].ingresos = round2(byMethod[key].ingresos + e.montoUsd);
      } else {
        byMethod[key].egresos = round2(byMethod[key].egresos + e.montoUsd);
      }
      byMethod[key].neto = round2(byMethod[key].ingresos - byMethod[key].egresos);
    });

    // Aplicar filtros interactivos (tipo, método, búsqueda)
    const q = normUserKey(v2State.finSearch);
    const filtered = periodEntries.filter((e) => {
      if (v2State.finType !== 'todos' && e.tipo !== v2State.finType) return false;
      if (v2State.finMethod !== 'todos' && e.metodoPago !== v2State.finMethod) return false;
      if (q) {
        const hay = normUserKey(`${e.fecha} ${e.categoria} ${e.concepto} ${e.metodoPago} ${e.referencia} ${e.responsable} ${e.montoUsd}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const receivables = getReceivablesSummary();

    return {
      rate,
      period,
      periodEntries,
      filtered,
      totalIngUsd,
      totalIngBs: round2(totalIngUsd * rate),
      totalEgrUsd,
      totalEgrBs: round2(totalEgrUsd * rate),
      balanceUsd,
      balanceBs: round2(balanceUsd * rate),
      ingCount,
      egrCount,
      byMethod,
      receivables
    };
  }

  function modernFinancesView() {
    if (!currentUserIsAdmin()) {
      return `
        <div class="jj-v2-container jj-v2-fade">
          <div class="jj-card-panel" style="text-align:center; padding:44px 20px;">
            <i class="fas fa-lock" style="font-size:34px; color:var(--jj-v2-crimson); margin-bottom:10px;"></i>
            <h2 style="margin:0 0 6px 0;">Acceso Restringido</h2>
            <p style="color:var(--jj-v2-text-muted); margin:0;">El Panel Financiero Multidivisa es exclusivo para <strong>Admin / Dirección</strong>.</p>
          </div>
        </div>
      `;
    }

    const cfg = getV2Config();
    const snap = computeFinanceSnapshot(v2State.finPeriod);
    const periodLabels = { hoy: 'Hoy', semana: 'Esta Semana', mes: 'Este Mes', todo: 'Todo el Histórico' };
    const bcvUsd = Number(cfg.rates?.bcvUsd || 0);
    const bcvEur = Number(cfg.rates?.bcvEur || 0);

    const desktopRows = snap.filtered.length
      ? snap.filtered.map((m) => {
          const isIng = m.tipo === 'ingreso';
          const originBadge = m.origen === 'pedido'
            ? '<span class="jj-badge jj-badge--sky"><i class="fas fa-box"></i> Pedido</span>'
            : (m.origen === 'proveedor'
              ? '<span class="jj-badge jj-badge--amber"><i class="fas fa-truck"></i> Proveedor</span>'
              : '<span class="jj-badge jj-badge--muted"><i class="fas fa-pen"></i> Caja</span>');

          const actionsHtml = m.editable
            ? `
              <div style="display:inline-flex; gap:5px;">
                <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.JJModernV2.openFinanceMovementModal('${esc(m.id)}')" title="Editar movimiento">
                  <i class="fas fa-pen"></i>
                </button>
                <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="color:var(--jj-v2-crimson);" onclick="window.JJModernV2.deleteFinanceMovement('${esc(m.id)}')" title="Eliminar movimiento">
                  <i class="fas fa-trash"></i>
                </button>
              </div>
            `
            : (m.orderId
              ? `<button type="button" class="jj-btn jj-btn--outline jj-btn--xs" data-action="detail" data-id="${esc(m.orderId)}" data-scope="finished"><i class="fas fa-eye"></i> Ver</button>`
              : (m.providerInvoiceId
                ? `<button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.openProviderInvoiceDetailModal && window.openProviderInvoiceDetailModal('${esc(m.providerInvoiceId)}')"><i class="fas fa-eye"></i> Nota</button>`
                : '—'));

          return `
            <tr>
              <td class="jj-mono" style="white-space:nowrap; font-size:12px;">${esc(m.fecha)}</td>
              <td>
                <span class="jj-badge ${isIng ? 'jj-badge--income' : 'jj-badge--expense'}">
                  <i class="fas ${isIng ? 'fa-arrow-down' : 'fa-arrow-up'}"></i>
                  ${isIng ? 'Ingreso' : 'Egreso'}
                </span>
              </td>
              <td>
                <div style="font-weight:700; color:var(--jj-v2-text);">${esc(m.concepto)}</div>
                <div style="font-size:11.5px; color:var(--jj-v2-text-muted); margin-top:2px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  ${originBadge}
                  <span>${esc(m.categoria)}</span>
                  ${m.referencia ? `<span>· Ref: ${esc(m.referencia)}</span>` : ''}
                  <span>· ${esc(m.responsable)}</span>
                </div>
              </td>
              <td style="white-space:nowrap; font-size:12px; font-weight:600;">${esc(m.metodoPago)}</td>
              <td class="jj-mono" style="text-align:right; font-weight:800; color:${isIng ? 'var(--jj-v2-emerald)' : 'var(--jj-v2-crimson)'}; white-space:nowrap;">
                ${isIng ? '+' : '-'}${fmtUsd(m.montoUsd)}
              </td>
              <td class="jj-mono" style="text-align:right; font-size:12px; color:var(--jj-v2-text-muted); white-space:nowrap;">
                ${fmtBs(m.montoBs)}
              </td>
              <td style="text-align:center;">${actionsHtml}</td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="7" style="text-align:center; padding:34px 16px; color:var(--jj-v2-text-muted);">No hay movimientos registrados para este filtro. Usa <strong>+ Registrar Movimiento</strong> para anotar ingresos o egresos de caja.</td></tr>`;

    const mobileCards = snap.filtered.length
      ? snap.filtered.map((m) => {
          const isIng = m.tipo === 'ingreso';
          return `
            <div class="jj-ledger-mcard">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                <div>
                  <span class="jj-badge ${isIng ? 'jj-badge--income' : 'jj-badge--expense'}">${isIng ? 'Ingreso' : 'Egreso'}</span>
                  <span class="jj-mono" style="font-size:11px; color:var(--jj-v2-text-muted); margin-left:6px;">${esc(m.fecha)}</span>
                </div>
                <div style="text-align:right;">
                  <div class="jj-mono" style="font-weight:800; font-size:15px; color:${isIng ? 'var(--jj-v2-emerald)' : 'var(--jj-v2-crimson)'};">
                    ${isIng ? '+' : '-'}${fmtUsd(m.montoUsd)}
                  </div>
                  <div class="jj-mono" style="font-size:11px; color:var(--jj-v2-text-muted);">${fmtBs(m.montoBs)}</div>
                </div>
              </div>
              <div style="font-weight:700; font-size:13.5px;">${esc(m.concepto)}</div>
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11.5px; color:var(--jj-v2-text-muted);">
                <span>${esc(m.metodoPago)} · ${esc(m.categoria)}${m.referencia ? ` · Ref: ${esc(m.referencia)}` : ''}</span>
                ${m.editable ? `
                  <div style="display:inline-flex; gap:6px;">
                    <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.JJModernV2.openFinanceMovementModal('${esc(m.id)}')">Editar</button>
                    <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="color:var(--jj-v2-crimson);" onclick="window.JJModernV2.deleteFinanceMovement('${esc(m.id)}')">Borrar</button>
                  </div>
                ` : ''}
              </div>
            </div>
          `;
        }).join('')
      : `<div style="text-align:center; padding:28px 12px; color:var(--jj-v2-text-muted);">Sin movimientos para este filtro.</div>`;

    const marginPct = snap.totalIngUsd > 0 ? Math.round((snap.balanceUsd / snap.totalIngUsd) * 100) : 0;

    return `
      <div id="jj-fin-root" class="jj-v2-container jj-v2-fade">
        <!-- CABECERA -->
        <div class="jj-v2-hero">
          <div class="jj-v2-hero-title">
            <div class="jj-v2-hero-icon" style="background:var(--jj-v2-emerald-soft); color:var(--jj-v2-emerald);">
              <i class="fas fa-chart-pie"></i>
            </div>
            <div>
              <h1>Finanzas Multidivisa &amp; Flujo de Caja</h1>
              <p>Control ejecutivo USD / Bs., movimientos diarios, cuentas por cobrar y Reporte Z — <strong>${periodLabels[v2State.finPeriod]}</strong></p>
            </div>
          </div>
          <div class="jj-v2-actions">
            <button type="button" class="jj-btn jj-btn--primary" onclick="window.JJModernV2.openFinanceMovementModal()">
              <i class="fas fa-plus-circle"></i> Registrar Movimiento
            </button>
            <button type="button" class="jj-btn jj-btn--wa" onclick="window.JJModernV2.openReportZModal()">
              <i class="fab fa-whatsapp"></i> Reporte Z / Cierre
            </button>
            <button type="button" class="jj-btn jj-btn--outline" onclick="navigate('cash')" title="Ir a Arqueos de Turno">
              <i class="fas fa-cash-register"></i> Arqueos
            </button>
          </div>
        </div>

        <!-- TIRA DE TASA ACTIVA Y REFERENCIA BCV -->
        <div class="jj-fin-rate-strip">
          <div class="jj-fin-rate-pills">
            <span class="jj-rate-chip jj-rate-chip--active">
              <i class="fas fa-coins"></i>
              Tasa de la Casa: <strong class="jj-mono">${fmtBs(snap.rate)} / $</strong>
            </span>
            <span class="jj-rate-chip">
              <i class="fas fa-landmark"></i>
              Ref. BCV $: <strong class="jj-mono">${bcvUsd > 0 ? fmtBs(bcvUsd) : 'Sin consultar'}</strong>
            </span>
            ${bcvEur > 0 ? `
              <span class="jj-rate-chip">
                Ref. BCV €: <strong class="jj-mono">${fmtBs(bcvEur)}</strong>
              </span>
            ` : ''}
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.JJModernV2.fetchLiveBcvRates(false)">
              <i class="fas fa-sync-alt"></i> Consultar BCV
            </button>
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.JJModernV2.openSettingsTab('tasas')">
              <i class="fas fa-sliders"></i> Editar Tasa
            </button>
          </div>
        </div>

        <!-- KPI STRIP EJECUTIVO (4 TARJETAS DUAL-CURRENCY) -->
        <div class="jj-kpi-grid">
          <div class="jj-kpi-card jj-kpi-card--income">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Ingresos (${periodLabels[v2State.finPeriod]})</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-emerald-soft); color:var(--jj-v2-emerald);">
                <i class="fas fa-arrow-trend-up"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:var(--jj-v2-emerald);">${fmtUsd(snap.totalIngUsd)}</div>
            <div class="jj-kpi-bs">${fmtBs(snap.totalIngBs)}</div>
            <div class="jj-kpi-foot">
              <span>${snap.ingCount} registro(s) de entrada</span>
            </div>
          </div>

          <div class="jj-kpi-card jj-kpi-card--expense">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Egresos (${periodLabels[v2State.finPeriod]})</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-crimson-soft); color:var(--jj-v2-crimson);">
                <i class="fas fa-arrow-trend-down"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:var(--jj-v2-crimson);">${fmtUsd(snap.totalEgrUsd)}</div>
            <div class="jj-kpi-bs">${fmtBs(snap.totalEgrBs)}</div>
            <div class="jj-kpi-foot">
              <span>${snap.egrCount} salida(s) registradas</span>
            </div>
          </div>

          <div class="jj-kpi-card jj-kpi-card--balance">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Balance Neto</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-sky-soft); color:var(--jj-v2-sky);">
                <i class="fas fa-scale-balanced"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:${snap.balanceUsd >= 0 ? 'var(--jj-v2-sky)' : 'var(--jj-v2-crimson)'};">
              ${snap.balanceUsd >= 0 ? '+' : '-'}${fmtUsd(Math.abs(snap.balanceUsd))}
            </div>
            <div class="jj-kpi-bs">${snap.balanceUsd >= 0 ? '' : '-'}${fmtBs(Math.abs(snap.balanceBs))}</div>
            <div class="jj-kpi-foot">
              <span>Margen operativo: <strong>${marginPct}%</strong></span>
            </div>
          </div>

          <div class="jj-kpi-card jj-kpi-card--pending" style="cursor:pointer;" onclick="window.JJModernV2.openPendingReceivablesModal()" title="Clic para ver cuentas por cobrar y pedidos pendientes">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Por Cobrar / Taller</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-amber-soft); color:var(--jj-v2-amber);">
                <i class="fas fa-hourglass-half"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:var(--jj-v2-amber);">${fmtUsd(snap.receivables.totalPendingUsd)}</div>
            <div class="jj-kpi-bs">${fmtBs(round2(snap.receivables.totalPendingUsd * snap.rate))}</div>
            <div class="jj-kpi-foot">
              <span>${snap.receivables.pricedCount} cotizados · ${snap.receivables.unpricedCount} sin monto</span>
              <i class="fas fa-chevron-right"></i>
            </div>
          </div>
        </div>

        ${snap.receivables.providerDebtUsd > 0 ? `
          <div style="background:var(--jj-v2-amber-soft); border:1px solid rgba(217,119,6,0.3); border-radius:12px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:12.5px;">
            <span>
              <i class="fas fa-truck-loading" style="color:var(--jj-v2-amber); margin-right:6px;"></i>
              <strong>Cuentas por Pagar a Proveedores:</strong>
              <span class="jj-mono" style="font-weight:800;">${fmtUsd(snap.receivables.providerDebtUsd)}</span>
              (${fmtBs(round2(snap.receivables.providerDebtUsd * snap.rate))}) en ${snap.receivables.providerDebtCount} nota(s) pendiente(s).
            </span>
            <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="navigate('providers')">
              Ver Proveedores <i class="fas fa-arrow-right"></i>
            </button>
          </div>
        ` : ''}

        <!-- RESUMEN POR MÉTODO DE PAGO -->
        <div class="jj-card-panel">
          <div class="jj-panel-head">
            <h3><i class="fas fa-wallet" style="color:var(--jj-v2-accent);"></i> Distribución por Método de Pago (${periodLabels[v2State.finPeriod]})</h3>
          </div>
          <div class="jj-methods-grid">
            ${Object.keys(snap.byMethod).map((mKey) => {
              const item = snap.byMethod[mKey];
              if (mKey === 'Pedido Taller' && item.ingresos === 0) return '';
              return `
                <div class="jj-method-card">
                  <small><i class="fas ${item.icon}" style="margin-right:4px; color:var(--jj-v2-accent);"></i>${esc(item.label)}</small>
                  <strong style="color:${item.neto >= 0 ? 'var(--jj-v2-text)' : 'var(--jj-v2-crimson)'};">
                    ${item.neto >= 0 ? '' : '-'}${fmtUsd(Math.abs(item.neto))}
                  </strong>
                  <span class="jj-mono" style="font-size:11px; color:var(--jj-v2-text-muted);">
                    ${fmtBs(round2(Math.abs(item.neto) * snap.rate))}
                  </span>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- BARRA DE FILTROS INTERACTIVOS -->
        <div class="jj-filter-bar">
          <div class="jj-filter-row">
            <div class="jj-pill-group" role="group" aria-label="Periodo">
              ${['hoy', 'semana', 'mes', 'todo'].map((p) => `
                <button type="button" class="jj-pill-btn ${v2State.finPeriod === p ? 'active' : ''}" onclick="window.JJModernV2.setFinFilter('period', '${p}')">
                  ${periodLabels[p]}
                </button>
              `).join('')}
            </div>

            <div class="jj-pill-group" role="group" aria-label="Tipo de movimiento">
              <button type="button" class="jj-pill-btn ${v2State.finType === 'todos' ? 'active' : ''}" onclick="window.JJModernV2.setFinFilter('type', 'todos')">Todos</button>
              <button type="button" class="jj-pill-btn ${v2State.finType === 'ingreso' ? 'active' : ''}" onclick="window.JJModernV2.setFinFilter('type', 'ingreso')">Ingresos</button>
              <button type="button" class="jj-pill-btn ${v2State.finType === 'egreso' ? 'active' : ''}" onclick="window.JJModernV2.setFinFilter('type', 'egreso')">Egresos</button>
            </div>
          </div>

          <div class="jj-filter-row">
            <div class="jj-search-input-wrap">
              <i class="fas fa-search"></i>
              <input type="search" id="jj-fin-search-input" value="${esc(v2State.finSearch)}"
                placeholder="Buscar cliente, concepto, referencia o categoría..."
                oninput="window.JJModernV2.setFinSearch(this.value)" />
            </div>

            <select class="jj-select-compact" onchange="window.JJModernV2.setFinFilter('method', this.value)" aria-label="Filtrar método de pago">
              <option value="todos" ${v2State.finMethod === 'todos' ? 'selected' : ''}>Todos los métodos</option>
              ${PAYMENT_METHODS.map((m) => `<option value="${esc(m.id)}" ${v2State.finMethod === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
              <option value="Pedido Taller" ${v2State.finMethod === 'Pedido Taller' ? 'selected' : ''}>Pedidos Cerrados Taller</option>
            </select>

            <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; color:var(--jj-v2-text-soft); cursor:pointer;">
              <input type="checkbox" ${v2State.finIncludeProviders ? 'checked' : ''} onchange="window.JJModernV2.setFinFilter('providers', this.checked)" />
              Incluir abonos proveedores
            </label>
          </div>
        </div>

        <!-- LIBRO DIARIO / FLUJO DE CAJA -->
        <div class="jj-card-panel">
          <div class="jj-panel-head">
            <h2><i class="fas fa-list-ul" style="color:var(--jj-v2-accent);"></i> Flujo de Caja Detallado (${snap.filtered.length})</h2>
            <span style="font-size:12px; color:var(--jj-v2-text-muted);">
              Tasa aplicada: <strong class="jj-mono">${fmtBs(snap.rate)}</strong>
            </span>
          </div>

          <div class="jj-table-wrap jj-ledger-desktop">
            <table class="jj-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Tipo</th>
                  <th>Concepto &amp; Detalle</th>
                  <th>Método</th>
                  <th style="text-align:right;">Monto ($)</th>
                  <th style="text-align:right;">Equiv. (Bs.)</th>
                  <th style="text-align:center;">Acciones</th>
                </tr>
              </thead>
              <tbody>${desktopRows}</tbody>
            </table>
          </div>

          <div class="jj-ledger-mobile">
            ${mobileCards}
          </div>
        </div>
      </div>
    `;
  }

  function setFinFilter(kind, value) {
    if (kind === 'period') v2State.finPeriod = value;
    if (kind === 'type') v2State.finType = value;
    if (kind === 'method') v2State.finMethod = value;
    if (kind === 'providers') v2State.finIncludeProviders = Boolean(value);
    render();
  }

  let finSearchTimer = null;
  function setFinSearch(val) {
    v2State.finSearch = String(val || '');
    if (finSearchTimer) clearTimeout(finSearchTimer);
    finSearchTimer = setTimeout(() => {
      const activeEl = document.getElementById('jj-fin-search-input');
      const caret = activeEl ? activeEl.selectionStart : null;
      render();
      const after = document.getElementById('jj-fin-search-input');
      if (after && caret !== null) {
        after.focus();
        after.setSelectionRange(caret, caret);
      }
    }, 180);
  }

  // ---- MODAL: REGISTRAR / EDITAR MOVIMIENTO FINANCIERO ----
  function openFinanceMovementModal(editId = null) {
    if (!currentUserIsAdmin()) return;
    const list = getManualFinanceMovements();
    const editing = editId ? list.find((x) => x.id === editId) : null;
    const rate = editing?.tasa || getActiveHouseRate();
    const initialType = editing?.tipo || 'ingreso';
    const cats = initialType === 'egreso' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;

    openModal(`
      <div class="modal-head">
        <div>
          <h2 style="margin:0; display:flex; align-items:center; gap:8px;">
            <i class="fas fa-money-bill-transfer" style="color:var(--jj-v2-accent);"></i>
            ${editing ? 'Editar Movimiento de Caja' : 'Registrar Movimiento de Caja'}
          </h2>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
            Tasa de referencia activa: <strong class="jj-mono">${fmtBs(rate)} / $</strong>
          </div>
        </div>
        <button class="close-button" data-action="close">×</button>
      </div>

      <form id="jj-fin-move-form" class="form-grid" style="margin-top:12px;">
        <div class="jj-pill-group" style="width:100%; justify-content:stretch;">
          <button type="button" id="jj-fm-type-ing" class="jj-pill-btn ${initialType === 'ingreso' ? 'active' : ''}" style="flex:1;" onclick="window.JJModernV2.switchModalMoveType('ingreso')">
            <i class="fas fa-arrow-down" style="color:var(--jj-v2-emerald);"></i> Ingreso (+)
          </button>
          <button type="button" id="jj-fm-type-egr" class="jj-pill-btn ${initialType === 'egreso' ? 'active' : ''}" style="flex:1;" onclick="window.JJModernV2.switchModalMoveType('egreso')">
            <i class="fas fa-arrow-up" style="color:var(--jj-v2-crimson);"></i> Egreso (-)
          </button>
        </div>
        <input type="hidden" id="jj-fm-type" value="${esc(initialType)}" />

        <div class="jj-form-2col">
          <div class="jj-v2-field">
            <label for="jj-fm-usd">Monto en Dólares ($ USD)</label>
            <input type="number" id="jj-fm-usd" class="jj-mono" step="0.01" min="0.01" required
              value="${editing ? Number(editing.montoUsd).toFixed(2) : ''}"
              placeholder="Ej. 25.00" oninput="window.JJModernV2.syncMoveBsPreview()" />
          </div>
          <div class="jj-v2-field">
            <label for="jj-fm-date">Fecha</label>
            <input type="date" id="jj-fm-date" required value="${esc(editing?.fecha || todayYmd())}" />
          </div>
        </div>

        <!-- Calculadora en vivo Bs -> $ -->
        <div class="jj-bs-calc-box">
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; font-weight:700; color:var(--jj-v2-accent-dark);">
            <span><i class="fas fa-calculator"></i> Conversor Rápido Bs. → $ USD</span>
            <span id="jj-fm-bs-preview" class="jj-mono" style="color:var(--jj-v2-text-muted);">
              Equiv: ${fmtBs(editing ? editing.montoBs : 0)}
            </span>
          </div>
          <div class="jj-form-2col">
            <input type="number" id="jj-fm-bs-input" class="jj-mono" step="0.01" min="0" placeholder="Monto en Bs. (opcional)"
              oninput="window.JJModernV2.convertBsToMoveUsd()" style="padding:8px 10px; border-radius:8px; border:1px solid var(--jj-v2-border-strong); background:var(--jj-v2-surface); color:var(--jj-v2-text); font-size:13px;" />
            <input type="number" id="jj-fm-rate" class="jj-mono" step="0.01" min="0.01" value="${Number(rate).toFixed(2)}"
              oninput="window.JJModernV2.syncMoveBsPreview()" style="padding:8px 10px; border-radius:8px; border:1px solid var(--jj-v2-border-strong); background:var(--jj-v2-surface); color:var(--jj-v2-text); font-size:13px;" title="Tasa Bs./$" />
          </div>
        </div>

        <div class="jj-form-2col">
          <div class="jj-v2-field">
            <label for="jj-fm-method">Método de Pago</label>
            <select id="jj-fm-method">
              ${PAYMENT_METHODS.map((m) => `<option value="${esc(m.id)}" ${editing?.metodoPago === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
            </select>
          </div>
          <div class="jj-v2-field">
            <label for="jj-fm-cat">Categoría</label>
            <select id="jj-fm-cat">
              ${cats.map((c) => `<option value="${esc(c)}" ${editing?.categoria === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="jj-v2-field">
          <label for="jj-fm-concept">Concepto / Descripción</label>
          <input type="text" id="jj-fm-concept" required value="${esc(editing?.concepto || '')}" placeholder="Ej. Venta mostrador topper 15 años / Compra cartulina glitter" />
        </div>

        <div class="jj-v2-field">
          <label for="jj-fm-ref">Referencia / Nro. Comprobante (opcional)</label>
          <input type="text" id="jj-fm-ref" value="${esc(editing?.referencia || '')}" placeholder="Ej. Ref. Pago Móvil 482910" />
        </div>

        <div class="modal-footer" style="margin-top:6px;">
          <button type="button" class="jj-btn jj-btn--outline" data-action="close">Cancelar</button>
          <button type="submit" class="jj-btn jj-btn--primary">
            <i class="fas fa-floppy-disk"></i> ${editing ? 'Guardar Cambios' : 'Registrar Movimiento'}
          </button>
        </div>
      </form>
    `);

    document.getElementById('jj-fin-move-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const tipo = document.getElementById('jj-fm-type')?.value === 'egreso' ? 'egreso' : 'ingreso';
      const montoUsd = round2(parseFloat(document.getElementById('jj-fm-usd')?.value || '0'));
      const tasaVal = round2(parseFloat(document.getElementById('jj-fm-rate')?.value || String(getActiveHouseRate())));
      const fecha = document.getElementById('jj-fm-date')?.value || todayYmd();
      const metodoPago = document.getElementById('jj-fm-method')?.value || 'Divisa Efectivo';
      const categoria = document.getElementById('jj-fm-cat')?.value || 'General';
      const concepto = (document.getElementById('jj-fm-concept')?.value || '').trim();
      const referencia = (document.getElementById('jj-fm-ref')?.value || '').trim();

      if (!montoUsd || montoUsd <= 0 || !concepto) {
        modernShowToast('Ingresa un monto válido y un concepto.', 'warn');
        return;
      }

      const effRate = tasaVal > 0 ? tasaVal : getActiveHouseRate();
      const record = {
        id: editing ? editing.id : ('FIN-' + Date.now()),
        fecha,
        tipo,
        categoria,
        concepto,
        montoUsd,
        tasa: effRate,
        montoBs: round2(montoUsd * effRate),
        metodoPago,
        referencia,
        registradoPor: editing?.registradoPor || state.session?.name || 'Gerencia',
        origen: 'manual',
        createdAt: editing?.createdAt || new Date().toISOString()
      };

      const moves = getManualFinanceMovements();
      const idx = moves.findIndex((x) => x.id === record.id);
      if (idx >= 0) moves[idx] = record;
      else moves.unshift(record);
      saveManualFinanceMovements(moves);

      closeModal();
      modernShowToast(`${tipo === 'ingreso' ? 'Ingreso' : 'Egreso'} de ${fmtUsd(montoUsd)} guardado.`, 'ok');
      render();

      // Sincronización silenciosa con Google Sheets v2 si está disponible
      if (v2State.cloudV2Supported !== false) {
        try {
          const res = await api('profile_save_finance_movement', { movement: record }, 12000);
          if (res && (res.ok || res.exito)) v2State.cloudV2Supported = true;
        } catch (err) {
          if (String(err?.message || '').toLowerCase().includes('no reconocida')) {
            v2State.cloudV2Supported = false;
          }
        }
      }
    });
  }

  function switchModalMoveType(tipo) {
    const tInput = document.getElementById('jj-fm-type');
    const bIng = document.getElementById('jj-fm-type-ing');
    const bEgr = document.getElementById('jj-fm-type-egr');
    const catSel = document.getElementById('jj-fm-cat');
    if (tInput) tInput.value = tipo;
    if (bIng) bIng.classList.toggle('active', tipo === 'ingreso');
    if (bEgr) bEgr.classList.toggle('active', tipo === 'egreso');
    if (catSel) {
      const list = tipo === 'egreso' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
      catSel.innerHTML = list.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    }
  }

  function convertBsToMoveUsd() {
    const bs = parseFloat(document.getElementById('jj-fm-bs-input')?.value || '0');
    const rate = parseFloat(document.getElementById('jj-fm-rate')?.value || '0') || getActiveHouseRate();
    const usdInp = document.getElementById('jj-fm-usd');
    const prev = document.getElementById('jj-fm-bs-preview');
    if (bs > 0 && rate > 0) {
      const usd = round2(bs / rate);
      if (usdInp) usdInp.value = usd.toFixed(2);
      if (prev) prev.textContent = `Equiv: ${fmtBs(bs)}`;
    }
  }

  function syncMoveBsPreview() {
    const usd = parseFloat(document.getElementById('jj-fm-usd')?.value || '0');
    const rate = parseFloat(document.getElementById('jj-fm-rate')?.value || '0') || getActiveHouseRate();
    const prev = document.getElementById('jj-fm-bs-preview');
    if (prev) prev.textContent = `Equiv: ${fmtBs(round2((usd > 0 ? usd : 0) * rate))}`;
  }

  async function deleteFinanceMovement(id) {
    if (!currentUserIsAdmin()) return;
    if (!confirm('¿Eliminar este movimiento de caja de forma permanente?')) return;
    const moves = getManualFinanceMovements().filter((x) => x.id !== id);
    saveManualFinanceMovements(moves);
    modernShowToast('Movimiento eliminado.', 'warn');
    render();
    if (v2State.cloudV2Supported !== false) {
      try {
        await api('profile_delete_finance_movement', { id }, 10000);
      } catch (e) { /* graceful */ }
    }
  }

  // ---- MODAL: CUENTAS POR COBRAR / PEDIDOS ACTIVOS PENDIENTES ----
  function openPendingReceivablesModal() {
    const rec = getReceivablesSummary();
    const rate = getActiveHouseRate();

    openModal(`
      <div class="modal-head">
        <div>
          <h2 style="margin:0; display:flex; align-items:center; gap:8px;">
            <i class="fas fa-hourglass-half" style="color:var(--jj-v2-amber);"></i> Cuentas por Cobrar / Taller Activo
          </h2>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
            Total estimado por cobrar: <strong class="jj-mono">${fmtUsd(rec.totalPendingUsd)}</strong> (${fmtBs(round2(rec.totalPendingUsd * rate))})
          </div>
        </div>
        <button class="close-button" data-action="close">×</button>
      </div>

      <div style="max-height:55vh; overflow-y:auto; display:flex; flex-direction:column; gap:8px; margin-top:10px;">
        ${rec.activeOrders.length ? rec.activeOrders.map((o) => `
          <div class="jj-user-row" style="padding:10px 12px;">
            <div>
              <strong style="font-size:13px;">${esc(o.cliente)}</strong>
              <span class="jj-mono" style="font-size:11px; color:var(--jj-v2-text-muted); margin-left:6px;">${esc(o.id)}</span>
              <div style="font-size:11.5px; color:var(--jj-v2-text-muted);">${esc(o.tipo)} · ${esc(o.estado)} · ${esc(o.responsable)}</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="jj-mono" style="font-weight:800; color:${Number(o.costo) > 0 ? 'var(--jj-v2-emerald)' : 'var(--jj-v2-amber)'};">
                ${Number(o.costo) > 0 ? fmtUsd(o.costo) : 'Sin monto'}
              </span>
              <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="closeModal(); window.detailById && window.detailById('${esc(o.id)}');">
                Abrir
              </button>
            </div>
          </div>
        `).join('') : '<div style="text-align:center; padding:24px; color:var(--jj-v2-text-muted);">No hay pedidos activos pendientes por cobrar.</div>'}
      </div>

      <div class="modal-footer" style="margin-top:12px;">
        <button type="button" class="jj-btn jj-btn--outline" data-action="close">Cerrar</button>
      </div>
    `);
  }

  // ---- REPORTE Z / CIERRE DE CAJA 1 CLIC PARA WHATSAPP ----
  function buildReportZText(period = 'hoy') {
    const cfg = getV2Config();
    const snap = computeFinanceSnapshot(period);
    const periodNames = { hoy: 'HOY (' + todayYmd() + ')', semana: 'SEMANA ACTUAL', mes: 'MES ACTUAL', todo: 'HISTÓRICO COMPLETO' };
    const nowStr = new Date().toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
    const brandName = cfg.brand?.name || 'Creaciones JJ';
    const bcvUsd = Number(cfg.rates?.bcvUsd || 0);

    const methodLines = Object.keys(snap.byMethod)
      .map((k) => {
        const it = snap.byMethod[k];
        if (it.ingresos === 0 && it.egresos === 0) return '';
        return `• ${it.label}: +${fmtUsd(it.ingresos)}${it.egresos > 0 ? ` / -${fmtUsd(it.egresos)}` : ''} (Neto ${fmtUsd(it.neto)})`;
      })
      .filter(Boolean);

    // Arqueos de turno del período si existen
    const closes = typeof getStoredCashCloses === 'function'
      ? (getStoredCashCloses() || []).filter((c) => dateMatchesPeriod(c.fecha, period))
      : [];

    const lines = [
      `*${brandName.toUpperCase()} — REPORTE Z / CIERRE DE CAJA*`,
      `Período: ${periodNames[period] || period}`,
      `Emitido: ${nowStr} · Por: ${state.session?.name || 'Dirección'}`,
      `Tasa Casa: ${fmtBs(snap.rate)} / $${bcvUsd > 0 ? ` | Ref. BCV: ${fmtBs(bcvUsd)}` : ''}`,
      `────────────────────────`,
      `*RESUMEN FINANCIERO*`,
      `Ingresos Totales: ${fmtUsd(snap.totalIngUsd)} (${fmtBs(snap.totalIngBs)})`,
      `Egresos Totales: ${fmtUsd(snap.totalEgrUsd)} (${fmtBs(snap.totalEgrBs)})`,
      `*Balance Neto:* ${snap.balanceUsd >= 0 ? '+' : '-'}${fmtUsd(Math.abs(snap.balanceUsd))} (${fmtBs(Math.abs(snap.balanceBs))})`,
      ``,
      `*DESGLOSE POR MÉTODO DE PAGO*`,
      ...(methodLines.length ? methodLines : ['• Sin movimientos en este período.']),
      ``,
      `*CARTERA & TALLER*`,
      `• Por cobrar (pedidos activos): ${fmtUsd(snap.receivables.totalPendingUsd)} (${snap.receivables.pricedCount} pedidos cotizados)`,
      `• Por pagar (proveedores): ${fmtUsd(snap.receivables.providerDebtUsd)} (${snap.receivables.providerDebtCount} notas)`
    ];

    if (closes.length > 0) {
      lines.push('', `*ARQUEOS DE TURNO REGISTRADOS (${closes.length})*`);
      closes.slice(0, 5).forEach((c) => {
        lines.push(`• ${c.fecha} (${c.turno || 'Turno'}): ${fmtUsd(c.totalDiaUSD || 0)} / ${fmtBs(c.totalDiaBs || 0)}`);
      });
    }

    lines.push('────────────────────────', `Generado desde Creaciones JJ v${V2_VERSION}`);
    return lines.join('\n');
  }

  function openReportZModal(initialPeriod = null) {
    const period = initialPeriod || v2State.finPeriod || 'hoy';
    const text = buildReportZText(period);

    openModal(`
      <div class="modal-head">
        <div>
          <h2 style="margin:0; display:flex; align-items:center; gap:8px;">
            <i class="fab fa-whatsapp" style="color:#16a34a;"></i> Reporte Z / Cierre de Caja
          </h2>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
            Resumen ejecutivo listo para enviar por WhatsApp o imprimir.
          </div>
        </div>
        <button class="close-button" data-action="close">×</button>
      </div>

      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px;">
        ${['hoy', 'semana', 'mes', 'todo'].map((p) => `
          <button type="button" class="jj-btn ${period === p ? 'jj-btn--primary' : 'jj-btn--outline'} jj-btn--xs"
            onclick="window.JJModernV2.openReportZModal('${p}')">
            ${p === 'hoy' ? 'Hoy' : (p === 'semana' ? 'Semana' : (p === 'mes' ? 'Mes' : 'Todo'))}
          </button>
        `).join('')}
      </div>

      <pre id="jj-reportz-preview" class="jj-reportz-pre">${esc(text)}</pre>

      <div class="modal-footer" style="flex-wrap:wrap;">
        <button type="button" class="jj-btn jj-btn--outline" onclick="window.JJModernV2.copyReportZ()">
          <i class="fas fa-copy"></i> Copiar Texto
        </button>
        <button type="button" class="jj-btn jj-btn--outline" onclick="window.JJModernV2.printReportZ()">
          <i class="fas fa-print"></i> Imprimir
        </button>
        <button type="button" class="jj-btn jj-btn--wa" onclick="window.JJModernV2.sendReportZWhatsApp()">
          <i class="fab fa-whatsapp"></i> Enviar por WhatsApp
        </button>
      </div>
    `);
  }

  function copyReportZ() {
    const txt = document.getElementById('jj-reportz-preview')?.textContent || '';
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => modernShowToast('Reporte Z copiado al portapapeles.', 'ok'));
    } else {
      const ta = document.createElement('textarea');
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      modernShowToast('Reporte Z copiado.', 'ok');
    }
  }

  function sendReportZWhatsApp() {
    const txt = document.getElementById('jj-reportz-preview')?.textContent || '';
    if (!txt) return;
    const cfg = getV2Config();
    const phone = String(cfg.brand?.whatsapp || '').replace(/\D/g, '');
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(txt)}`
      : `https://wa.me/?text=${encodeURIComponent(txt)}`;
    window.open(url, '_blank');
  }

  function printReportZ() {
    const txt = document.getElementById('jj-reportz-preview')?.textContent || '';
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Reporte Z — Creaciones JJ</title><style>body{font-family:monospace;padding:24px;white-space:pre-wrap;line-height:1.6;color:#111;max-width:520px;margin:0 auto;}@media print{button{display:none;}}</style></head><body>${esc(txt)}<br/><br/><button onclick="window.print()" style="padding:8px 18px;font-weight:bold;cursor:pointer;">Imprimir / Guardar PDF</button></body></html>`);
    win.document.close();
  }

  // ==========================================================================
  // 7. CENTRO DE CONFIGURACIÓN RENOVADO CON 4 PESTAÑAS
  // ==========================================================================
  function openSettingsTab(tabName) {
    v2State.cfgTab = tabName || 'negocio';
    if (state.screen !== 'settings') {
      navigate('settings');
    } else {
      render();
    }
  }

  function modernSettingsView() {
    const cfg = getV2Config();
    const admin = currentUserIsAdmin();
    const activeTab = v2State.cfgTab || 'negocio';
    const userKey = state.session?.name || state.session?.nombre || 'default';
    const waTmpl = store.get(`pp_whatsapp_template_${userKey}`, state.waTemplate || 'Hola {cliente}, tu pedido de {tipo} ({motivo}) ya se encuentra listo para entrega en Creaciones JJ.');

    let tabBody = '';
    if (activeTab === 'negocio') tabBody = renderCfgTabNegocio(cfg, waTmpl, admin);
    else if (activeTab === 'tasas') tabBody = renderCfgTabTasas(cfg, admin);
    else if (activeTab === 'seguridad') tabBody = renderCfgTabSeguridad(cfg, admin);
    else tabBody = renderCfgTabNube(cfg, admin);

    return `
      <div id="jj-cfg-root" class="jj-v2-container jj-v2-fade">
        <div class="jj-v2-hero">
          <div class="jj-v2-hero-title">
            <div class="jj-v2-hero-icon" style="background:var(--jj-v2-accent-soft); color:var(--jj-v2-accent);">
              <i class="fas fa-sliders"></i>
            </div>
            <div>
              <h1>Centro de Configuración</h1>
              <p>Marca, tasas de cambio, seguridad SHA-256 por roles y respaldos del sistema (v${V2_VERSION}).</p>
            </div>
          </div>
          <div class="jj-v2-actions">
            <button type="button" class="jj-btn jj-btn--outline" onclick="window.JJModernV2.openLockScreen()">
              <i class="fas fa-user-lock"></i> Bloquear / Cambiar Usuario
            </button>
            <button type="button" class="jj-btn jj-btn--primary" onclick="window.openChangePinModal()">
              <i class="fas fa-key"></i> Mi PIN
            </button>
          </div>
        </div>

        <!-- PESTAÑAS -->
        <div class="jj-cfg-tabs" role="tablist">
          <button type="button" class="jj-cfg-tab-btn ${activeTab === 'negocio' ? 'active' : ''}" onclick="window.JJModernV2.openSettingsTab('negocio')">
            <i class="fas fa-store"></i> Negocio y Marca
          </button>
          <button type="button" class="jj-cfg-tab-btn ${activeTab === 'tasas' ? 'active' : ''}" onclick="window.JJModernV2.openSettingsTab('tasas')">
            <i class="fas fa-coins"></i> Tasas de Cambio
          </button>
          <button type="button" class="jj-cfg-tab-btn ${activeTab === 'seguridad' ? 'active' : ''}" onclick="window.JJModernV2.openSettingsTab('seguridad')">
            <i class="fas fa-shield-halved"></i> Usuarios y Seguridad
          </button>
          <button type="button" class="jj-cfg-tab-btn ${activeTab === 'nube' ? 'active' : ''}" onclick="window.JJModernV2.openSettingsTab('nube')">
            <i class="fas fa-cloud"></i> Nube, Respaldos y Sistema
          </button>
        </div>

        ${tabBody}
      </div>
    `;
  }

  function renderCfgTabNegocio(cfg, waTmpl, admin) {
    const motivos = state.frequentMotivos || [];
    const types = state.frequentTypes || [];
    const providers = typeof getProviderList === 'function' ? getProviderList() : [];

    return `
      <div class="jj-cfg-grid">
        <!-- Datos del Negocio -->
        <div class="jj-cfg-card jj-cfg-card--full">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-building" style="color:var(--jj-v2-accent);"></i> Identidad Comercial y Contacto</h3>
            ${!admin ? '<span class="jj-badge jj-badge--muted">Solo lectura</span>' : ''}
          </div>
          <form id="jj-cfg-brand-form" onsubmit="window.JJModernV2.saveBrandSettings(event)" style="display:flex; flex-direction:column; gap:12px;">
            <div class="jj-form-2col">
              <div class="jj-v2-field">
                <label for="cfg-brand-name">Nombre del Negocio</label>
                <input id="cfg-brand-name" type="text" value="${esc(cfg.brand.name)}" ${!admin ? 'disabled' : ''} required />
              </div>
              <div class="jj-v2-field">
                <label for="cfg-brand-wa">WhatsApp Oficial (con código país)</label>
                <input id="cfg-brand-wa" type="text" class="jj-mono" value="${esc(cfg.brand.whatsapp)}" ${!admin ? 'disabled' : ''} placeholder="584141646511" />
              </div>
              <div class="jj-v2-field">
                <label for="cfg-brand-ig">Instagram</label>
                <input id="cfg-brand-ig" type="text" value="${esc(cfg.brand.instagram)}" ${!admin ? 'disabled' : ''} placeholder="@creacionesjj10" />
              </div>
              <div class="jj-v2-field">
                <label for="cfg-brand-addr">Dirección del Taller</label>
                <input id="cfg-brand-addr" type="text" value="${esc(cfg.brand.address)}" ${!admin ? 'disabled' : ''} />
              </div>
            </div>
            <div class="jj-v2-field">
              <label for="cfg-brand-notes">Notas de Entrega y Condiciones</label>
              <textarea id="cfg-brand-notes" rows="2" ${!admin ? 'disabled' : ''}>${esc(cfg.brand.deliveryNotes)}</textarea>
            </div>
            ${admin ? `
              <div style="display:flex; justify-content:flex-end;">
                <button type="submit" class="jj-btn jj-btn--primary">
                  <i class="fas fa-floppy-disk"></i> Guardar Datos de Marca
                </button>
              </div>
            ` : ''}
          </form>
        </div>

        <!-- Plantilla WhatsApp -->
        <div class="jj-cfg-card">
          <div class="jj-cfg-card-head">
            <h3><i class="fab fa-whatsapp" style="color:#16a34a;"></i> Plantilla de Aviso WhatsApp</h3>
          </div>
          <div class="jj-v2-field">
            <label for="setting-whatsapp-template">Mensaje al cliente (Variables: {cliente}, {tipo}, {motivo}, {id})</label>
            <textarea id="setting-whatsapp-template" rows="3">${esc(waTmpl)}</textarea>
          </div>
          <div style="display:flex; justify-content:flex-end;">
            <button type="button" class="jj-btn jj-btn--emerald jj-btn--sm" onclick="window.saveWhatsAppTemplate()">
              <i class="fas fa-check"></i> Guardar Plantilla
            </button>
          </div>
        </div>

        <!-- Tema y Apariencia -->
        <div class="jj-cfg-card">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-palette" style="color:var(--jj-v2-violet);"></i> Apariencia y Tema</h3>
          </div>
          <div class="jj-switch-row">
            <div>
              <strong style="font-size:13px; color:var(--jj-v2-text); display:flex; align-items:center; gap:6px;">
                <i class="fas fa-snowflake" style="color:#dc2626;"></i> Ambiente Navideño (Gorrito + Fondo festivo)
              </strong>
              <div style="font-size:11.5px; color:var(--jj-v2-text-muted); margin-top:2px;">
                Activa el gorrito vectorial en el logo y los motivos navideños del fondo; al desactivar se mantiene el patrón creativo puro.
              </div>
            </div>
            <label class="jj-switch" title="Activar o desactivar Ambiente Navideño">
              <input type="checkbox" ${cfg.brand.christmasMode !== false ? 'checked' : ''} onchange="window.JJModernV2.toggleChristmasMode(this.checked)" />
              <span class="jj-switch-slider"></span>
            </label>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="toggleTheme()">
              <i class="fas fa-circle-half-stroke"></i> Alternar Claro / Oscuro
            </button>
            <button type="button" class="jj-btn jj-btn--sm" style="background:#1e3a8a; color:#fff;" onclick="setPresetTheme('blue')">Azul Real</button>
            <button type="button" class="jj-btn jj-btn--sm" style="background:#065f46; color:#fff;" onclick="setPresetTheme('emerald')">Esmeralda</button>
            <button type="button" class="jj-btn jj-btn--sm" style="background:#581c87; color:#fff;" onclick="setPresetTheme('purple')">Púrpura</button>
            <button type="button" class="jj-btn jj-btn--sm" style="background:#78350f; color:#fff;" onclick="setPresetTheme('amber')">Ámbar</button>
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="resetDefaultTheme()">Restablecer</button>
          </div>
        </div>

        <!-- Catálogos del Taller (Motivos, Tipos y Proveedores preservados) -->
        <div class="jj-cfg-card jj-cfg-card--full">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-layer-group" style="color:var(--jj-v2-sky);"></i> Catálogos del Taller (Motivos, Servicios y Proveedores)</h3>
          </div>

          <div class="jj-form-2col">
            <div>
              <label style="font-size:11px; font-weight:800; color:var(--jj-v2-text-muted); text-transform:uppercase; display:block; margin-bottom:6px;">
                Motivos y Temáticas (${motivos.length})
              </label>
              <div style="display:flex; gap:6px; margin-bottom:8px;">
                <input type="text" id="new-motivo-input" placeholder="+ Nuevo motivo" style="flex:1; padding:7px 10px; border-radius:8px; border:1px solid var(--jj-v2-border-strong); background:var(--jj-v2-surface-2); color:var(--jj-v2-text); font-size:12.5px;" />
                <button type="button" class="jj-btn jj-btn--primary jj-btn--sm" onclick="window.addMotivoFromSettings()">Añadir</button>
              </div>
              <div id="motivos-chips-container" style="display:flex; flex-wrap:wrap; gap:6px; max-height:140px; overflow-y:auto;">
                ${motivos.map((m) => `
                  <span class="jj-badge jj-badge--sky">
                    ${esc(m)}
                    <button type="button" onclick="window.deleteMotivoFromSettings('${esc(m)}')" style="background:none; border:none; color:var(--jj-v2-crimson); cursor:pointer; font-weight:800; padding:0 0 0 3px;">×</button>
                  </span>
                `).join('') || '<span style="font-size:12px; color:var(--jj-v2-text-muted);">Sin motivos registrados.</span>'}
              </div>
            </div>

            <div>
              <label style="font-size:11px; font-weight:800; color:var(--jj-v2-text-muted); text-transform:uppercase; display:block; margin-bottom:6px;">
                Tipos de Trabajo (${types.length})
              </label>
              <div style="display:flex; gap:6px; margin-bottom:8px;">
                <input type="text" id="new-tipo-input" placeholder="+ Nuevo tipo de trabajo" style="flex:1; padding:7px 10px; border-radius:8px; border:1px solid var(--jj-v2-border-strong); background:var(--jj-v2-surface-2); color:var(--jj-v2-text); font-size:12.5px;" />
                <button type="button" class="jj-btn jj-btn--primary jj-btn--sm" onclick="window.addTipoFromSettings()">Añadir</button>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px; max-height:140px; overflow-y:auto;">
                ${types.map((t) => `<span class="jj-badge jj-badge--amber">${esc(t)}</span>`).join('') || '<span style="font-size:12px; color:var(--jj-v2-text-muted);">Sin tipos personalizados.</span>'}
              </div>
            </div>
          </div>

          ${admin ? `
            <div style="margin-top:6px; padding-top:12px; border-top:1px solid var(--jj-v2-border);">
              <label style="font-size:11px; font-weight:800; color:var(--jj-v2-text-muted); text-transform:uppercase; display:block; margin-bottom:6px;">
                Proveedores para OCR y Notas de Entrega (${providers.length})
              </label>
              <div style="display:flex; gap:6px; margin-bottom:8px; max-width:440px;">
                <input type="text" id="new-provider-input" placeholder="+ Agregar proveedor" style="flex:1; padding:7px 10px; border-radius:8px; border:1px solid var(--jj-v2-border-strong); background:var(--jj-v2-surface-2); color:var(--jj-v2-text); font-size:12.5px;" />
                <button type="button" class="jj-btn jj-btn--emerald jj-btn--sm" onclick="window.addProvider()">Agregar</button>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px;">
                ${providers.map((p) => `
                  <span class="jj-badge jj-badge--muted">
                    ${esc(p)}
                    <button type="button" onclick="window.removeProvider('${esc(p)}')" style="background:none; border:none; color:var(--jj-v2-crimson); cursor:pointer; font-weight:800; padding:0 0 0 3px;">×</button>
                  </span>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderCfgTabTasas(cfg, admin) {
    const houseRate = getActiveHouseRate();
    const bcvUsd = Number(cfg.rates?.bcvUsd || 0);
    const bcvEur = Number(cfg.rates?.bcvEur || 0);
    const updLabel = cfg.rates?.bcvUpdatedAt
      ? new Date(cfg.rates.bcvUpdatedAt).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' })
      : 'Sin consultar aún';

    return `
      <div class="jj-cfg-grid">
        <div class="jj-cfg-card jj-cfg-card--full">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-coins" style="color:var(--jj-v2-accent);"></i> Control de Tasas de Cambio (Bs. / $)</h3>
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.JJModernV2.fetchLiveBcvRates(false)">
              <i class="fas fa-sync-alt"></i> Consultar BCV en Vivo
            </button>
          </div>

          <div class="jj-rate-hero-box">
            <div class="jj-rate-metric-card jj-rate-metric-card--primary">
              <span class="jj-kpi-label">Tasa de la Casa (Activa)</span>
              <div class="jj-rate-metric-val">${fmtBs(houseRate)}</div>
              <small style="font-size:11.5px; color:var(--jj-v2-text-muted);">Sincronizada con Finanzas, Proveedores y Cierre Caja.</small>
            </div>
            <div class="jj-rate-metric-card">
              <span class="jj-kpi-label">Referencia BCV Dólar ($)</span>
              <div class="jj-rate-metric-val">${bcvUsd > 0 ? fmtBs(bcvUsd) : '—'}</div>
              <small style="font-size:11px; color:var(--jj-v2-text-muted);">Actualizado: ${esc(updLabel)}</small>
              ${admin && bcvUsd > 0 ? `
                <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="margin-top:4px; align-self:flex-start;" onclick="window.JJModernV2.applyBcvAsHouseRate(${bcvUsd})">
                  Aplicar como Tasa de la Casa
                </button>
              ` : ''}
            </div>
            <div class="jj-rate-metric-card">
              <span class="jj-kpi-label">Referencia BCV Euro (€)</span>
              <div class="jj-rate-metric-val">${bcvEur > 0 ? fmtBs(bcvEur) : '—'}</div>
              <small style="font-size:11px; color:var(--jj-v2-text-muted);">Fuente: ve.dolarapi.com (solo referencial)</small>
              ${admin && bcvEur > 0 ? `
                <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="margin-top:4px; align-self:flex-start;" onclick="window.JJModernV2.applyBcvAsHouseRate(${bcvEur})">
                  Aplicar Euro BCV
                </button>
              ` : ''}
            </div>
          </div>

          ${admin ? `
            <form onsubmit="window.JJModernV2.saveHouseRateForm(event)" style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap; padding-top:8px;">
              <div class="jj-v2-field" style="flex:1; min-width:200px; max-width:320px;">
                <label for="cfg-house-rate-input">Editar Tasa de la Casa (Bs. por 1 USD)</label>
                <input id="cfg-house-rate-input" type="number" class="jj-mono" step="0.01" min="0.01" required value="${houseRate.toFixed(2)}" />
              </div>
              <button type="submit" class="jj-btn jj-btn--primary" style="height:42px;">
                <i class="fas fa-check"></i> Guardar Tasa
              </button>
            </form>
          ` : '<p style="font-size:12px; color:var(--jj-v2-text-muted); margin:0;">Solo Admin / Dirección puede modificar la tasa de cambio oficial del taller.</p>'}
        </div>

        <!-- Conversor instantáneo -->
        <div class="jj-cfg-card jj-cfg-card--full">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-calculator" style="color:var(--jj-v2-sky);"></i> Conversor Rápido ($ USD ↔ Bs.)</h3>
          </div>
          <div class="jj-form-2col">
            <div class="jj-v2-field">
              <label for="jj-conv-usd">Dólares ($ USD)</label>
              <input id="jj-conv-usd" type="number" class="jj-mono" step="0.01" value="10.00" oninput="window.JJModernV2.runQuickConverter('usd')" />
            </div>
            <div class="jj-v2-field">
              <label for="jj-conv-bs">Bolívares (Bs. @ ${houseRate.toFixed(2)})</label>
              <input id="jj-conv-bs" type="number" class="jj-mono" step="0.01" value="${(10 * houseRate).toFixed(2)}" oninput="window.JJModernV2.runQuickConverter('bs')" />
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderCfgTabSeguridad(cfg, admin) {
    const users = getMergedUsersList();
    const myName = state.session?.name || state.session?.nombre || 'Usuario';
    const myMeta = getRoleMeta(state.session?.roleGroup || state.session?.role);
    const autoLock = Number(cfg.security?.autoLockMinutes || 0);

    return `
      <div class="jj-cfg-grid">
        <!-- Mi Sesión -->
        <div class="jj-cfg-card">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-user-shield" style="color:var(--jj-v2-accent);"></i> Mi Sesión Activa</h3>
            <span class="jj-badge ${myMeta.badgeClass}">${esc(myMeta.label)}</span>
          </div>
          <div style="font-size:13px; color:var(--jj-v2-text-soft); line-height:1.5;">
            Conectado como <strong>${esc(myName)}</strong>.<br/>
            ${esc(myMeta.desc)}
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="jj-btn jj-btn--primary jj-btn--sm" onclick="window.openChangePinModal()">
              <i class="fas fa-key"></i> Cambiar Mi PIN (SHA-256)
            </button>
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.JJModernV2.openLockScreen()">
              <i class="fas fa-lock"></i> Bloquear Pantalla
            </button>
          </div>
        </div>

        <!-- Bloqueo por inactividad -->
        <div class="jj-cfg-card">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-clock" style="color:var(--jj-v2-violet);"></i> Bloqueo Automático</h3>
          </div>
          <div class="jj-v2-field">
            <label for="cfg-autolock-sel">Bloquear pantalla tras inactividad</label>
            <select id="cfg-autolock-sel" onchange="window.JJModernV2.saveAutoLock(this.value)" ${!admin ? 'disabled' : ''}>
              <option value="0" ${autoLock === 0 ? 'selected' : ''}>Desactivado (solo manual)</option>
              <option value="15" ${autoLock === 15 ? 'selected' : ''}>15 minutos</option>
              <option value="30" ${autoLock === 30 ? 'selected' : ''}>30 minutos</option>
              <option value="60" ${autoLock === 60 ? 'selected' : ''}>60 minutos</option>
            </select>
          </div>
          <p style="font-size:12px; color:var(--jj-v2-text-muted); margin:0;">
            Atajo rápido de teclado: <strong>Alt + L</strong> para bloquear instantáneamente.
          </p>
        </div>

        <!-- Gestión del Equipo y PINs Individuales -->
        <div class="jj-cfg-card jj-cfg-card--full">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-users-gear" style="color:var(--jj-v2-sky);"></i> Equipo, Roles y PINs Individuales (SHA-256)</h3>
            ${admin ? `
              <button type="button" class="jj-btn jj-btn--primary jj-btn--sm" onclick="window.JJModernV2.openNewUserV2Modal()">
                <i class="fas fa-user-plus"></i> Nuevo Usuario
              </button>
            ` : ''}
          </div>

          <div style="display:flex; flex-direction:column; gap:10px;">
            ${users.map((u) => {
              const rMeta = getRoleMeta(u.roleGroup);
              const initials = u.name.split(' ').map((w) => w[0] || '').join('').slice(0, 2).toUpperCase() || 'JJ';
              const isMe = normUserKey(u.name) === normUserKey(myName);
              return `
                <div class="jj-user-row">
                  <div class="jj-user-meta">
                    <div class="jj-user-avatar-sm">${esc(initials)}</div>
                    <div>
                      <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                        <strong style="font-size:13.5px;">${esc(u.name)}</strong>
                        ${isMe ? '<span class="jj-badge jj-badge--income">Tú</span>' : ''}
                        <span class="jj-badge ${rMeta.badgeClass}">${esc(rMeta.label)}</span>
                        <span class="jj-badge ${u.pinHash ? 'jj-badge--income' : 'jj-badge--muted'}">
                          <i class="fas ${u.pinHash ? 'fa-shield-halved' : 'fa-cloud'}"></i>
                          ${u.pinHash ? 'PIN SHA-256' : 'PIN Sheets'}
                        </span>
                      </div>
                      <div style="font-size:11.5px; color:var(--jj-v2-text-muted); margin-top:2px;">
                        Estado: <strong style="color:${u.active ? 'var(--jj-v2-emerald)' : 'var(--jj-v2-crimson)'};">${u.active ? 'Activo' : 'Desactivado'}</strong>
                      </div>
                    </div>
                  </div>

                  ${admin ? `
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      <select class="jj-select-compact" style="padding:5px 8px; font-size:11.5px;"
                        onchange="window.JJModernV2.updateUserRoleV2('${esc(u.name)}', this.value)" aria-label="Rol de ${esc(u.name)}">
                        <option value="admin" ${u.roleGroup === 'admin' ? 'selected' : ''}>Admin / Dirección</option>
                        <option value="produccion" ${u.roleGroup === 'produccion' ? 'selected' : ''}>Producción / Taller</option>
                        <option value="ventas" ${u.roleGroup === 'ventas' ? 'selected' : ''}>Ventas / Atención</option>
                      </select>
                      <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.openChangePinModal('${esc(u.name)}')" title="Asignar o cambiar PIN SHA-256">
                        <i class="fas fa-key"></i> PIN
                      </button>
                      ${!isMe ? `
                        <button type="button" class="jj-btn jj-btn--outline jj-btn--xs"
                          style="color:${u.active ? 'var(--jj-v2-amber)' : 'var(--jj-v2-emerald)'};"
                          onclick="window.JJModernV2.toggleUserActiveV2('${esc(u.name)}', ${u.active ? 'true' : 'false'})">
                          ${u.active ? 'Desactivar' : 'Activar'}
                        </button>
                      ` : ''}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderCfgTabNube(cfg, admin) {
    const activeCount = (state?.data?.allOrders || []).length;
    const finishedCount = (state?.data?.finishedOrders || []).length;
    const movesCount = getManualFinanceMovements().length;
    const usersCount = getMergedUsersList().length;

    let lsBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        lsBytes += (k.length + (localStorage.getItem(k) || '').length) * 2;
      }
    } catch (e) {}
    const lsKb = (lsBytes / 1024).toFixed(1);

    const lastSyncStr = v2State.lastSyncAt
      ? new Date(v2State.lastSyncAt).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' })
      : 'Pendiente';

    const errors = Array.isArray(state?.systemErrors) ? state.systemErrors.slice(0, 5) : [];

    return `
      <div class="jj-cfg-grid">
        <!-- Estado de Conexión -->
        <div class="jj-cfg-card">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-cloud" style="color:var(--jj-v2-sky);"></i> Estado de Nube &amp; Google Sheets</h3>
            <span class="jj-badge ${state.offline ? 'jj-badge--amber' : 'jj-badge--income'}">
              ${state.offline ? 'Modo Offline' : 'En Línea'}
            </span>
          </div>
          <div style="font-size:12.5px; color:var(--jj-v2-text-soft); display:flex; flex-direction:column; gap:6px;">
            <div><strong>Última sincronización:</strong> ${esc(lastSyncStr)}</div>
            <div><strong>Motor Backend:</strong> ${v2State.cloudV2Supported === true ? 'Google Apps Script v2 (Sync completo)' : (v2State.cloudV2Supported === false ? 'Compatible (Local v2 + Sheets v11)' : 'Verificando al sincronizar')}</div>
            <div><strong>Versión Interfaz:</strong> <span class="jj-mono">Creaciones JJ v${V2_VERSION}</span></div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="jj-btn jj-btn--primary jj-btn--sm" onclick="refresh(true)">
              <i class="fas fa-sync-alt"></i> Sincronizar Ahora
            </button>
            <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.JJModernV2.clearPwaCacheAndReload()">
              <i class="fas fa-broom"></i> Limpiar Caché / Recargar PWA
            </button>
          </div>
        </div>

        <!-- Respaldos JSON -->
        <div class="jj-cfg-card">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-database" style="color:var(--jj-v2-emerald);"></i> Respaldos JSON (1 Clic)</h3>
          </div>
          <p style="font-size:12.5px; color:var(--jj-v2-text-muted); margin:0; line-height:1.5;">
            Descarga una copia completa de configuración, tasas, movimientos financieros, proveedores, arqueos, inventario y catálogos o restaura un archivo previo.
          </p>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="jj-btn jj-btn--emerald jj-btn--sm" onclick="window.JJModernV2.exportFullBackupJson()">
              <i class="fas fa-download"></i> Exportar Respaldo JSON
            </button>
            ${admin ? `
              <label class="jj-btn jj-btn--outline jj-btn--sm" style="cursor:pointer;">
                <i class="fas fa-upload"></i> Importar Respaldo JSON
                <input type="file" accept=".json,application/json" style="display:none;" onchange="window.JJModernV2.importFullBackupJson(event)" />
              </label>
            ` : ''}
          </div>
        </div>

        <!-- Diagnóstico Local -->
        <div class="jj-cfg-card jj-cfg-card--full">
          <div class="jj-cfg-card-head">
            <h3><i class="fas fa-stethoscope" style="color:var(--jj-v2-violet);"></i> Diagnóstico del Sistema Local</h3>
          </div>
          <div class="jj-diag-grid">
            <div class="jj-diag-box"><strong>${activeCount}</strong><span>Pedidos Activos</span></div>
            <div class="jj-diag-box"><strong>${finishedCount}</strong><span>Historial Cerrados</span></div>
            <div class="jj-diag-box"><strong>${movesCount}</strong><span>Movs. Caja v2</span></div>
            <div class="jj-diag-box"><strong>${usersCount}</strong><span>Perfiles Equipo</span></div>
            <div class="jj-diag-box"><strong>${lsKb} KB</strong><span>Uso LocalStorage</span></div>
          </div>

          ${errors.length ? `
            <div style="margin-top:8px; padding:10px 12px; background:var(--jj-v2-crimson-soft); border-radius:10px; font-size:11.5px;">
              <strong style="color:var(--jj-v2-crimson);">Últimos eventos de red (${errors.length}):</strong>
              <ul style="margin:6px 0 0 18px; color:var(--jj-v2-text-soft);">
                ${errors.map((e) => `<li><span class="jj-mono">[${esc(e.time)}]</span> ${esc(e.action)}: ${esc(e.error)}</li>`).join('')}
              </ul>
            </div>
          ` : '<div style="font-size:12px; color:var(--jj-v2-emerald); font-weight:600;"><i class="fas fa-check-circle"></i> Sin errores recientes de sincronización.</div>'}
        </div>

        ${admin ? `
          <!-- IA Gemini OCR & Mantenimiento Gerencial -->
          <div class="jj-cfg-card">
            <div class="jj-cfg-card-head">
              <h3><i class="fas fa-wand-magic-sparkles" style="color:var(--jj-v2-emerald);"></i> IA Gemini (OCR de Recibos)</h3>
            </div>
            <div class="jj-v2-field">
              <label for="settings-gemini-key">Clave API Google Gemini</label>
              <div style="display:flex; gap:6px;">
                <input type="password" id="settings-gemini-key" placeholder="AIzaSy..." value="${esc(window.getGeminiApiKey ? window.getGeminiApiKey() : '')}" />
                <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="const inp=document.getElementById('settings-gemini-key'); inp.type=inp.type==='password'?'text':'password';">
                  <i class="fas fa-eye"></i>
                </button>
              </div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="jj-btn jj-btn--emerald jj-btn--sm" onclick="window.saveGeminiKeyFromSettings()">Guardar Clave</button>
              <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.testGeminiConnection()">Probar Conexión</button>
            </div>
            <div id="gemini-test-result" style="font-size:12px;"></div>
          </div>

          <div class="jj-cfg-card">
            <div class="jj-cfg-card-head">
              <h3><i class="fas fa-screwdriver-wrench" style="color:var(--jj-v2-crimson);"></i> Acciones de Mantenimiento</h3>
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <button type="button" class="jj-btn jj-btn--outline jj-btn--sm" onclick="window.archivarAntiguos()">
                <i class="fas fa-box-archive"></i> Archivar Pedidos Antiguos (&gt; 60 días)
              </button>
              <button type="button" class="jj-btn jj-btn--danger jj-btn--sm" onclick="window.forzarActualizacionGlobal()">
                <i class="fas fa-rocket"></i> Forzar Actualización a Todo el Equipo
              </button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  // ---- ACCIONES DEL CENTRO DE CONFIGURACIÓN ----
  function saveBrandSettings(e) {
    if (e) e.preventDefault();
    if (!currentUserIsAdmin()) return;
    const cfg = getV2Config();
    cfg.brand.name = (document.getElementById('cfg-brand-name')?.value || '').trim() || cfg.brand.name;
    cfg.brand.whatsapp = String(document.getElementById('cfg-brand-wa')?.value || '').replace(/\D/g, '') || cfg.brand.whatsapp;
    cfg.brand.instagram = (document.getElementById('cfg-brand-ig')?.value || '').trim();
    cfg.brand.address = (document.getElementById('cfg-brand-addr')?.value || '').trim();
    cfg.brand.deliveryNotes = (document.getElementById('cfg-brand-notes')?.value || '').trim();
    saveV2Config(cfg, true);
    modernShowToast('Datos de marca y contacto guardados.', 'ok');
    render();
  }

  function saveHouseRateForm(e) {
    if (e) e.preventDefault();
    if (!currentUserIsAdmin()) return;
    const val = round2(parseFloat(document.getElementById('cfg-house-rate-input')?.value || '0'));
    if (!val || val <= 0) {
      modernShowToast('Ingresa una tasa válida mayor a 0.', 'warn');
      return;
    }
    const cfg = getV2Config();
    cfg.rates.houseRate = val;
    saveV2Config(cfg, true);
    modernShowToast(`Tasa de la Casa actualizada a ${fmtBs(val)} / $.`, 'ok');
    render();
  }

  function applyBcvAsHouseRate(rateVal) {
    if (!currentUserIsAdmin() || !rateVal || rateVal <= 0) return;
    const cfg = getV2Config();
    cfg.rates.houseRate = round2(rateVal);
    saveV2Config(cfg, true);
    modernShowToast(`Tasa de la Casa igualada a ${fmtBs(rateVal)} / $.`, 'ok');
    render();
  }

  function runQuickConverter(source) {
    const rate = getActiveHouseRate();
    const uEl = document.getElementById('jj-conv-usd');
    const bEl = document.getElementById('jj-conv-bs');
    if (!uEl || !bEl || rate <= 0) return;
    if (source === 'usd') {
      const u = parseFloat(uEl.value || '0');
      bEl.value = Number.isFinite(u) ? round2(u * rate).toFixed(2) : '0.00';
    } else {
      const b = parseFloat(bEl.value || '0');
      uEl.value = Number.isFinite(b) ? round2(b / rate).toFixed(2) : '0.00';
    }
  }

  function saveAutoLock(minsVal) {
    if (!currentUserIsAdmin()) return;
    const cfg = getV2Config();
    cfg.security.autoLockMinutes = Math.max(0, parseInt(minsVal || '0', 10) || 0);
    saveV2Config(cfg, true);
    modernShowToast(cfg.security.autoLockMinutes > 0
      ? `Bloqueo automático configurado en ${cfg.security.autoLockMinutes} min.`
      : 'Bloqueo automático desactivado.', 'ok');
  }

  function exportFullBackupJson() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      // No incluir sesión temporal ni tokens
      if (k === 'pp_profile_session') continue;
      data[k] = localStorage.getItem(k);
    }
    const payload = {
      app: 'Creaciones JJ App Interna',
      version: V2_VERSION,
      exportedAt: new Date().toISOString(),
      exportedBy: state.session?.name || 'Admin',
      storage: data
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_creaciones_jj_v2_${todayYmd()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    modernShowToast('Respaldo JSON completo descargado.', 'ok');
  }

  function importFullBackupJson(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;
    if (!currentUserIsAdmin()) {
      modernShowToast('Solo Admin / Dirección puede importar respaldos.', 'warn');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        const entries = (parsed && parsed.storage && typeof parsed.storage === 'object') ? parsed.storage : parsed;
        if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
          throw new Error('Estructura de respaldo no válida.');
        }
        if (!confirm(`Se restaurarán ${Object.keys(entries).length} claves de respaldo. ¿Deseas continuar?`)) return;
        Object.keys(entries).forEach((k) => {
          if (k === 'pp_profile_session') return;
          const v = entries[k];
          localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        });
        modernShowToast('Respaldo restaurado correctamente. Recargando...', 'ok');
        setTimeout(() => window.location.reload(), 900);
      } catch (err) {
        modernShowToast('Error al importar JSON: ' + (err.message || 'formato inválido'), 'err');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  }

  async function clearPwaCacheAndReload() {
    if (!confirm('¿Limpiar caché del Service Worker y recargar la app? Tus configuraciones, finanzas y sesión se conservarán.')) return;
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch (e) {}
    modernShowToast('Caché PWA limpiada. Recargando...', 'ok');
    setTimeout(() => window.location.reload(), 600);
  }

  // Reparar botones legacy huérfanos en app-registrar-fix.js
  window.limpiarCacheLocal = clearPwaCacheAndReload;
  window.archivarAntiguos = async function () {
    if (!currentUserIsAdmin()) {
      modernShowToast('Solo Admin / Dirección puede archivar pedidos.', 'warn');
      return;
    }
    if (!confirm('¿Archivar pedidos terminados con más de 60 días hacia Proyectos_Terminados_Historico?')) return;
    try {
      const res = await api('profile_archive_old_orders', { days: 60 }, 45000);
      modernShowToast(res?.mensaje || 'Archivo completado.', 'ok');
      refresh(false);
    } catch (err) {
      modernShowToast('Error al archivar: ' + (err?.message || err), 'err');
    }
  };

  // ==========================================================================
  // 8A. AMBIENTE NAVIDEÑO, MULTI-TASA EN HEADER Y POPOVER CONVERSOR EN VIVO
  // ==========================================================================
  function applyChristmasAmbience() {
    const cfg = getV2Config();
    const isOn = cfg.brand?.christmasMode !== false;
    document.documentElement.setAttribute('data-christmas', isOn ? 'on' : 'off');
  }

  function toggleChristmasMode(enabled) {
    const cfg = getV2Config();
    cfg.brand.christmasMode = Boolean(enabled);
    saveV2Config(cfg, true);
    applyChristmasAmbience();
    modernShowToast(enabled
      ? 'Ambiente Navideño activado en toda la aplicación.'
      : 'Modo Creativo Clásico activado (sin gorrito ni motivos festivos).', 'ok');
    if (state?.session) renderWorkspaceWelcomeBanner();
    renderLoginDailyQuote();
  }

  function updateHeaderRatePill() {
    const cfg = getV2Config();
    const casa = getActiveHouseRate();
    const usd = Number(cfg.rates?.bcvUsd || 0);
    const eur = Number(cfg.rates?.bcvEur || 0);

    const casaEl = document.getElementById('jj-header-rate-val');
    const usdEl = document.getElementById('jj-header-bcv-usd');
    const eurEl = document.getElementById('jj-header-bcv-eur');
    if (casaEl) casaEl.textContent = `Bs. ${casa.toFixed(2)}`;
    if (usdEl) usdEl.textContent = usd > 1 ? `Bs. ${usd.toFixed(2)}` : '—';
    if (eurEl) eurEl.textContent = eur > 1 ? `Bs. ${eur.toFixed(2)}` : '—';
  }

  function refreshRatesFromHeader(ev) {
    if (ev) { ev.stopPropagation(); ev.preventDefault(); }
    fetchLiveBcvRates(false);
  }

  function toggleRatesPopover(ev) {
    if (ev) { ev.stopPropagation(); ev.preventDefault(); }
    const pop = document.getElementById('jj-rates-popover');
    if (!pop) return;
    v2State.ratesPopoverOpen = !v2State.ratesPopoverOpen;
    if (v2State.ratesPopoverOpen) {
      renderRatesPopover();
      pop.classList.add('is-open');
    } else {
      pop.classList.remove('is-open');
    }
  }

  function closeRatesPopover() {
    const pop = document.getElementById('jj-rates-popover');
    v2State.ratesPopoverOpen = false;
    if (pop) pop.classList.remove('is-open');
  }

  function getPopoverActiveRateValue() {
    const cfg = getV2Config();
    if (v2State.popRateSource === 'usd' && Number(cfg.rates?.bcvUsd) > 1) return Number(cfg.rates.bcvUsd);
    if (v2State.popRateSource === 'eur' && Number(cfg.rates?.bcvEur) > 1) return Number(cfg.rates.bcvEur);
    return getActiveHouseRate();
  }

  function renderRatesPopover() {
    const pop = document.getElementById('jj-rates-popover');
    if (!pop) return;
    const cfg = getV2Config();
    const casa = getActiveHouseRate();
    const bcvUsd = Number(cfg.rates?.bcvUsd || 0);
    const bcvEur = Number(cfg.rates?.bcvEur || 0);
    const fv = formatFechaValorVE(cfg.rates?.bcvFechaValor);
    const admin = currentUserIsAdmin();
    const curRate = getPopoverActiveRateValue();
    const currencySym = v2State.popRateSource === 'eur' ? '€' : '$';
    const curForeign = Number(document.getElementById('jj-pop-foreign')?.value || 10);
    const curBs = round2((Number.isFinite(curForeign) ? curForeign : 10) * curRate);

    pop.innerHTML = `
      <div class="jj-pop-head">
        <div>
          <strong style="font-size:14px; display:flex; align-items:center; gap:6px;">
            <i class="fas fa-coins" style="color:var(--jj-v2-accent);"></i> Tasas en Vivo &amp; Conversor
          </strong>
          <div style="font-size:11px; color:var(--jj-v2-text-muted); margin-top:2px;">
            ${fv ? `Fecha valor BCV: <strong>${esc(fv)}</strong>` : 'Referencia oficial BCV (dolarapi)'}
          </div>
        </div>
        <div style="display:flex; gap:5px; align-items:center;">
          <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.JJModernV2.fetchLiveBcvRates(false)" title="Consultar BCV ahora">
            <i class="fas fa-rotate"></i> Actualizar
          </button>
          <button type="button" class="jj-welcome-close" onclick="window.JJModernV2.closeRatesPopover()" title="Cerrar">×</button>
        </div>
      </div>

      <div class="jj-pop-rates-grid">
        <div class="jj-pop-rate-box jj-pop-rate-box--casa">
          <small>Casa (Activa)</small>
          <strong>${fmtBs(casa)}</strong>
        </div>
        <div class="jj-pop-rate-box">
          <small>BCV Dólar ($)</small>
          <strong style="color:var(--jj-v2-sky);">${bcvUsd > 1 ? fmtBs(bcvUsd) : '—'}</strong>
          ${admin && bcvUsd > 1 ? `<button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="margin-top:3px; padding:2px 6px; font-size:10px;" onclick="window.JJModernV2.applyBcvAsHouseRate(${bcvUsd}); window.JJModernV2.renderRatesPopover();">Usar</button>` : ''}
        </div>
        <div class="jj-pop-rate-box">
          <small>BCV Euro (€)</small>
          <strong style="color:var(--jj-v2-violet);">${bcvEur > 1 ? fmtBs(bcvEur) : '—'}</strong>
          ${admin && bcvEur > 1 ? `<button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="margin-top:3px; padding:2px 6px; font-size:10px;" onclick="window.JJModernV2.applyBcvAsHouseRate(${bcvEur}); window.JJModernV2.renderRatesPopover();">Usar</button>` : ''}
        </div>
      </div>

      <div class="jj-pop-conv-box">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="font-size:11px; font-weight:800; color:var(--jj-v2-text-muted); text-transform:uppercase;">Conversor Rápido</span>
          <div class="jj-pill-group" style="padding:2px;">
            <button type="button" class="jj-pill-btn ${v2State.popRateSource === 'casa' ? 'active' : ''}" style="padding:3px 8px; font-size:11px;" onclick="window.JJModernV2.setPopoverRateSource('casa')">Casa</button>
            <button type="button" class="jj-pill-btn ${v2State.popRateSource === 'usd' ? 'active' : ''}" style="padding:3px 8px; font-size:11px;" onclick="window.JJModernV2.setPopoverRateSource('usd')">BCV $</button>
            <button type="button" class="jj-pill-btn ${v2State.popRateSource === 'eur' ? 'active' : ''}" style="padding:3px 8px; font-size:11px;" onclick="window.JJModernV2.setPopoverRateSource('eur')">BCV €</button>
          </div>
        </div>
        <div class="jj-form-2col" style="gap:8px;">
          <div class="jj-v2-field">
            <label for="jj-pop-foreign">Monto (${currencySym})</label>
            <input id="jj-pop-foreign" type="number" class="jj-mono" step="0.01" value="${(Number.isFinite(curForeign) ? curForeign : 10).toFixed(2)}" oninput="window.JJModernV2.popoverConvert('foreign')" style="padding:7px 9px; font-size:13px;" />
          </div>
          <div class="jj-v2-field">
            <label for="jj-pop-bs">Bolívares (Bs. @ ${curRate.toFixed(2)})</label>
            <input id="jj-pop-bs" type="number" class="jj-mono" step="0.01" value="${curBs.toFixed(2)}" oninput="window.JJModernV2.popoverConvert('bs')" style="padding:7px 9px; font-size:13px;" />
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.JJModernV2.copyPopoverConversion()">
            <i class="fas fa-copy"></i> Copiar cálculo
          </button>
          <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.JJModernV2.closeRatesPopover(); window.JJModernV2.openSettingsTab('tasas');">
            Configurar Tasas <i class="fas fa-arrow-right"></i>
          </button>
        </div>
      </div>
    `;
  }

  function setPopoverRateSource(src) {
    v2State.popRateSource = src;
    renderRatesPopover();
  }

  function popoverConvert(dir) {
    const rate = getPopoverActiveRateValue();
    const fEl = document.getElementById('jj-pop-foreign');
    const bEl = document.getElementById('jj-pop-bs');
    if (!fEl || !bEl || rate <= 0) return;
    if (dir === 'foreign') {
      const f = parseFloat(fEl.value || '0');
      bEl.value = Number.isFinite(f) ? round2(f * rate).toFixed(2) : '0.00';
    } else {
      const b = parseFloat(bEl.value || '0');
      fEl.value = Number.isFinite(b) ? round2(b / rate).toFixed(2) : '0.00';
    }
  }

  function copyPopoverConversion() {
    const fVal = Number(document.getElementById('jj-pop-foreign')?.value || 0);
    const bVal = Number(document.getElementById('jj-pop-bs')?.value || 0);
    const rate = getPopoverActiveRateValue();
    const sym = v2State.popRateSource === 'eur' ? '€' : '$';
    const srcLabel = v2State.popRateSource === 'eur' ? 'BCV €' : (v2State.popRateSource === 'usd' ? 'BCV $' : 'Tasa Casa');
    const txt = `${sym}${fVal.toFixed(2)} = ${fmtBs(bVal)} (${srcLabel}: Bs. ${rate.toFixed(2)})`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => modernShowToast('Conversión copiada al portapapeles.', 'ok'));
    } else {
      modernShowToast(txt, 'info');
    }
  }

  // ==========================================================================
  // 8B. MENSAJES MOTIVACIONALES DIARIOS PARA EL EQUIPO (32 FRASES CURADAS)
  // ==========================================================================
  const DAILY_WORKSHOP_QUOTES = [
    'Cada corte preciso y cada detalle pegado con cariño convierte una idea sencilla en un recuerdo inolvidable.',
    'Hoy es un gran día para crear algo que haga sonreír a quien abra su caja o vea su torta lista.',
    'La diferencia entre un trabajo bueno y uno memorable casi siempre está en esos dos minutos extra de cuidado.',
    'Cuando el equipo trabaja en sintonía, hasta las jornadas más movidas fluyen con ligereza y orgullo.',
    'Tus manos tienen un talento especial: transformar cartulina, color y diseño en celebración.',
    'Un paso a la vez, una orden bien terminada a la vez. La constancia de hoy construye la calma de mañana.',
    'Que la creatividad no se apure: respira, revisa medidas y disfruta el proceso de cada pieza.',
    'Detrás de cada pedido hay una familia celebrando un logro, un cumpleaños o una sorpresa. Qué bonito ser parte de eso.',
    'El orden en la mesa despeja la mente y deja espacio para que fluyan las mejores ideas.',
    'Gracias por sumar tu energía, tu paciencia y tu buen ojo al taller de Creaciones JJ.',
    'Ningún detalle es pequeño cuando se hace con dedicación; los clientes siempre notan el amor en el acabado.',
    'Hoy enfócate en avanzar con ritmo sereno: la calidad y la puntualidad siempre caminan juntas.',
    'Cada pedido entregado a tiempo es una promesa cumplida y una recomendación ganada.',
    'Si un diseño se resiste, tómate un respiro y míralo desde otro ángulo: siempre aparece una solución brillante.',
    'La verdadera magia del taller no está en las máquinas, sino en el criterio y el corazón de quienes las manejan.',
    'Celebra los pequeños avances del día: cada pieza cerrada en verde cuenta muchísimo.',
    'Apoyarnos entre compañeras y compañeros hace que el trabajo rinda el doble y se disfrute el triple.',
    'Hoy que no falte buena actitud, música agradable y orgullo por lo que sale de nuestra mesa.',
    'Crear con excelencia también es una forma de agradecer las bendiciones que llegan al taller.',
    'Un cliente feliz con su topper o su birrete vuelve y nos recuerda por qué vale tanto lo que hacemos.',
    'Revisa, respira y confía en tu experiencia: sabes exactamente cómo lograr un acabado impecable.',
    'La creatividad crece cuando compartimos ideas y celebramos los logros del equipo completo.',
    'Cada jornada trae retos nuevos, y también la satisfacción enorme de verlos resueltos al final del turno.',
    'Hacer las cosas bien desde el primer intento ahorra tiempo y llena la mesa de tranquilidad.',
    'Tu compromiso diario es uno de los pilares más valiosos de Creaciones JJ. ¡Vamos con todo hoy!',
    'Que la armonía en el taller se refleje en la limpieza y belleza de cada proyecto entregado.',
    'No subestimes el poder de una sonrisa al recibir a un cliente o al entregar un encargo listo.',
    'Lo hecho a mano con esmero tiene un valor que nada industrial puede imitar.',
    'Mantén el foco en lo importante ahora; lo demás irá encontrando su momento en la fila.',
    'Cada semana aprendemos un truco nuevo que nos hace más ágiles y creativos. Sigue sumando.',
    'Hoy regálate la satisfacción de terminar el día viendo tu bandeja despejada y el trabajo bien hecho.',
    'Todo gran taller se sostiene sobre personas detallistas, leales y apasionadas como tú. ¡Excelente jornada!'
  ];

  function getDeterministicDailyQuote(userName) {
    const seed = `${todayYmd()}:${normUserKey(userName || 'taller')}`;
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % DAILY_WORKSHOP_QUOTES.length;
    return DAILY_WORKSHOP_QUOTES[idx];
  }

  function getGreetingPrefix() {
    const hr = new Date().getHours();
    if (hr < 12) return 'Buenos días';
    if (hr < 19) return 'Buenas tardes';
    return 'Buenas noches';
  }

  function getFormattedTodayEs() {
    try {
      const s = new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });
      return s.charAt(0).toUpperCase() + s.slice(1);
    } catch (e) {
      return todayYmd();
    }
  }

  function renderLoginDailyQuote() {
    const el = document.getElementById('jj-login-quote');
    if (!el) return;
    const isXmas = getV2Config().brand?.christmasMode !== false;
    const quote = getDeterministicDailyQuote('creacionesjj');
    el.innerHTML = `
      <div class="jj-login-quote-tag">
        <i class="fas ${isXmas ? 'fa-snowflake' : 'fa-wand-magic-sparkles'}"></i>
        <span>${isXmas ? 'Espíritu del Taller · Temporada Festiva' : 'Inspiración del Día'}</span>
      </div>
      <div>“${esc(quote)}”</div>
    `;
  }

  function renderWorkspaceWelcomeBanner() {
    const wrap = document.getElementById('jj-daily-welcome-banner');
    if (!wrap) return;
    const sess = state?.session;
    if (!sess) {
      wrap.innerHTML = '';
      return;
    }
    const userName = sess.name || sess.nombre || 'Equipo';
    const dismissToken = `${todayYmd()}:${normUserKey(userName)}`;
    if (localStorage.getItem(V2_WELCOME_DISMISS_KEY) === dismissToken) {
      wrap.innerHTML = '';
      return;
    }
    const isXmas = getV2Config().brand?.christmasMode !== false;
    const quote = getDeterministicDailyQuote(userName);
    const greet = getGreetingPrefix();
    const dateLabel = getFormattedTodayEs();

    wrap.innerHTML = `
      <div class="jj-welcome-card">
        <div class="jj-welcome-left">
          <div class="jj-welcome-icon">
            <i class="fas ${isXmas ? 'fa-gifts' : 'fa-sun'}"></i>
          </div>
          <div style="min-width:0;">
            <div class="jj-welcome-title">
              <span>${esc(greet)}, ${esc(userName)}</span>
              <span class="jj-welcome-date">· ${esc(dateLabel)}${isXmas ? ' · Felices Fiestas' : ''}</span>
            </div>
            <div class="jj-welcome-msg">${esc(quote)}</div>
          </div>
        </div>
        <button type="button" class="jj-welcome-close" onclick="window.JJModernV2.dismissWelcomeToday()" title="Ocultar saludo por hoy" aria-label="Cerrar saludo diario">×</button>
      </div>
    `;
  }

  function dismissWelcomeToday() {
    const userName = state?.session?.name || state?.session?.nombre || 'Equipo';
    localStorage.setItem(V2_WELCOME_DISMISS_KEY, `${todayYmd()}:${normUserKey(userName)}`);
    const wrap = document.getElementById('jj-daily-welcome-banner');
    if (wrap) wrap.innerHTML = '';
  }

  // ==========================================================================
  // 8C. REPORTES & AVANCE v2.1 (MODERNIZADO AL ESTÁNDAR FINANZAS v2.0)
  // ==========================================================================
  function orderMatchesReportPeriod(order, period) {
    if (period === 'todo') return true;
    const rawDate = order.finProduccion || order.fechaCierre || order.entrega || '';
    const dStr = normalizeDateToYmd(rawDate);
    if (!dStr) return true;
    if (period === 'rango') {
      if (v2State.repDateFrom && dStr < v2State.repDateFrom) return false;
      if (v2State.repDateTo && dStr > v2State.repDateTo) return false;
      return true;
    }
    return dateMatchesPeriod(dStr, period);
  }

  function isOrderCompletedStatus(o) {
    const est = String(o.estado || '').toLowerCase().trim();
    const cer = String(o.cerrado || '').toLowerCase().trim();
    return est === 'terminado' || est === 'entregado' || cer === 'sí' || cer === 'si';
  }

  function isOrderCancelledStatus(o) {
    return String(o.estado || '').toLowerCase().trim() === 'cancelado';
  }

  function isOrderOverdueSafe(o) {
    if (isOrderCompletedStatus(o) || isOrderCancelledStatus(o)) return false;
    if (typeof priority === 'function') return priority(o) === 'overdue';
    const ent = typeof safeParseDate === 'function' ? safeParseDate(o.entrega) : new Date(o.entrega);
    return ent && !isNaN(ent.getTime()) && ent.getTime() < Date.now();
  }

  function computeReportsAnalytics() {
    const rate = getActiveHouseRate();
    const activeRaw = Array.isArray(state?.data?.allOrders) ? state.data.allOrders : [];
    const finishedRaw = Array.isArray(state?.data?.finishedOrders) ? state.data.finishedOrders : [];

    // Combinar sin duplicar IDs (priorizando registro finalizado cuando existe en ambas listas)
    const mapById = new Map();
    activeRaw.forEach((o) => {
      if (!o || !o.id) return;
      mapById.set(String(o.id), Object.assign({ _bucket: 'active' }, o));
    });
    finishedRaw.forEach((o) => {
      if (!o || !o.id) return;
      mapById.set(String(o.id), Object.assign({ _bucket: 'finished' }, o));
    });

    const allCombined = Array.from(mapById.values()).filter((o) => !isOrderCancelledStatus(o));
    const periodBase = allCombined.filter((o) => orderMatchesReportPeriod(o, v2State.repPeriod));

    // Lista de colaboradores para el filtro
    const teamSet = new Set(typeof getRealTeamList === 'function' ? getRealTeamList() : []);
    periodBase.forEach((o) => {
      const r = String(o.responsable || '').trim();
      if (r && r.toLowerCase() !== 'sin asignar') teamSet.add(r);
    });
    const workersList = Array.from(teamSet).sort((a, b) => a.localeCompare(b));

    // Aplicar filtro de colaborador y estado
    const filtered = periodBase.filter((o) => {
      if (v2State.repWorker !== 'todos' && normUserKey(o.responsable) !== normUserKey(v2State.repWorker)) {
        return false;
      }
      const st = String(o.estado || '').toLowerCase().trim();
      if (v2State.repStatus === 'completados') return isOrderCompletedStatus(o);
      if (v2State.repStatus === 'activos') return !isOrderCompletedStatus(o);
      if (v2State.repStatus === 'atrasados') return isOrderOverdueSafe(o);
      if (v2State.repStatus === 'pendientes') return st === 'pendiente';
      if (v2State.repStatus === 'pausa') return st === 'pausado' || st.includes('esperando');
      return true;
    });

    const completed = filtered.filter(isOrderCompletedStatus);
    const inProgress = filtered.filter((o) => !isOrderCompletedStatus(o));
    const overdue = inProgress.filter(isOrderOverdueSafe);

    // Cumplimiento a tiempo
    const onTime = completed.filter((o) => {
      if (typeof isOrderDeliveredOnTime === 'function') {
        const res = isOrderDeliveredOnTime(o);
        if (res) return true;
      }
      const ent = typeof safeParseDate === 'function' ? safeParseDate(o.entrega) : new Date(o.entrega);
      const cie = typeof safeParseDate === 'function' ? safeParseDate(o.fechaCierre || o.finProduccion) : new Date(o.fechaCierre || o.finProduccion);
      if (!ent || !cie || isNaN(ent.getTime()) || isNaN(cie.getTime())) return false;
      return normalizeDateToYmd(cie) <= normalizeDateToYmd(ent);
    });
    const compliancePct = completed.length ? Math.round((onTime.length / completed.length) * 100) : 100;

    // Tiempo promedio en mesa
    const durs = completed.map((o) => Number(o.duracionRealMin || 0)).filter((n) => n > 0);
    const avgMin = durs.length ? Math.round(durs.reduce((s, n) => s + n, 0) / durs.length) : 0;

    // Facturación y Ticket Promedio (dual USD + Bs.)
    const pricedOrders = filtered.filter((o) => Number(o.costo || 0) > 0);
    const totalRevenueUsd = round2(pricedOrders.reduce((s, o) => s + Number(o.costo || 0), 0));
    const ticketAvgUsd = pricedOrders.length ? round2(totalRevenueUsd / pricedOrders.length) : 0;

    // 1. Embudo de Estados (5 etapas limpias)
    const funnel = [
      { key: 'pendiente', label: 'Pendiente', color: '#64748b', count: 0 },
      { key: 'diseno', label: 'Diseño / En Espera', color: '#f59e0b', count: 0 },
      { key: 'produccion', label: 'En Producción', color: '#0284c7', count: 0 },
      { key: 'listo', label: 'Listo / Terminado', color: '#0d9488', count: 0 },
      { key: 'entregado', label: 'Entregado', color: '#059669', count: 0 }
    ];
    filtered.forEach((o) => {
      const st = String(o.estado || '').toLowerCase().trim();
      const dis = String(o.diseno || '').toLowerCase().trim();
      if (st === 'entregado') funnel[4].count++;
      else if (st === 'terminado' || String(o.cerrado || '').toLowerCase() === 'sí') funnel[3].count++;
      else if (st === 'en proceso') funnel[2].count++;
      else if (st === 'pausado' || st.includes('esperando') || (st === 'pendiente' && dis === 'no')) funnel[1].count++;
      else funnel[0].count++;
    });

    // 2. Rendimiento del Equipo
    const teamMap = {};
    const seedWorkers = v2State.repWorker === 'todos' ? workersList : [v2State.repWorker];
    seedWorkers.forEach((w) => {
      teamMap[normUserKey(w)] = { name: w, total: 0, finished: 0, active: 0, overdue: 0, revenueUsd: 0, minsSum: 0, minsCount: 0 };
    });
    filtered.forEach((o) => {
      const rName = String(o.responsable || 'Sin asignar').trim() || 'Sin asignar';
      const k = normUserKey(rName);
      if (!teamMap[k]) {
        teamMap[k] = { name: rName, total: 0, finished: 0, active: 0, overdue: 0, revenueUsd: 0, minsSum: 0, minsCount: 0 };
      }
      const row = teamMap[k];
      row.total++;
      row.revenueUsd = round2(row.revenueUsd + Number(o.costo || 0));
      if (isOrderCompletedStatus(o)) {
        row.finished++;
        if (Number(o.duracionRealMin) > 0) {
          row.minsSum += Number(o.duracionRealMin);
          row.minsCount++;
        }
      } else {
        row.active++;
        if (isOrderOverdueSafe(o)) row.overdue++;
      }
    });
    const teamRows = Object.values(teamMap)
      .filter((w) => w.total > 0 || v2State.repWorker === 'todos')
      .map((w) => Object.assign(w, {
        pct: w.total > 0 ? Math.round((w.finished / w.total) * 100) : 0,
        avgMin: w.minsCount > 0 ? Math.round(w.minsSum / w.minsCount) : 0
      }))
      .sort((a, b) => (b.finished - a.finished) || (b.total - a.total));

    // 3. Top Tipos de Trabajo / Categorías
    const typeMap = {};
    filtered.forEach((o) => {
      const tName = String(o.tipo || 'Sin categoría').trim() || 'Sin categoría';
      const k = normUserKey(tName);
      if (!typeMap[k]) typeMap[k] = { name: tName, count: 0, revenueUsd: 0 };
      typeMap[k].count++;
      typeMap[k].revenueUsd = round2(typeMap[k].revenueUsd + Number(o.costo || 0));
    });
    const topTypes = Object.values(typeMap)
      .sort((a, b) => (b.revenueUsd - a.revenueUsd) || (b.count - a.count))
      .slice(0, 7);

    return {
      rate,
      workersList,
      filtered,
      totalCount: filtered.length,
      completedCount: completed.length,
      inProgressCount: inProgress.length,
      overdueCount: overdue.length,
      overdueOrders: overdue,
      onTimeCount: onTime.length,
      compliancePct,
      avgMin,
      pricedCount: pricedOrders.length,
      totalRevenueUsd,
      totalRevenueBs: round2(totalRevenueUsd * rate),
      ticketAvgUsd,
      ticketAvgBs: round2(ticketAvgUsd * rate),
      funnel,
      teamRows,
      topTypes
    };
  }

  function modernReportsView() {
    if (!currentUserIsAdmin()) {
      return `
        <div class="jj-v2-container jj-v2-fade">
          <div class="jj-card-panel" style="text-align:center; padding:44px 20px;">
            <i class="fas fa-lock" style="font-size:34px; color:var(--jj-v2-crimson); margin-bottom:10px;"></i>
            <h2 style="margin:0 0 6px 0;">Acceso Restringido</h2>
            <p style="color:var(--jj-v2-text-muted); margin:0;">Reportes &amp; Avance es exclusivo para <strong>Admin / Dirección</strong>.</p>
          </div>
        </div>
      `;
    }

    const rep = computeReportsAnalytics();
    const periodLabels = { hoy: 'Hoy', semana: 'Esta Semana', mes: 'Este Mes', todo: 'Todo el Histórico', rango: 'Rango Personalizado' };
    const maxFunnel = Math.max(1, ...rep.funnel.map((f) => f.count));
    const maxTypeMetric = Math.max(1, ...rep.topTypes.map((t) => (t.revenueUsd > 0 ? t.revenueUsd : t.count)));

    return `
      <div id="jj-rep-root" class="jj-v2-container jj-v2-fade">
        <!-- CABECERA EJECUTIVA -->
        <div class="jj-v2-hero">
          <div class="jj-v2-hero-title">
            <div class="jj-v2-hero-icon" style="background:var(--jj-v2-violet-soft); color:var(--jj-v2-violet);">
              <i class="fas fa-chart-line"></i>
            </div>
            <div>
              <h1>Reportes &amp; Avance del Taller</h1>
              <p>Embudo de estados, rendimiento del equipo y servicios más solicitados — <strong>${periodLabels[v2State.repPeriod]}</strong></p>
            </div>
          </div>
          <div class="jj-v2-actions">
            <button type="button" class="jj-btn jj-btn--wa" onclick="window.JJModernV2.openProductionReportWaModal()">
              <i class="fab fa-whatsapp"></i> Compartir Reporte WhatsApp
            </button>
            <button type="button" class="jj-btn jj-btn--primary" onclick="window.JJModernV2.printModernProductionReport()">
              <i class="fas fa-print"></i> Imprimir / PDF
            </button>
            <button type="button" class="jj-btn jj-btn--outline" onclick="window.JJModernV2.exportModernReportsCsv()" title="Exportar pedidos filtrados a CSV">
              <i class="fas fa-file-csv"></i> CSV
            </button>
          </div>
        </div>

        <!-- BARRA DE FILTROS -->
        <div class="jj-filter-bar">
          <div class="jj-filter-row">
            <div class="jj-pill-group" role="group" aria-label="Período de reportes">
              ${['hoy', 'semana', 'mes', 'todo', 'rango'].map((p) => `
                <button type="button" class="jj-pill-btn ${v2State.repPeriod === p ? 'active' : ''}" onclick="window.JJModernV2.setRepFilter('period', '${p}')">
                  ${p === 'rango' ? 'Rango' : periodLabels[p]}
                </button>
              `).join('')}
            </div>

            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <select class="jj-select-compact" onchange="window.JJModernV2.setRepFilter('worker', this.value)" aria-label="Filtrar colaborador">
                <option value="todos" ${v2State.repWorker === 'todos' ? 'selected' : ''}>Todo el Equipo</option>
                ${rep.workersList.map((w) => `<option value="${esc(w)}" ${v2State.repWorker === w ? 'selected' : ''}>${esc(w)}</option>`).join('')}
              </select>

              <select class="jj-select-compact" onchange="window.JJModernV2.setRepFilter('status', this.value)" aria-label="Filtrar estado">
                <option value="todos" ${v2State.repStatus === 'todos' ? 'selected' : ''}>Todos los Estados</option>
                <option value="completados" ${v2State.repStatus === 'completados' ? 'selected' : ''}>Completados / Entregados</option>
                <option value="activos" ${v2State.repStatus === 'activos' ? 'selected' : ''}>En Proceso / Activos</option>
                <option value="atrasados" ${v2State.repStatus === 'atrasados' ? 'selected' : ''}>Atrasados / Rezagados</option>
                <option value="pendientes" ${v2State.repStatus === 'pendientes' ? 'selected' : ''}>Pendientes</option>
                <option value="pausa" ${v2State.repStatus === 'pausa' ? 'selected' : ''}>Pausados / Imprenta</option>
              </select>
            </div>
          </div>

          ${v2State.repPeriod === 'rango' ? `
            <div class="jj-form-2col" style="max-width:460px;">
              <div class="jj-v2-field">
                <label for="jj-rep-from">Desde</label>
                <input id="jj-rep-from" type="date" value="${esc(v2State.repDateFrom)}" onchange="window.JJModernV2.setRepFilter('from', this.value)" />
              </div>
              <div class="jj-v2-field">
                <label for="jj-rep-to">Hasta</label>
                <input id="jj-rep-to" type="date" value="${esc(v2State.repDateTo)}" onchange="window.JJModernV2.setRepFilter('to', this.value)" />
              </div>
            </div>
          ` : ''}
        </div>

        <!-- 4 KPI CARDS EJECUTIVAS -->
        <div class="jj-kpi-grid">
          <div class="jj-kpi-card jj-kpi-card--balance">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Total Pedidos</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-sky-soft); color:var(--jj-v2-sky);">
                <i class="fas fa-boxes-stacked"></i>
              </span>
            </div>
            <div class="jj-kpi-usd">${rep.totalCount}</div>
            <div class="jj-kpi-bs">${rep.inProgressCount} en curso · ${rep.completedCount} cerrados</div>
            <div class="jj-kpi-foot"><span>Período: ${periodLabels[v2State.repPeriod]}</span></div>
          </div>

          <div class="jj-kpi-card jj-kpi-card--income">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Cumplimiento</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-emerald-soft); color:var(--jj-v2-emerald);">
                <i class="fas fa-check-double"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:var(--jj-v2-emerald);">${rep.compliancePct}%</div>
            <div class="jj-kpi-bs">${rep.onTimeCount} de ${rep.completedCount} a tiempo</div>
            <div class="jj-kpi-foot"><span>Prom. en mesa: <strong>${rep.avgMin} min</strong></span></div>
          </div>

          <div class="jj-kpi-card ${rep.overdueCount > 0 ? 'jj-kpi-card--expense' : 'jj-kpi-card--pending'}" style="cursor:pointer;" onclick="window.JJModernV2.setRepFilter('status', 'atrasados')" title="Clic para filtrar atrasados">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">En Proceso / Atrasados</span>
              <span class="jj-kpi-badge-icon" style="background:${rep.overdueCount > 0 ? 'var(--jj-v2-crimson-soft)' : 'var(--jj-v2-amber-soft)'}; color:${rep.overdueCount > 0 ? 'var(--jj-v2-crimson)' : 'var(--jj-v2-amber)'};">
                <i class="fas ${rep.overdueCount > 0 ? 'fa-triangle-exclamation' : 'fa-bolt'}"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:${rep.overdueCount > 0 ? 'var(--jj-v2-crimson)' : 'var(--jj-v2-amber)'};">
              ${rep.inProgressCount} <span style="font-size:14px; font-weight:700;">(${rep.overdueCount} atras.)</span>
            </div>
            <div class="jj-kpi-bs">${rep.overdueCount > 0 ? 'Requieren atención prioritaria' : 'Al día · Cero rezagados'}</div>
            <div class="jj-kpi-foot"><span>Ver atrasados</span><i class="fas fa-chevron-right"></i></div>
          </div>

          <div class="jj-kpi-card jj-kpi-card--pending">
            <div class="jj-kpi-head">
              <span class="jj-kpi-label">Facturación / Ticket</span>
              <span class="jj-kpi-badge-icon" style="background:var(--jj-v2-violet-soft); color:var(--jj-v2-violet);">
                <i class="fas fa-sack-dollar"></i>
              </span>
            </div>
            <div class="jj-kpi-usd" style="color:var(--jj-v2-violet);">${fmtUsd(rep.totalRevenueUsd)}</div>
            <div class="jj-kpi-bs">${fmtBs(rep.totalRevenueBs)}</div>
            <div class="jj-kpi-foot"><span>Ticket prom: <strong class="jj-mono">${fmtUsd(rep.ticketAvgUsd)}</strong> (${rep.pricedCount})</span></div>
          </div>
        </div>

        <!-- ANALÍTICA VISUAL (EMBUDO + TOP SERVICIOS) -->
        <div class="jj-rep-analytics-grid">
          <!-- 1. Embudo de Estados del Taller -->
          <div class="jj-card-panel">
            <div class="jj-panel-head">
              <h3><i class="fas fa-filter" style="color:var(--jj-v2-sky);"></i> Embudo de Estados del Taller</h3>
              <span class="jj-badge jj-badge--muted">${rep.totalCount} pedidos</span>
            </div>
            <div class="jj-funnel-list">
              ${rep.funnel.map((st) => {
                const pctOfTotal = rep.totalCount > 0 ? Math.round((st.count / rep.totalCount) * 100) : 0;
                const barWidth = rep.totalCount > 0 ? Math.max(st.count > 0 ? 6 : 0, Math.round((st.count / maxFunnel) * 100)) : 0;
                return `
                  <div class="jj-funnel-row">
                    <div class="jj-funnel-meta">
                      <span>${esc(st.label)}</span>
                      <span class="jj-mono" style="font-size:12px;">
                        ${st.count} <small style="color:var(--jj-v2-text-muted); font-weight:600;">(${pctOfTotal}%)</small>
                      </span>
                    </div>
                    <div class="jj-funnel-track">
                      <div class="jj-funnel-fill" style="width:${barWidth}%; background:${st.color};"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- 3. Top Tipos de Trabajo / Categorías -->
          <div class="jj-card-panel">
            <div class="jj-panel-head">
              <h3><i class="fas fa-award" style="color:var(--jj-v2-amber);"></i> Top Tipos de Trabajo / Categorías</h3>
              <span class="jj-badge jj-badge--muted">Tasa Bs. ${rep.rate.toFixed(2)}</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              ${rep.topTypes.length ? rep.topTypes.map((t, idx) => {
                const metricVal = t.revenueUsd > 0 ? t.revenueUsd : t.count;
                const widthPct = Math.max(8, Math.round((metricVal / maxTypeMetric) * 100));
                const sharePct = rep.totalRevenueUsd > 0 ? Math.round((t.revenueUsd / rep.totalRevenueUsd) * 100) : (rep.totalCount > 0 ? Math.round((t.count / rep.totalCount) * 100) : 0);
                return `
                  <div class="jj-rank-item">
                    <div class="jj-rank-top">
                      <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                        <span class="jj-rank-num">#${idx + 1}</span>
                        <strong style="font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(t.name)}</strong>
                        <span class="jj-badge jj-badge--sky" style="font-size:10px; padding:2px 7px;">${t.count} ped.</span>
                      </div>
                      <div style="text-align:right; flex-shrink:0;">
                        <strong class="jj-mono" style="font-size:12.5px; color:var(--jj-v2-emerald);">${fmtUsd(t.revenueUsd)}</strong>
                        <span class="jj-mono" style="font-size:10.5px; color:var(--jj-v2-text-muted); display:block;">${fmtBs(round2(t.revenueUsd * rep.rate))} · ${sharePct}%</span>
                      </div>
                    </div>
                    <div class="jj-funnel-track" style="height:6px;">
                      <div class="jj-funnel-fill" style="width:${widthPct}%; background:linear-gradient(90deg,#0d9488,#0284c7);"></div>
                    </div>
                  </div>
                `;
              }).join('') : '<div style="text-align:center; padding:24px; color:var(--jj-v2-text-muted);">Sin servicios registrados en este período.</div>'}
            </div>
          </div>
        </div>

        <!-- 2. RENDIMIENTO DEL EQUIPO -->
        <div class="jj-card-panel">
          <div class="jj-panel-head">
            <h2><i class="fas fa-users" style="color:var(--jj-v2-accent);"></i> Rendimiento del Equipo (${rep.teamRows.length})</h2>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.exportPerformancePDF && window.exportPerformancePDF('${v2State.repPeriod === 'hoy' ? 'today' : (v2State.repPeriod === 'semana' ? 'week' : (v2State.repPeriod === 'mes' ? 'month' : 'all'))}')">
                <i class="fas fa-file-pdf"></i> PDF Rendimiento Clásico
              </button>
            </div>
          </div>

          <div class="jj-table-wrap jj-ledger-desktop">
            <table class="jj-table">
              <thead>
                <tr>
                  <th>Colaborador</th>
                  <th style="text-align:center;">Asignados</th>
                  <th style="text-align:center;">Terminados</th>
                  <th style="text-align:center;">En Curso</th>
                  <th style="text-align:center;">Atrasados</th>
                  <th style="text-align:center;">Prom. Mesa</th>
                  <th>% Avance</th>
                </tr>
              </thead>
              <tbody>
                ${rep.teamRows.map((w) => {
                  const initials = w.name.split(' ').map((x) => x[0] || '').join('').slice(0, 2).toUpperCase() || 'JJ';
                  return `
                    <tr>
                      <td>
                        <div style="display:flex; align-items:center; gap:9px;">
                          <div class="jj-user-avatar-sm" style="width:30px; height:30px; font-size:11.5px;">${esc(initials)}</div>
                          <strong>${esc(w.name)}</strong>
                        </div>
                      </td>
                      <td class="jj-mono" style="text-align:center; font-weight:700;">${w.total}</td>
                      <td style="text-align:center;">
                        ${w.finished > 0
                          ? `<button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="color:var(--jj-v2-emerald);" onclick="window.openWorkerCompletedModal && window.openWorkerCompletedModal('${esc(w.name)}')">${w.finished} <i class="fas fa-arrow-up-right-from-square" style="font-size:9px;"></i></button>`
                          : '<span style="color:var(--jj-v2-text-muted);">0</span>'}
                      </td>
                      <td style="text-align:center;">
                        ${w.active > 0
                          ? `<button type="button" class="jj-btn jj-btn--outline jj-btn--xs" style="color:var(--jj-v2-sky);" onclick="window.openWorkerOrdersModal && window.openWorkerOrdersModal('${esc(w.name)}','active')">${w.active}</button>`
                          : '<span style="color:var(--jj-v2-text-muted);">0</span>'}
                      </td>
                      <td style="text-align:center;">
                        ${w.overdue > 0
                          ? `<button type="button" class="jj-btn jj-btn--danger jj-btn--xs" onclick="window.openWorkerOrdersModal && window.openWorkerOrdersModal('${esc(w.name)}','overdue')">${w.overdue}</button>`
                          : '<span class="jj-badge jj-badge--income">0</span>'}
                      </td>
                      <td class="jj-mono" style="text-align:center; font-size:12px; color:var(--jj-v2-text-muted);">${w.avgMin ? w.avgMin + ' min' : '—'}</td>
                      <td>
                        <div class="jj-team-prog-wrap">
                          <div class="jj-team-prog-bar"><div class="jj-team-prog-fill" style="width:${w.pct}%;"></div></div>
                          <strong class="jj-mono" style="font-size:12px; min-width:34px; text-align:right;">${w.pct}%</strong>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('') || '<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--jj-v2-text-muted);">Sin datos del equipo en este período.</td></tr>'}
              </tbody>
            </table>
          </div>

          <!-- Tarjetas móviles de equipo -->
          <div class="jj-ledger-mobile">
            ${rep.teamRows.map((w) => `
              <div class="jj-ledger-mcard">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong>${esc(w.name)}</strong>
                  <span class="jj-badge jj-badge--income jj-mono">${w.pct}% avance</span>
                </div>
                <div class="jj-team-prog-bar"><div class="jj-team-prog-fill" style="width:${w.pct}%;"></div></div>
                <div style="display:flex; justify-content:space-between; font-size:11.5px; color:var(--jj-v2-text-muted); flex-wrap:wrap; gap:6px;">
                  <span>Asig: <strong>${w.total}</strong></span>
                  <span>Term: <strong style="color:var(--jj-v2-emerald);">${w.finished}</strong></span>
                  <span>En curso: <strong style="color:var(--jj-v2-sky);">${w.active}</strong></span>
                  <span>Atras: <strong style="color:${w.overdue > 0 ? 'var(--jj-v2-crimson)' : 'var(--jj-v2-text-muted)'};">${w.overdue}</strong></span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- DETALLE COLAPSABLE DE PEDIDOS DEL PERÍODO -->
        <div class="jj-card-panel">
          <div class="jj-panel-head" style="margin-bottom:${v2State.repShowOrders ? '12px' : '0'};">
            <h3><i class="fas fa-clipboard-list" style="color:var(--jj-v2-text-muted);"></i> Detalle de Pedidos del Período (${rep.filtered.length})</h3>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.JJModernV2.toggleRepOrdersList()">
                <i class="fas fa-chevron-${v2State.repShowOrders ? 'up' : 'down'}"></i> ${v2State.repShowOrders ? 'Ocultar lista' : 'Ver detalle'}
              </button>
              <button type="button" class="jj-btn jj-btn--outline jj-btn--xs" onclick="window.printReport && window.printReport()">
                <i class="fas fa-print"></i> Reporte Clásico
              </button>
            </div>
          </div>

          ${v2State.repShowOrders ? `
            <div class="jj-table-wrap">
              <table class="jj-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Cliente</th>
                    <th>Servicio / Tipo</th>
                    <th>Responsable</th>
                    <th>Estado</th>
                    <th style="text-align:right;">Monto ($)</th>
                  </tr>
                </thead>
                <tbody>
                  ${rep.filtered.map((o) => `
                    <tr style="cursor:pointer;" onclick="window.detailById && window.detailById('${esc(o.id)}')">
                      <td class="jj-mono" style="font-weight:700;">${esc(o.id)}</td>
                      <td style="font-weight:700;">${esc(o.cliente)}</td>
                      <td>${esc(o.tipo)}${o.motivo ? ` <small style="color:var(--jj-v2-text-muted);">· ${esc(o.motivo)}</small>` : ''}</td>
                      <td>${esc(o.responsable)}</td>
                      <td><span class="jj-badge ${isOrderCompletedStatus(o) ? 'jj-badge--income' : (isOrderOverdueSafe(o) ? 'jj-badge--expense' : 'jj-badge--sky')}">${esc(o.estado)}</span></td>
                      <td class="jj-mono" style="text-align:right; font-weight:700; color:var(--jj-v2-emerald);">${Number(o.costo) > 0 ? fmtUsd(o.costo) : '—'}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="6" style="text-align:center; padding:22px; color:var(--jj-v2-text-muted);">No hay pedidos para mostrar.</td></tr>'}
                </tbody>
              </table>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function setRepFilter(kind, val) {
    if (kind === 'period') v2State.repPeriod = val;
    if (kind === 'worker') v2State.repWorker = val;
    if (kind === 'status') v2State.repStatus = val;
    if (kind === 'from') v2State.repDateFrom = val;
    if (kind === 'to') v2State.repDateTo = val;
    render();
  }

  function toggleRepOrdersList() {
    v2State.repShowOrders = !v2State.repShowOrders;
    render();
  }

  function buildProductionReportWaText() {
    const cfg = getV2Config();
    const rep = computeReportsAnalytics();
    const pNames = { hoy: 'HOY (' + todayYmd() + ')', semana: 'ESTA SEMANA', mes: 'ESTE MES', todo: 'HISTÓRICO COMPLETO', rango: `${v2State.repDateFrom || '...'} a ${v2State.repDateTo || '...'}` };
    const nowStr = new Date().toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
    const brandName = cfg.brand?.name || 'Creaciones JJ';

    const funnelLines = rep.funnel.map((f) => `• ${f.label}: ${f.count}`);
    const teamLines = rep.teamRows.slice(0, 8).map((w) => `• ${w.name}: ${w.finished}/${w.total} (${w.pct}%)${w.overdue > 0 ? ` · ${w.overdue} atras.` : ''}`);
    const topLines = rep.topTypes.slice(0, 5).map((t, i) => `${i + 1}. ${t.name}: ${t.count} ped. (${fmtUsd(t.revenueUsd)})`);

    return [
      `*${brandName.toUpperCase()} — REPORTE DE PRODUCCIÓN Y AVANCE*`,
      `Período: ${pNames[v2State.repPeriod] || v2State.repPeriod}${v2State.repWorker !== 'todos' ? ` · Equipo: ${v2State.repWorker}` : ''}`,
      `Emitido: ${nowStr} · Por: ${state.session?.name || 'Dirección'}`,
      `────────────────────────`,
      `*INDICADORES CLAVE*`,
      `• Total Pedidos: ${rep.totalCount} (${rep.completedCount} cerrados / ${rep.inProgressCount} en curso)`,
      `• Cumplimiento a Tiempo: ${rep.compliancePct}% (${rep.onTimeCount}/${rep.completedCount})`,
      `• Casos Atrasados: ${rep.overdueCount}`,
      `• Tiempo Prom. Mesa: ${rep.avgMin} min`,
      `• Facturación: ${fmtUsd(rep.totalRevenueUsd)} (${fmtBs(rep.totalRevenueBs)})`,
      `• Ticket Promedio: ${fmtUsd(rep.ticketAvgUsd)}`,
      ``,
      `*EMBUDO DE ESTADOS*`,
      ...funnelLines,
      ``,
      `*RENDIMIENTO DEL EQUIPO*`,
      ...(teamLines.length ? teamLines : ['• Sin registros']),
      ``,
      `*TOP SERVICIOS*`,
      ...(topLines.length ? topLines : ['• Sin registros']),
      `────────────────────────`,
      `Generado desde Creaciones JJ v${V2_VERSION}`
    ].join('\n');
  }

  function openProductionReportWaModal() {
    const txt = buildProductionReportWaText();
    openModal(`
      <div class="modal-head">
        <div>
          <h2 style="margin:0; display:flex; align-items:center; gap:8px;">
            <i class="fab fa-whatsapp" style="color:#16a34a;"></i> Compartir Reporte de Producción
          </h2>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
            Resumen gerencial listo para copiar o enviar por WhatsApp.
          </div>
        </div>
        <button class="close-button" data-action="close">×</button>
      </div>
      <pre id="jj-repwa-preview" class="jj-reportz-pre">${esc(txt)}</pre>
      <div class="modal-footer" style="flex-wrap:wrap;">
        <button type="button" class="jj-btn jj-btn--outline" onclick="window.JJModernV2.copyProdReportWa()">
          <i class="fas fa-copy"></i> Copiar Texto
        </button>
        <button type="button" class="jj-btn jj-btn--wa" onclick="window.JJModernV2.sendProdReportWa()">
          <i class="fab fa-whatsapp"></i> Abrir WhatsApp
        </button>
      </div>
    `);
  }

  function copyProdReportWa() {
    const txt = document.getElementById('jj-repwa-preview')?.textContent || '';
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => modernShowToast('Reporte copiado al portapapeles.', 'ok'));
    }
  }

  function sendProdReportWa() {
    const txt = document.getElementById('jj-repwa-preview')?.textContent || '';
    if (!txt) return;
    const phone = String(getV2Config().brand?.whatsapp || '').replace(/\D/g, '');
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(txt)}`
      : `https://wa.me/?text=${encodeURIComponent(txt)}`;
    window.open(url, '_blank');
  }

  function printModernProductionReport() {
    const cfg = getV2Config();
    const rep = computeReportsAnalytics();
    const win = window.open('', '_blank');
    if (!win) {
      modernShowToast('Permite ventanas emergentes para imprimir el PDF.', 'warn');
      return;
    }
    const nowStr = new Date().toLocaleString('es-VE', { dateStyle: 'long', timeStyle: 'short' });
    win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Reporte de Producción — ${esc(cfg.brand.name)}</title>
      <style>
        body{font-family:Inter,Arial,sans-serif;padding:28px;color:#0f172a;font-size:12.5px;line-height:1.45;}
        .head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #0d9488;padding-bottom:12px;margin-bottom:18px;}
        h1{margin:0;font-size:20px;color:#0f172a;} h2{font-size:14px;color:#0f766e;margin:18px 0 8px;border-left:4px solid #0d9488;padding-left:8px;}
        .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px;}
        .kpi{border:1px solid #cbd5e1;border-radius:8px;padding:10px;} .kpi small{color:#64748b;font-weight:700;text-transform:uppercase;font-size:10px;display:block;}
        .kpi strong{font-size:18px;display:block;margin-top:4px;}
        table{width:100%;border-collapse:collapse;margin-bottom:14px;font-size:12px;}
        th{background:#0f172a;color:#fff;padding:7px 9px;text-align:left;} td{padding:7px 9px;border-bottom:1px solid #e2e8f0;}
        @media print{button{display:none!important;}}
      </style></head><body>
      <div class="head">
        <div><h1>${esc(cfg.brand.name)}</h1><div style="color:#64748b;">Reporte Ejecutivo de Producción y Avance</div></div>
        <div style="text-align:right;font-size:11.5px;color:#475569;"><div>Emitido: ${esc(nowStr)}</div><div>Tasa Casa: ${fmtBs(rep.rate)}</div></div>
      </div>
      <div class="kpis">
        <div class="kpi"><small>Total Pedidos</small><strong>${rep.totalCount}</strong><span>${rep.completedCount} cerrados · ${rep.inProgressCount} activos</span></div>
        <div class="kpi"><small>Cumplimiento</small><strong>${rep.compliancePct}%</strong><span>${rep.onTimeCount}/${rep.completedCount} a tiempo</span></div>
        <div class="kpi"><small>Atrasados</small><strong>${rep.overdueCount}</strong><span>Prom. mesa: ${rep.avgMin} min</span></div>
        <div class="kpi"><small>Facturación</small><strong>${fmtUsd(rep.totalRevenueUsd)}</strong><span>${fmtBs(rep.totalRevenueBs)}</span></div>
      </div>
      <h2>Embudo de Estados</h2>
      <table><thead><tr><th>Etapa</th><th>Cantidad</th><th>%</th></tr></thead><tbody>
        ${rep.funnel.map((f) => `<tr><td>${esc(f.label)}</td><td>${f.count}</td><td>${rep.totalCount ? Math.round((f.count / rep.totalCount) * 100) : 0}%</td></tr>`).join('')}
      </tbody></table>
      <h2>Rendimiento del Equipo</h2>
      <table><thead><tr><th>Colaborador</th><th>Asignados</th><th>Terminados</th><th>En Curso</th><th>Atrasados</th><th>% Avance</th></tr></thead><tbody>
        ${rep.teamRows.map((w) => `<tr><td><strong>${esc(w.name)}</strong></td><td>${w.total}</td><td>${w.finished}</td><td>${w.active}</td><td>${w.overdue}</td><td>${w.pct}%</td></tr>`).join('')}
      </tbody></table>
      <h2>Top Tipos de Trabajo</h2>
      <table><thead><tr><th>Servicio</th><th>Pedidos</th><th>Facturación ($)</th><th>Equiv. (Bs.)</th></tr></thead><tbody>
        ${rep.topTypes.map((t) => `<tr><td>${esc(t.name)}</td><td>${t.count}</td><td>${fmtUsd(t.revenueUsd)}</td><td>${fmtBs(round2(t.revenueUsd * rep.rate))}</td></tr>`).join('')}
      </tbody></table>
      <div style="text-align:center;margin-top:20px;"><button onclick="window.print()" style="padding:9px 22px;background:#0d9488;color:#fff;border:none;border-radius:8px;font-weight:bold;cursor:pointer;">Imprimir / Guardar PDF</button></div>
    </body></html>`);
    win.document.close();
  }

  function exportModernReportsCsv() {
    const rep = computeReportsAnalytics();
    const header = ['ID', 'Cliente', 'Tipo', 'Motivo', 'Responsable', 'Estado', 'Entrega', 'DuracionMin', 'MontoUSD', 'MontoBs'];
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [header.join(',')].concat(rep.filtered.map((o) => [
      o.id, o.cliente, o.tipo, o.motivo || '', o.responsable, o.estado,
      normalizeDateToYmd(o.entrega), o.duracionRealMin || 0,
      Number(o.costo || 0).toFixed(2), round2(Number(o.costo || 0) * rep.rate).toFixed(2)
    ].map(csvCell).join(',')));
    const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte_produccion_creaciones_jj_${todayYmd()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    modernShowToast(`CSV exportado (${rep.filtered.length} pedidos).`, 'ok');
  }

  // ==========================================================================
  // 8D. INTEGRACIÓN CON HEADER, RENDER, REFRESH Y ROLES SIN ROMPER LEGACY
  // ==========================================================================
  function syncBotVisibility(isLoggedIn) {
    const bot = document.getElementById('jj-bot-button');
    if (bot) bot.style.display = isLoggedIn ? '' : 'none';
  }

  const legacyShowLogin = window.showLogin;
  const legacyShowWorkspace = window.showWorkspace;
  if (typeof legacyShowLogin === 'function') {
    window.showLogin = function () {
      syncBotVisibility(false);
      closeRatesPopover();
      renderLoginDailyQuote();
      return legacyShowLogin.apply(this, arguments);
    };
  }
  if (typeof legacyShowWorkspace === 'function') {
    window.showWorkspace = function () {
      syncBotVisibility(true);
      renderWorkspaceWelcomeBanner();
      return legacyShowWorkspace.apply(this, arguments);
    };
  }

  function applyRoleUiSync() {
    const sess = state?.session;
    syncBotVisibility(Boolean(sess));
    applyChristmasAmbience();
    updateHeaderRatePill();
    if (!sess) return;
    const roleGroup = sess.roleGroup || normalizeRoleGroup(sess.role || sess.rol);
    const meta = getRoleMeta(roleGroup);
    const pillName = document.getElementById('userPillName');
    if (pillName) {
      pillName.textContent = `${sess.name || 'Usuario'} · ${meta.label.split(' ')[0]}`;
    }
    renderWorkspaceWelcomeBanner();
  }

  // Envolver render() y refresh() sin romper referencias globales
  const legacyRender = window.render;
  const legacyRefresh = window.refresh;

  window.financesView = modernFinancesView;
  window.reportsView = modernReportsView;
  window.settingsView = modernSettingsView;
  window.doLogin = modernDoLogin;
  window.openChangePinModal = modernOpenChangePinModal;

  if (typeof legacyRender === 'function') {
    window.render = function () {
      legacyRender.apply(this, arguments);
      applyRoleUiSync();
    };
  }

  if (typeof legacyRefresh === 'function') {
    window.refresh = async function (showMessage = true) {
      const res = await legacyRefresh.apply(this, arguments);
      v2State.lastSyncAt = new Date().toISOString();
      localStorage.setItem(V2_LAST_SYNC_KEY, v2State.lastSyncAt);

      // Si Code.gs v2 devolvió config o movimientos, fusionar en silencio
      if (state?.data?.appConfig) {
        mergeCloudAppConfig(state.data.appConfig);
      }
      if (Array.isArray(state?.data?.financeMovements)) {
        mergeCloudFinanceMovements(state.data.financeMovements);
      }
      // Cargar config nube y movimientos v2 si el backend los soporta
      if (v2State.cloudV2Supported !== false && state?.session) {
        try {
          const cfgRes = await api('profile_get_app_config', {}, 8000);
          if (cfgRes && (cfgRes.ok || cfgRes.exito)) {
            v2State.cloudV2Supported = true;
            if (cfgRes.config) mergeCloudAppConfig(cfgRes.config);
            if (Array.isArray(cfgRes.financeMovements)) mergeCloudFinanceMovements(cfgRes.financeMovements);
            if (state.screen === 'finances' || state.screen === 'settings') {
              legacyRender.call(this);
            }
          }
        } catch (err) {
          if (String(err?.message || '').toLowerCase().includes('no reconocida')) {
            v2State.cloudV2Supported = false;
          }
        }
      }
      applyRoleUiSync();
      renderLoginQuickProfiles();
      return res;
    };
    window.cargarDatos = window.refresh;
  }

  // Sincronizar con updateBCVRate legacy para que Proveedores y Cierre Caja reflejen la misma tasa
  const legacyUpdateBCV = window.updateBCVRate;
  window.updateBCVRate = function (newRate) {
    const r = round2(parseFloat(newRate));
    if (r > 0) {
      const cfg = getV2Config();
      cfg.rates.houseRate = r;
      saveV2Config(cfg, true);
    }
    if (typeof legacyUpdateBCV === 'function') {
      return legacyUpdateBCV.apply(this, arguments);
    }
  };

  // ==========================================================================
  // 9. MONITOREO DE INACTIVIDAD, ATAJO ALT+L Y ARRANQUE
  // ==========================================================================
  ['click', 'keydown', 'touchstart'].forEach((evName) => {
    document.addEventListener(evName, () => {
      v2State.lastActivityTs = Date.now();
    }, { passive: true });
  });

  document.addEventListener('click', (e) => {
    if (!v2State.ratesPopoverOpen) return;
    const pop = document.getElementById('jj-rates-popover');
    const wrap = document.getElementById('jj-header-rate-wrap');
    if (pop && !pop.contains(e.target) && (!wrap || !wrap.contains(e.target))) {
      closeRatesPopover();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && v2State.ratesPopoverOpen) {
      closeRatesPopover();
    }
    if (e.altKey && e.key.toLowerCase() === 'l' && state?.session && !v2State.locked) {
      e.preventDefault();
      openLockScreen();
    }
  });

  setInterval(() => {
    if (!state?.session || v2State.locked) return;
    const mins = Number(getV2Config().security?.autoLockMinutes || 0);
    if (mins > 0 && (Date.now() - v2State.lastActivityTs) >= mins * 60000) {
      openLockScreen();
    }
  }, 30000);

  // Exponer API pública limpia para handlers inline
  window.JJModernV2 = {
    version: V2_VERSION,
    sha256HexSync,
    hashUserPin,
    getV2Config,
    saveV2Config,
    getActiveHouseRate,
    fetchLiveBcvRates,
    refreshRatesFromHeader,
    toggleRatesPopover,
    closeRatesPopover,
    renderRatesPopover,
    setPopoverRateSource,
    popoverConvert,
    copyPopoverConversion,
    applyChristmasAmbience,
    toggleChristmasMode,
    dismissWelcomeToday,
    setRepFilter,
    toggleRepOrdersList,
    openProductionReportWaModal,
    copyProdReportWa,
    sendProdReportWa,
    printModernProductionReport,
    exportModernReportsCsv,
    pickLoginUser,
    toggleLoginPinEye,
    openLockScreen,
    selectLockUser,
    handleLockUnlock,
    exitFromLock,
    openNewUserV2Modal,
    updateUserRoleV2,
    toggleUserActiveV2,
    setFinFilter,
    setFinSearch,
    openFinanceMovementModal,
    switchModalMoveType,
    convertBsToMoveUsd,
    syncMoveBsPreview,
    deleteFinanceMovement,
    openPendingReceivablesModal,
    openReportZModal,
    copyReportZ,
    sendReportZWhatsApp,
    printReportZ,
    openSettingsTab,
    saveBrandSettings,
    saveHouseRateForm,
    applyBcvAsHouseRate,
    runQuickConverter,
    saveAutoLock,
    exportFullBackupJson,
    importFullBackupJson,
    clearPwaCacheAndReload
  };

  // Arranque seguro al cargar el script
  function bootModernV2() {
    // Limpiar cualquier PIN plano heredado de sesiones viejas
    if (state?.session) {
      state.session = sanitizeSessionObj(state.session);
      store.set('pp_profile_session', state.session);
    }

    applyChristmasAmbience();
    renderLoginQuickProfiles();
    renderLoginDailyQuote();
    updateHeaderRatePill();
    syncBotVisibility(Boolean(state?.session));

    // Si ya estamos dentro del workspace, re-renderizar para activar v2.1 inmediatamente
    if (state?.session) {
      applyRoleUiSync();
      if (['finances', 'reports', 'settings'].includes(state.screen)) {
        render();
      }
    }

    // Consultar siempre tasas BCV oficiales ($ y € con fecha valor) al arrancar
    if (navigator.onLine !== false) {
      fetchLiveBcvRates(true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootModernV2);
  } else {
    bootModernV2();
  }
})();
