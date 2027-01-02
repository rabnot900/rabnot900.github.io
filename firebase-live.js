// === רבנות בא"ח כפיר — מנוע זמן אמת Firebase (v5.4.411) ===
(function() {
  var cfg = (typeof window !== 'undefined' && window.KFIR_FIREBASE_CONFIG) ? window.KFIR_FIREBASE_CONFIG : null;
  var isConfigured = Boolean(cfg && cfg.apiKey && cfg.databaseURL && cfg.projectId);
  window.KFIR_FIREBASE_ACTIVE = false;

  if (!isConfigured) {
    return;
  }

  var HARD_BLOCKED = {
    '8123456': true,
    '8234567': true,
    '9627241': true,
    '8010414': true,
    '8010416': true,
    '8010410': true
  };

  function isBlockedId(uid) {
    if (!uid) return true;
    if (HARD_BLOCKED[uid]) return true;
    var b = (typeof BUILTIN_DEMO_USER_IDS !== 'undefined') ? BUILTIN_DEMO_USER_IDS : null;
    if (Array.isArray(b) && b.indexOf(uid) !== -1) return true;
    if (b && typeof b === 'object' && !Array.isArray(b) && b[uid]) return true;
    return false;
  }

  function cleanId(v) {
    return String(v || '').replace(/[\s\-]/g, '').replace(/\D/g, '').trim();
  }

  function loadScript(src, cb) {
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = cb;
    s.onerror = function() { console.warn('[KFIR-FB] Failed to load', src); };
    document.head.appendChild(s);
  }

  function seedInitialUsersIfEmpty(db) {
    try {
      if (typeof authorizedUsers === 'undefined' || !Array.isArray(authorizedUsers) || !authorizedUsers.length) return;
      if (authorizedUsers.length <= 1 && !window._kfirSheetUsersLoaded) return;
      var payload = {};
      var count = 0;
      authorizedUsers.forEach(function(u) {
        if (!u || !u.id || !u.name) return;
        var uid = cleanId(u.id);
        if (!uid || isBlockedId(uid)) return;
        payload[uid] = Object.assign({}, u, { id: uid, addedAt: Number(u.addedAt || Date.now()) });
        count++;
      });
      if (count > 0) {
        db.ref('rabanut/users').set(payload).catch(function() {});
        console.log('[KFIR-FB] Seeded initial users to Realtime Database:', count);
      }
    } catch (e) {}
  }

  function initFirebaseEngine() {
    try {
      if (typeof firebase === 'undefined' || !firebase.initializeApp) return;
      if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(cfg);
      }
      var db = firebase.database();
      window.KFIR_FIREBASE_DB = db;
      window.KFIR_FIREBASE_ACTIVE = true;
      console.log('[KFIR-FB] Realtime Database LIVE connected (europe-west1) ✓');

      // 1. Live Users Listener (0.1–0.3s WebSocket sync across all 20–30+ phones!)
      db.ref('rabanut/users').on('value', function(snap) {
        try {
          var obj = snap.val();
          if (!obj || typeof obj !== 'object') {
            // Database is brand new/empty: seed it once with our existing authorizedUsers list
            seedInitialUsersIfEmpty(db);
            return;
          }
          var list = Object.keys(obj).map(function(k) { return obj[k]; }).filter(function(u) { return u && u.id && u.name; });
          if (list.length === 0) return;
          var delMap = (typeof deletedUserIdsMap === 'object' && deletedUserIdsMap) ? deletedUserIdsMap : {};
          var clean = list.filter(function(u) {
            var uid = cleanId(u.id);
            if (!uid || isBlockedId(uid)) return false;
            var uAdded = Number(u.addedAt || 0);
            if (delMap[uid] && !(uAdded > Number(delMap[uid] || 0))) return false;
            return true;
          });
          if (clean.length > 0 && typeof authorizedUsers !== 'undefined') {
            var mergedMap = {};
            var mergedList = [];
            var pushSafe = function(u) {
              if (!u || !u.id || !u.name) return;
              var uid = cleanId(u.id);
              if (!uid || isBlockedId(uid)) return;
              var uAdded = Number(u.addedAt || 0);
              if (delMap[uid] && !(uAdded > Number(delMap[uid] || 0))) return;
              if (!mergedMap[uid]) {
                mergedMap[uid] = Object.assign({}, u, { id: uid });
                mergedList.push(mergedMap[uid]);
              } else {
                // Prefer newer Firebase record when timestamps tie or are newer
                mergedMap[uid] = Object.assign({}, mergedMap[uid], u, { id: uid });
                for (var mi = 0; mi < mergedList.length; mi++) {
                  if (cleanId(mergedList[mi].id) === uid) { mergedList[mi] = mergedMap[uid]; break; }
                }
              }
            };
            if (Array.isArray(authorizedUsers)) authorizedUsers.forEach(pushSafe);
            clean.forEach(pushSafe);
            authorizedUsers = mergedList;
            if (typeof PRIMARY_ADMIN_ID !== 'undefined' && !authorizedUsers.some(function(u) { return cleanId(u.id) === PRIMARY_ADMIN_ID; })) {
              authorizedUsers.unshift({ name: 'אליהו אלקסלסי', id: PRIMARY_ADMIN_ID, role: 'commanders' });
            }
            if (typeof saveStateSafely === 'function') saveStateSafely(true);
            var um = document.getElementById('users-manager-modal');
            if (um && !um.classList.contains('hidden') && !(typeof window.kfirIsTypingInUsersModal === 'function' && window.kfirIsTypingInUsersModal()) && typeof renderUsersManagerModalBody === 'function') {
              renderUsersManagerModalBody();
            }
          }
        } catch (e) {}
      });

      // 2. Live Deleted Users Tombstone Listener (instant permanent removal everywhere)
      db.ref('rabanut/deletedUserIds').on('value', function(snap) {
        try {
          var obj = snap.val();
          if (!obj || typeof obj !== 'object') return;
          if (typeof deletedUserIdsMap !== 'object' || !deletedUserIdsMap) window.deletedUserIdsMap = {};
          Object.keys(obj).forEach(function(k) {
            var nid = cleanId(k);
            if (!nid || (typeof PRIMARY_ADMIN_ID !== 'undefined' && nid === PRIMARY_ADMIN_ID)) return;
            deletedUserIdsMap[nid] = Math.max(Number(deletedUserIdsMap[nid] || 0), Number(obj[k] || Date.now()));
          });
        } catch (e) {}
      });

      // 3. Live Join Approval Queue Listener (for QR / 4-digit join code requests)
      db.ref('rabanut/joinQueue').on('value', function(snap) {
        try {
          var obj = snap.val();
          var arr = (obj && typeof obj === 'object')
            ? Object.keys(obj).map(function(k) { return obj[k]; }).filter(function(p) { return p && p.id && p.name; })
            : [];
          if (arr.length >= 0) {
            localStorage.setItem('kfir_pending_joins_v1', JSON.stringify(arr));
            var um = document.getElementById('users-manager-modal');
            if (um && !um.classList.contains('hidden') && window._kfirUsersAddTab === 'qr' && typeof renderUsersManagerModalBody === 'function') {
              renderUsersManagerModalBody();
            }
          }
        } catch (e) {}
      });

      // 4. Live Checklist Override Listeners (Friday + Daily open/close in real time)
      db.ref('rabanut/overrides/friday').on('value', function(snap) {
        var v = snap.val();
        if (v && typeof v === 'object') {
          window.fridayChecklistOverride = v;
          if (typeof updateFridayChecklistVisibility === 'function') updateFridayChecklistVisibility();
        }
      });
      db.ref('rabanut/overrides/daily').on('value', function(snap) {
        var v = snap.val();
        if (v && typeof v === 'object') {
          window.dailyChecklistOverride = v;
          if (typeof updateDailyChecklistDashboardCard === 'function') updateDailyChecklistDashboardCard();
        }
      });

      // Helper APIs for instant <0.2s live writes
      window.kfirFbUpsertUser = function(userObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !userObj || !userObj.id) return Promise.resolve(false);
        var uid = cleanId(userObj.id);
        if (!uid || isBlockedId(uid)) return Promise.resolve(false);
        var updates = {};
        updates['rabanut/users/' + uid] = Object.assign({}, userObj, { id: uid, addedAt: Number(userObj.addedAt || Date.now()) });
        updates['rabanut/deletedUserIds/' + uid] = null;
        updates['rabanut/joinQueue/' + uid] = null;
        return window.KFIR_FIREBASE_DB.ref().update(updates).then(function() { return true; }).catch(function() { return false; });
      };

      window.kfirFbDeleteUser = function(uidRaw) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !uidRaw) return Promise.resolve(false);
        var uid = cleanId(uidRaw);
        if (!uid || (typeof PRIMARY_ADMIN_ID !== 'undefined' && uid === PRIMARY_ADMIN_ID)) return Promise.resolve(false);
        var updates = {};
        updates['rabanut/users/' + uid] = null;
        updates['rabanut/deletedUserIds/' + uid] = Date.now();
        return window.KFIR_FIREBASE_DB.ref().update(updates).then(function() { return true; }).catch(function() { return false; });
      };

      window.kfirFbSetOverride = function(kind, ovObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB) return Promise.resolve(false);
        return window.KFIR_FIREBASE_DB.ref('rabanut/overrides/' + kind).set(ovObj).then(function() { return true; }).catch(function() { return false; });
      };

      window.kfirFbSubmitJoinRequest = function(reqObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !reqObj || !reqObj.id) return Promise.resolve(false);
        var uid = cleanId(reqObj.id);
        if (!uid || isBlockedId(uid)) return Promise.resolve(false);
        return window.KFIR_FIREBASE_DB.ref('rabanut/joinQueue/' + uid).set(Object.assign({}, reqObj, { id: uid, at: Date.now() }))
          .then(function() { return true; }).catch(function() { return false; });
      };

      window.kfirFbCheckUser = function(uidRaw) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !uidRaw) return Promise.resolve(null);
        var uid = cleanId(uidRaw);
        if (!uid || isBlockedId(uid)) return Promise.resolve(null);
        return window.KFIR_FIREBASE_DB.ref('rabanut/users/' + uid).once('value')
          .then(function(snap) { return snap.val() || null; })
          .catch(function() { return null; });
      };

      // Fast image upload to Firebase Storage with 25s timeout + 1 auto-retry on weak signal
      window.kfirFbUploadImage = function(pathKey, dataUrl) {
        if (!window.KFIR_FIREBASE_ACTIVE || !cfg.storageBucket || typeof firebase.storage !== 'function') {
          return Promise.resolve(dataUrl);
        }
        function _attemptOnce(timeoutMs) {
          return new Promise(function(resolve) {
            var settled = false;
            var timer = setTimeout(function() {
              if (!settled) { settled = true; resolve({ ok: false, val: dataUrl }); }
            }, timeoutMs);
            try {
              var ref = firebase.storage().ref().child('rabanut/' + pathKey);
              ref.putString(dataUrl, 'data_url').then(function(snap) {
                return snap.ref.getDownloadURL();
              }).then(function(url) {
                clearTimeout(timer);
                if (!settled) { settled = true; resolve({ ok: Boolean(url && String(url).indexOf('http') === 0), val: url || dataUrl }); }
              }).catch(function() {
                clearTimeout(timer);
                if (!settled) { settled = true; resolve({ ok: false, val: dataUrl }); }
              });
            } catch (e) {
              clearTimeout(timer);
              if (!settled) { settled = true; resolve({ ok: false, val: dataUrl }); }
            }
          });
        }
        return _attemptOnce(25000).then(function(res1) {
          if (res1 && res1.ok) return res1.val;
          return new Promise(function(resolve) {
            setTimeout(function() {
              _attemptOnce(20000).then(function(res2) { resolve((res2 && res2.val) || dataUrl); });
            }, 1200);
          });
        });
      };


      // 5. Live User Audit Log Listener (tracks adds/deletes/restores across all commander devices)
      db.ref('rabanut/userAuditLog').limitToLast(150).on('value', function(snap) {
        try {
          var obj = snap.val();
          if (!obj || typeof obj !== 'object') return;
          var arr = Object.keys(obj).map(function(k) { return obj[k]; }).filter(function(e) { return e && e.at; });
          arr.sort(function(a, b) { return Number(b.at || 0) - Number(a.at || 0); });
          window._kfirUserAuditLog = arr;
          try { localStorage.setItem('kfir_user_audit_log_v1', JSON.stringify(arr.slice(0, 150))); } catch (e) {}
          var um = document.getElementById('users-manager-modal');
          if (um && !um.classList.contains('hidden') && window._kfirUsersRoleFilter === 'history' && typeof renderUsersManagerModalBody === 'function') {
            renderUsersManagerModalBody();
          }
        } catch (e) {}
      });

      window.kfirFbAppendAudit = function(entry) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !entry) return Promise.resolve(false);
        return window.KFIR_FIREBASE_DB.ref('rabanut/userAuditLog').push(entry)
          .then(function() { return true; }).catch(function() { return false; });
      };


      // 6. Live Optional Per-User PIN Hashes & Reset Requests (never stores raw PIN digits!)
      db.ref('rabanut/userPins').on('value', function(snap) {
        try {
          var obj = snap.val();
          window._kfirUserPinHashes = (obj && typeof obj === 'object') ? obj : {};
          try { localStorage.setItem('kfir_user_pin_hashes_v1', JSON.stringify(window._kfirUserPinHashes)); } catch (e) {}
          if (typeof window.kfirRefreshPinSettingsUi === 'function') window.kfirRefreshPinSettingsUi();
          var um = document.getElementById('users-manager-modal');
          if (um && !um.classList.contains('hidden') && !(typeof window.kfirIsTypingInUsersModal === 'function' && window.kfirIsTypingInUsersModal()) && typeof renderUsersManagerModalBody === 'function') {
            renderUsersManagerModalBody();
          }
        } catch (e) {}
      });

      db.ref('rabanut/pinResets').on('value', function(snap) {
        try {
          var obj = snap.val();
          window._kfirPinResetRequests = (obj && typeof obj === 'object') ? obj : {};
          try { localStorage.setItem('kfir_pin_resets_v1', JSON.stringify(window._kfirPinResetRequests)); } catch (e) {}
          var um = document.getElementById('users-manager-modal');
          if (um && !um.classList.contains('hidden') && !(typeof window.kfirIsTypingInUsersModal === 'function' && window.kfirIsTypingInUsersModal()) && typeof renderUsersManagerModalBody === 'function') {
            renderUsersManagerModalBody();
          }
        } catch (e) {}
      });

      window.kfirFbSetUserPin = function(uidRaw, hashStr) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !uidRaw || !hashStr) return Promise.resolve(false);
        var uid = cleanId(uidRaw);
        var updates = {};
        updates['rabanut/userPins/' + uid] = String(hashStr);
        updates['rabanut/pinResets/' + uid] = null;
        return window.KFIR_FIREBASE_DB.ref().update(updates).then(function() { return true; }).catch(function() { return false; });
      };

      window.kfirFbClearUserPin = function(uidRaw) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !uidRaw) return Promise.resolve(false);
        var uid = cleanId(uidRaw);
        var updates = {};
        updates['rabanut/userPins/' + uid] = null;
        updates['rabanut/pinResets/' + uid] = null;
        return window.KFIR_FIREBASE_DB.ref().update(updates).then(function() { return true; }).catch(function() { return false; });
      };

      window.kfirFbRequestPinReset = function(uidRaw, nameStr) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !uidRaw) return Promise.resolve(false);
        var uid = cleanId(uidRaw);
        return window.KFIR_FIREBASE_DB.ref('rabanut/pinResets/' + uid).set({
          id: uid,
          name: String(nameStr || ''),
          at: Date.now()
        }).then(function() { return true; }).catch(function() { return false; });
      };


      // 7. Live Pre-Login Force-Update Check (runs BEFORE login in ~0.1s!)
      function kfirCmpVer(a, b) {
        var pa = String(a || '0').replace(/^v/i, '').split('.').map(function(n) { return parseInt(n, 10) || 0; });
        var pb = String(b || '0').replace(/^v/i, '').split('.').map(function(n) { return parseInt(n, 10) || 0; });
        for (var i = 0; i < 3; i++) {
          if ((pa[i] || 0) < (pb[i] || 0)) return -1;
          if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        }
        return 0;
      }

      function kfirShowForceUpdateOverlay(curVer, minVer, msgTxt) {
        var id = 'kfir-fb-force-update-overlay';
        var el = document.getElementById(id);
        if (!el) {
          el = document.createElement('div');
          el.id = id;
          el.dir = 'rtl';
          el.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(15,23,42,0.96);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,-apple-system,sans-serif;';
          document.body.appendChild(el);
        }
        el.innerHTML =
          '<div style="width:100%;max-width:340px;background:#1e293b;border:1.5px solid #334155;border-radius:26px;padding:24px 20px;text-align:center;color:#fff;box-shadow:0 20px 50px rgba(0,0,0,0.5);">' +
            '<div style="font-size:44px;margin-bottom:8px;">⬆️</div>' +
            '<div style="font-size:19px;font-weight:900;margin-bottom:6px;">נדרש עדכון גרסה</div>' +
            '<div style="font-size:12.5px;color:#cbd5e1;font-weight:700;margin-bottom:10px;">הגרסה שלך: v' + curVer + ' • נדרשת: v' + minVer + '</div>' +
            '<div style="font-size:12px;color:#94a3b8;line-height:1.5;margin-bottom:18px;">' + (msgTxt || 'יצאה גרסה חדשה עם שיפורי מהירות והבטחה. לחץ לעדכון מיידי.') + '</div>' +
            '<button id="kfir-fb-force-upd-btn" type="button" style="width:100%;padding:13px;border:none;border-radius:14px;background:linear-gradient(135deg,#22c55e,#16a34a);color:#052e16;font-size:14px;font-weight:900;cursor:pointer;">עדכן עכשיו לייב</button>' +
          '</div>';
        var b = document.getElementById('kfir-fb-force-upd-btn');
        if (b) b.onclick = function() {
          b.textContent = 'מעדכן...';
          b.disabled = true;
          var doReload = function() {
            var sep = location.search ? '&' : '?';
            location.replace(location.pathname + location.search + sep + 'upd=' + Date.now() + location.hash);
          };
          if (typeof caches !== 'undefined' && caches.keys) {
            caches.keys().then(function(keys) {
              return Promise.all(keys.map(function(k) { return caches.delete(k); }));
            }).then(function() {
              if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
                return navigator.serviceWorker.getRegistrations().then(function(regs) {
                  return Promise.all(regs.map(function(r) { return r.update().catch(function() {}); }));
                });
              }
            }).finally(doReload);
          } else {
            doReload();
          }
        };
      }

      db.ref('rabanut/forceUpdate').on('value', function(snap) {
        try {
          var v = snap.val();
          if (!v || typeof v !== 'object') return;
          window._kfirFbForceUpdateCfg = v;
          if (typeof window.kfirRefreshForceUpdateUi === 'function') window.kfirRefreshForceUpdateUi();
          var curVer = (typeof CURRENT_APP_VERSION !== 'undefined' && CURRENT_APP_VERSION) ? String(CURRENT_APP_VERSION) : '5.4.352';
          if (v.enabled && v.minVersion && kfirCmpVer(curVer, v.minVersion) < 0) {
            kfirShowForceUpdateOverlay(curVer, String(v.minVersion), v.message || '');
          } else {
            var old = document.getElementById('kfir-fb-force-update-overlay');
            if (old) old.remove();
          }
        } catch (e) {}
      });

      window.kfirFbSetForceUpdate = function(cfgObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !cfgObj) return Promise.resolve(false);
        return window.KFIR_FIREBASE_DB.ref('rabanut/forceUpdate').set(cfgObj)
          .then(function() { return true; }).catch(function() { return false; });
      };


      // 8. Live 1-Tap Maintenance Mode (locks all non-admin users in ~0.1s until commander releases)
      function kfirIsPrimaryAdminNow() {
        try {
          var adminId = (typeof PRIMARY_ADMIN_ID !== 'undefined' && PRIMARY_ADMIN_ID) ? String(PRIMARY_ADMIN_ID) : '8010415';
          var uid = (typeof currentUser !== 'undefined' && currentUser && currentUser.id) ? cleanId(currentUser.id) : '';
          return Boolean(uid && uid === adminId);
        } catch (e) { return false; }
      }

      function kfirShowMaintenanceOverlay(msgTxt) {
        if (kfirIsPrimaryAdminNow()) {
          var oldA = document.getElementById('kfir-fb-maintenance-overlay');
          if (oldA) oldA.remove();
          return;
        }
        var id = 'kfir-fb-maintenance-overlay';
        var el = document.getElementById(id);
        if (!el) {
          el = document.createElement('div');
          el.id = id;
          el.dir = 'rtl';
          el.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:linear-gradient(160deg,#0f172a,#1e293b);display:flex;align-items:center;justify-content:center;padding:22px;font-family:system-ui,-apple-system,sans-serif;';
          document.body.appendChild(el);
        }
        el.innerHTML =
          '<div style="width:100%;max-width:340px;background:#1e293b;border:1.5px solid #f59e0b;border-radius:26px;padding:26px 22px;text-align:center;color:#fff;box-shadow:0 24px 60px rgba(0,0,0,0.55);">' +
            '<div style="font-size:48px;margin-bottom:10px;">🛠️</div>' +
            '<div style="font-size:20px;font-weight:900;color:#fbbf24;margin-bottom:8px;">האפליקציה / האתר בתחזוקה</div>' +
            '<div style="font-size:13px;color:#e2e8f0;line-height:1.6;font-weight:700;margin-bottom:14px;">' + (msgTxt || 'אנו מבצעים עדכון ותחזוקה קצרה במערכת. הגישה תיפתח אוטומטית ברגע שנסיים.') + '</div>' +
            '<div style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:999px;background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);color:#fde68a;font-size:11.5px;font-weight:800;">⏳ ממתין לשחרור המנהל...</div>' +
          '</div>';
      }

      window.kfirApplyMaintenanceState = function() {
        var v = window._kfirFbMaintenanceCfg;
        if (v && v.enabled && !kfirIsPrimaryAdminNow()) {
          kfirShowMaintenanceOverlay(v.message || '');
        } else {
          var old = document.getElementById('kfir-fb-maintenance-overlay');
          if (old) old.remove();
        }
      };

      db.ref('rabanut/maintenance').on('value', function(snap) {
        try {
          var v = snap.val();
          window._kfirFbMaintenanceCfg = (v && typeof v === 'object') ? v : { enabled: false, message: '' };
          window.kfirApplyMaintenanceState();
          if (typeof window.kfirRefreshMaintenanceUi === 'function') window.kfirRefreshMaintenanceUi();
        } catch (e) {}
      });

      window.kfirFbSetMaintenance = function(cfgObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !cfgObj) return Promise.resolve(false);
        return window.KFIR_FIREBASE_DB.ref('rabanut/maintenance').set(cfgObj)
          .then(function() { return true; }).catch(function() { return false; });
      };


      // 9. Live Eruv Repair Log per camp (peles & bekaot)
      db.ref('rabanut/eruvRepair').on('value', function(snap) {
        try {
          var obj = snap.val();
          window._kfirEruvRepairs = (obj && typeof obj === 'object') ? obj : {};
          try { localStorage.setItem('kfir_eruv_repairs_v1', JSON.stringify(window._kfirEruvRepairs)); } catch (e) {}
          if (typeof window.kfirRenderEruvRepairBox === 'function') window.kfirRenderEruvRepairBox();
        } catch (e) {}
      });

      window.kfirFbSaveEruvRepair = function(campKey, dataObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !campKey) return Promise.resolve(false);
        return window.KFIR_FIREBASE_DB.ref('rabanut/eruvRepair/' + campKey).set(dataObj)
          .then(function() { return true; }).catch(function() { return false; });
      };


      // 10. Global Offline Queue (auto-saves when signal drops & flushes live on reconnect!)
      var OQ_KEY = 'kfir_offline_queue_v1';
      function getOQ() {
        try { var a = JSON.parse(localStorage.getItem(OQ_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
      }
      function setOQ(arr) {
        try { localStorage.setItem(OQ_KEY, JSON.stringify(arr || [])); } catch (e) {}
        renderOfflinePill((arr || []).length);
      }
      function renderOfflinePill(cnt) {
        var id = 'kfir-offline-queue-pill';
        var el = document.getElementById(id);
        if (!cnt && navigator.onLine !== false) {
          if (el) el.remove();
          return;
        }
        if (!el) {
          el = document.createElement('div');
          el.id = id;
          el.dir = 'rtl';
          el.style.cssText = 'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:99990;background:#0f172a;color:#fde047;border:1.5px solid #f59e0b;border-radius:999px;padding:7px 14px;font-size:11.5px;font-weight:900;box-shadow:0 8px 22px rgba(0,0,0,0.35);white-space:nowrap;font-family:system-ui,sans-serif;';
          document.body.appendChild(el);
        }
        el.textContent = navigator.onLine === false
          ? ('📶 אין קליטה — נשמרו ' + cnt + ' פעולות לשליחה אוטומטית')
          : ('⏳ מסנכרן ' + cnt + ' פעולות שנשמרו אופליין...');
      }
      window.kfirQueueOfflineOp = function(op) {
        var q = getOQ();
        q.push(Object.assign({}, op, { queuedAt: Date.now() }));
        setOQ(q.slice(-60));
      };
      window.kfirFlushOfflineQueue = async function() {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || navigator.onLine === false) return;
        var q = getOQ();
        if (!q.length) return;
        var remaining = [];
        var sent = 0;
        for (var i = 0; i < q.length; i++) {
          var op = q[i];
          try {
            if (op.kind === 'eruvRepair' && op.camp) {
              await window.KFIR_FIREBASE_DB.ref('rabanut/eruvRepair/' + op.camp).set(op.data);
              sent++;
            } else if (op.kind === 'upsertUser' && op.user && op.user.id) {
              await window.KFIR_FIREBASE_DB.ref('rabanut/users/' + cleanId(op.user.id)).set(op.user);
              sent++;
            } else if (op.kind === 'audit' && op.entry) {
              await window.KFIR_FIREBASE_DB.ref('rabanut/userAuditLog').push(op.entry);
              sent++;
            }
          } catch (e) {
            remaining.push(op);
          }
        }
        setOQ(remaining);
        if (sent > 0 && typeof showToast === 'function') {
          showToast('🟢 הקליטה חזרה — ' + sent + ' עדכונים נשלחו לייב!');
        }
      };
      window.addEventListener('online', function() { setTimeout(window.kfirFlushOfflineQueue, 400); });
      window.addEventListener('offline', function() { renderOfflinePill(getOQ().length); });
      setTimeout(function() { renderOfflinePill(getOQ().length); window.kfirFlushOfflineQueue(); }, 1800);
      // Global smart Storage upload helper for any photo across the app
      window.kfirSmartUploadPhoto = function(folder, dataUrl) {
        if (!dataUrl || String(dataUrl).indexOf('data:image') !== 0) return Promise.resolve(dataUrl);
        if (typeof window.kfirFbUploadImage === 'function' && window.KFIR_FIREBASE_ACTIVE) {
          return window.kfirFbUploadImage(String(folder || 'photos') + '/' + Date.now() + '.jpg', dataUrl);
        }
        return Promise.resolve(dataUrl);
      };


      // 9. Live User Presence (rabanut/userPresence)
      window.KFIR_USER_PRESENCE = window.KFIR_USER_PRESENCE || {};
      function formatNowHebTime() {
        try {
          var d = new Date();
          var hh = String(d.getHours()).padStart(2, '0');
          var mm = String(d.getMinutes()).padStart(2, '0');
          var dd = String(d.getDate()).padStart(2, '0');
          var mo = String(d.getMonth() + 1).padStart(2, '0');
          return dd + '/' + mo + ' ' + hh + ':' + mm;
        } catch (e) { return 'עכשיו'; }
      }
      db.ref('rabanut/userPresence').on('value', function(snap) {
        try {
          window.KFIR_USER_PRESENCE = (snap.val() && typeof snap.val() === 'object') ? snap.val() : {};
          var umP = document.getElementById('users-manager-modal');
          if (umP && !umP.classList.contains('hidden') && !(typeof window.kfirIsTypingInUsersModal === 'function' && window.kfirIsTypingInUsersModal()) && typeof renderUsersManagerModalBody === 'function') {
            renderUsersManagerModalBody();
          }
        } catch (e) {}
      });
      window.kfirFbBeatPresence = function(uidRaw, isOffline) {
        try {
          var uid = cleanId(uidRaw || (typeof currentUser !== 'undefined' && currentUser && currentUser.id));
          if (!uid || isBlockedId(uid)) return;
          var onlineNow = !isOffline && (typeof document === 'undefined' || !document.hidden);
          var rec = { online: onlineNow, lastSeenAt: Date.now(), lastSeenStr: formatNowHebTime() };
          window.KFIR_USER_PRESENCE[uid] = rec;
          if (window.KFIR_FIREBASE_DB) {
            var pRef = window.KFIR_FIREBASE_DB.ref('rabanut/userPresence/' + uid);
            pRef.set(rec).catch(function() {});
            if (onlineNow && typeof pRef.onDisconnect === 'function') {
              pRef.onDisconnect().update({ online: false, lastSeenAt: Date.now(), lastSeenStr: formatNowHebTime() }).catch(function() {});
            }
          }
        } catch (e) {}
      };
      if (!window._kfirInstantPresenceBound) {
        window._kfirInstantPresenceBound = true;
        document.addEventListener('visibilitychange', function() {
          if (typeof isUserAuthenticated !== 'undefined' && isUserAuthenticated && typeof currentUser !== 'undefined' && currentUser && currentUser.id) {
            window.kfirFbBeatPresence(currentUser.id, document.hidden);
          }
        });
        window.addEventListener('pagehide', function() {
          if (typeof isUserAuthenticated !== 'undefined' && isUserAuthenticated && typeof currentUser !== 'undefined' && currentUser && currentUser.id) {
            window.kfirFbBeatPresence(currentUser.id, true);
          }
        });
        window.addEventListener('beforeunload', function() {
          if (typeof isUserAuthenticated !== 'undefined' && isUserAuthenticated && typeof currentUser !== 'undefined' && currentUser && currentUser.id) {
            window.kfirFbBeatPresence(currentUser.id, true);
          }
        });
      }
      if (typeof isUserAuthenticated !== 'undefined' && isUserAuthenticated && typeof currentUser !== 'undefined' && currentUser && currentUser.id) {
        window.kfirFbBeatPresence(currentUser.id);
      }
      if (!window._kfirPresenceTimer) {
        window._kfirPresenceTimer = setInterval(function() {
          if (typeof isUserAuthenticated !== 'undefined' && isUserAuthenticated && typeof currentUser !== 'undefined' && currentUser && currentUser.id) {
            window.kfirFbBeatPresence(currentUser.id);
          }
        }, 60000);
      }

      // 10. Smart Sheet -> Firebase User Backfill (never restores deleted/blocked users)
      window.kfirFbSyncUsersFromSheet = function(sheetList) {
        try {
          if (!window.KFIR_FIREBASE_DB || !Array.isArray(sheetList) || !sheetList.length) return;
          var delMap = (typeof deletedUserIdsMap === 'object' && deletedUserIdsMap) ? deletedUserIdsMap : {};
          window.KFIR_FIREBASE_DB.ref('rabanut/users').once('value').then(function(snap) {
            var existing = (snap.val() && typeof snap.val() === 'object') ? snap.val() : {};
            var updates = {};
            var added = 0;
            sheetList.forEach(function(u) {
              if (!u || !u.id || !u.name) return;
              var uid = cleanId(u.id);
              if (!uid || isBlockedId(uid)) return;
              var uAdded = Number(u.addedAt || 0);
              if (delMap[uid] && !(uAdded > Number(delMap[uid] || 0))) return;
              if (!existing[uid]) {
                updates['rabanut/users/' + uid] = Object.assign({}, u, { id: uid, addedAt: uAdded || Date.now() });
                added++;
              }
            });
            if (added > 0) {
              window.KFIR_FIREBASE_DB.ref().update(updates).catch(function() {});
              console.log('[KFIR-FB] Backfilled users from Sheet to Firebase:', added);
            }
          }).catch(function() {});
        } catch (e) {}
      };

      // 11. Live Dashboard & Alerts Summary (rabanut/liveSummary — ~0.2s instant load!)
      window._kfirLastLiveSummaryAt = Number(window._kfirLastLiveSummaryAt || 0);
      var _kfirLiveSummaryTimer = null;

      function kfirSlimAlertEntry(entry) {
        if (typeof entry === 'string') return entry.length > 400 ? entry.slice(0, 400) : entry;
        if (entry && typeof entry === 'object') {
          var clean = {};
          Object.keys(entry).forEach(function(k) {
            var v = entry[k];
            if (k === 'photo' || k === 'photos' || k === 'image' || k === 'images') return;
            if (typeof v === 'string' && (v.indexOf('data:image') === 0 || v.length > 400)) return;
            clean[k] = v;
          });
          return clean;
        }
        return entry;
      }

      function kfirBuildLiveSummaryPayload(reasonTs) {
        var scores = { peles: 0, bekaot: 0, saara: 0 };
        if (typeof campScores !== 'undefined' && campScores && typeof campScores === 'object') {
          ['peles', 'bekaot', 'saara'].forEach(function(c) {
            var n = Number(campScores[c]);
            scores[c] = isFinite(n) ? n : 0;
          });
        }
        var alerts = [];
        if (typeof pushAlertsLog !== 'undefined' && Array.isArray(pushAlertsLog)) {
          alerts = pushAlertsLog.slice(0, 40).map(kfirSlimAlertEntry).filter(Boolean);
        }
        var jDone = {};
        if (typeof journalDoneByDate !== 'undefined' && journalDoneByDate && typeof journalDoneByDate === 'object') {
          var jKeys = Object.keys(journalDoneByDate).sort().slice(-14);
          jKeys.forEach(function(jk) {
            if (journalDoneByDate[jk] && typeof journalDoneByDate[jk] === 'object') {
              jDone[jk] = journalDoneByDate[jk];
            }
          });
        }
        var scOut = null;
        if (typeof shabbatClosingInfo !== 'undefined' && shabbatClosingInfo && typeof shabbatClosingInfo === 'object') {
          scOut = {
            pelesCount: String(shabbatClosingInfo.pelesCount || '').trim(),
            pelesCompanies: String(shabbatClosingInfo.pelesCompanies || '').trim(),
            bekaotCount: String(shabbatClosingInfo.bekaotCount || '').trim(),
            bekaotCompanies: String(shabbatClosingInfo.bekaotCompanies || '').trim(),
            saaraCount: String(shabbatClosingInfo.saaraCount || '').trim(),
            saaraCompanies: String(shabbatClosingInfo.saaraCompanies || '').trim(),
            hagnamCompany: String(shabbatClosingInfo.hagnamCompany || '').trim(),
            updatedBy: String(shabbatClosingInfo.updatedBy || '').trim(),
            updatedAt: Number(shabbatClosingInfo.updatedAt || 0),
            _fieldTs: (shabbatClosingInfo._fieldTs && typeof shabbatClosingInfo._fieldTs === 'object') ? shabbatClosingInfo._fieldTs : {}
          };
        }
        var siOut = null;
        if (typeof shabbatInfo !== 'undefined' && shabbatInfo && typeof shabbatInfo === 'object') {
          siOut = {
            parasha: String(shabbatInfo.parasha || '').trim(),
            inTime: String(shabbatInfo.inTime || '').trim(),
            outTime: String(shabbatInfo.outTime || '').trim(),
            updatedAt: Number(shabbatInfo.updatedAt || 0)
          };
        }
        return {
          updatedAt: Number(reasonTs || Date.now()),
          campScores: scores,
          pushAlertsLog: alerts,
          alertsCount: alerts.length,
          lastWeeklyResetAt: (typeof lastWeeklyResetAt !== 'undefined') ? Number(lastWeeklyResetAt || 0) : 0,
          cleanSlateResetAt: (typeof cleanSlateResetAt !== 'undefined') ? Number(cleanSlateResetAt || 0) : 0,
          journalDoneByDate: jDone,
          shabbatClosingInfo: scOut,
          shabbatInfo: siOut
        };
      }

      window.kfirFbPublishLiveSummary = function(reasonTs, immediate) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB) return;
        var doWrite = function() {
          try {
            var payload = kfirBuildLiveSummaryPayload(reasonTs);
            // Avoid overwriting a newer summary with empty all-zero startup state
            var _scH = payload.shabbatClosingInfo;
            var hasShabClosing = Boolean(_scH && (_scH.pelesCount || _scH.pelesCompanies || _scH.bekaotCount || _scH.bekaotCompanies || _scH.saaraCount || _scH.saaraCompanies || _scH.hagnamCompany));
            var hasData = (payload.campScores.peles > 0 || payload.campScores.bekaot > 0 || payload.campScores.saara > 0 || payload.alertsCount > 0 || Object.keys(payload.journalDoneByDate).length > 0 || hasShabClosing);
            if (!hasData && !window._kfirSheetUsersLoaded && !window._kfirLastLiveSummaryAt) return;
            window._kfirLastLiveSummaryAt = Math.max(window._kfirLastLiveSummaryAt || 0, payload.updatedAt);
            window.KFIR_FIREBASE_DB.ref('rabanut/liveSummary').set(payload).catch(function() {});
          } catch (e) {}
        };
        if (_kfirLiveSummaryTimer) clearTimeout(_kfirLiveSummaryTimer);
        if (immediate) {
          doWrite();
        } else {
          _kfirLiveSummaryTimer = setTimeout(doWrite, 180);
        }
      };

      db.ref('rabanut/liveSummary').on('value', function(snap) {
        try {
          var v = snap.val();
          if (!v || typeof v !== 'object') {
            // Seed once if we already have real local/sheet data
            if (window._kfirSheetUsersLoaded) window.kfirFbPublishLiveSummary(Date.now(), true);
            return;
          }
          var remAt = Number(v.updatedAt || 0);
          if (remAt && typeof lastLocalMutationAt !== 'undefined' && lastLocalMutationAt && remAt < lastLocalMutationAt && (Date.now() - lastLocalMutationAt) < 12000) {
            return;
          }
          window._kfirLastLiveSummaryAt = Math.max(window._kfirLastLiveSummaryAt || 0, remAt);
          var changed = false;

          if (v.campScores && typeof v.campScores === 'object' && typeof campScores !== 'undefined' && campScores && typeof campScores === 'object') {
            var localAllZero = (!Number(campScores.peles) && !Number(campScores.bekaot) && !Number(campScores.saara));
            var remoteHasScore = (Number(v.campScores.peles) > 0 || Number(v.campScores.bekaot) > 0 || Number(v.campScores.saara) > 0);
            if (remoteHasScore || localAllZero || (remAt && remAt >= (window._kfirLastAppliedSheetTs || 0))) {
              ['peles', 'bekaot', 'saara'].forEach(function(c) {
                var rVal = Number(v.campScores[c]);
                var lVal = Number(campScores[c] || 0);
                // Never allow a lower stale liveSummary score to downgrade a locally verified higher archive score
                if (typeof v.campScores[c] === 'number' && (localAllZero || rVal > lVal || (remAt && remAt > (window._kfirLastArchiveScoreAt || 0) && rVal !== lVal))) {
                  campScores[c] = v.campScores[c];
                  changed = true;
                }
              });
            }
          }

          if (Array.isArray(v.pushAlertsLog) && v.pushAlertsLog.length > 0 && typeof pushAlertsLog !== 'undefined') {
            var localEmpty = !Array.isArray(pushAlertsLog) || pushAlertsLog.length === 0;
            if (localEmpty || remAt >= (window._kfirLastAppliedSheetTs || 0)) {
              pushAlertsLog = v.pushAlertsLog.slice();
              changed = true;
            }
          }

          if (v.journalDoneByDate && typeof v.journalDoneByDate === 'object' && typeof journalDoneByDate !== 'undefined' && journalDoneByDate && typeof journalDoneByDate === 'object') {
            Object.keys(v.journalDoneByDate).forEach(function(jk) {
              if (!journalDoneByDate[jk] && v.journalDoneByDate[jk]) {
                journalDoneByDate[jk] = v.journalDoneByDate[jk];
                changed = true;
              } else if (journalDoneByDate[jk] && v.journalDoneByDate[jk] && typeof journalDoneByDate[jk] === 'object' && typeof v.journalDoneByDate[jk] === 'object') {
                if (Number(v.journalDoneByDate[jk].updatedAt || 0) > Number(journalDoneByDate[jk].updatedAt || 0)) {
                  journalDoneByDate[jk] = Object.assign({}, journalDoneByDate[jk], v.journalDoneByDate[jk]);
                  changed = true;
                }
              }
            });
          }

          if ((v.shabbatClosingInfo && typeof v.shabbatClosingInfo === 'object') || (v.shabbatInfo && typeof v.shabbatInfo === 'object')) {
            try { kfirApplyRemoteShabClosing(v.shabbatClosingInfo, v.shabbatInfo); } catch (eScLs) {}
          }

                    if (typeof v.lastWeeklyResetAt === 'number' && typeof lastWeeklyResetAt !== 'undefined' && v.lastWeeklyResetAt > Number(lastWeeklyResetAt || 0)) {
            lastWeeklyResetAt = v.lastWeeklyResetAt;
            changed = true;
          }
          if (typeof v.cleanSlateResetAt === 'number' && typeof cleanSlateResetAt !== 'undefined' && v.cleanSlateResetAt > Number(cleanSlateResetAt || 0)) {
            cleanSlateResetAt = v.cleanSlateResetAt;
            changed = true;
          }

          if (changed) {
            if (typeof saveStateSafely === 'function') saveStateSafely(true);
            if (typeof recomputeWeeklyCampScoresFromArchive === 'function') { try { recomputeWeeklyCampScoresFromArchive(); } catch (e) {} }
            if (typeof updateHomeScores === 'function') { try { updateHomeScores(true); } catch (e) {} }
            if (typeof updateHomeAlertsBadge === 'function') { try { updateHomeAlertsBadge(); } catch (e) {} }
            if (typeof renderUpdatesTicker === 'function') { try { renderUpdatesTicker(); } catch (e) {} }
            var alModal = document.getElementById('alerts-modal');
            if (alModal && !alModal.classList.contains('hidden') && typeof openAlertsModal === 'function') {
              try { openAlertsModal(); } catch (e) {}
            }
          }
        } catch (e) {}
      });

      function kfirMergeShabClosingFb(loc, rem) {
        var L = (loc && typeof loc === 'object') ? loc : {};
        var R = (rem && typeof rem === 'object') ? rem : {};
        var lFt = (L._fieldTs && typeof L._fieldTs === 'object') ? L._fieldTs : {};
        var rFt = (R._fieldTs && typeof R._fieldTs === 'object') ? R._fieldTs : {};
        var lBaseTs = Number(L.updatedAt || 0);
        var rBaseTs = Number(R.updatedAt || 0);
        var out = {
          pelesCount: '', pelesCompanies: '',
          bekaotCount: '', bekaotCompanies: '',
          saaraCount: '', saaraCompanies: '',
          hagnamCompany: '',
          updatedBy: '', updatedAt: 0,
          _fieldTs: {}
        };
        var pickSec = function(secKey, keys) {
          var lHas = keys.some(function(k) { return String(L[k] || '').trim() !== ''; });
          var rHas = keys.some(function(k) { return String(R[k] || '').trim() !== ''; });
          var lTs = Number(lFt[secKey] || (lHas ? lBaseTs : 0));
          var rTs = Number(rFt[secKey] || (rHas ? rBaseTs : 0));
          var useRemote;
          if (rHas && !lHas) useRemote = true;
          else if (lHas && !rHas) useRemote = false;
          else useRemote = (rTs >= lTs);
          var src = useRemote ? R : L;
          keys.forEach(function(k) { out[k] = String(src[k] || '').trim(); });
          out._fieldTs[secKey] = useRemote ? rTs : lTs;
        };
        pickSec('peles', ['pelesCount', 'pelesCompanies']);
        pickSec('bekaot', ['bekaotCount', 'bekaotCompanies']);
        pickSec('saara', ['saaraCount', 'saaraCompanies']);
        pickSec('hagnam', ['hagnamCompany']);
        if (rBaseTs >= lBaseTs) {
          out.updatedAt = rBaseTs;
          out.updatedBy = String(R.updatedBy || L.updatedBy || '').trim();
        } else {
          out.updatedAt = lBaseTs;
          out.updatedBy = String(L.updatedBy || R.updatedBy || '').trim();
        }
        return out;
      }

      window.kfirFbSaveShabbatClosing = function(scObj, siObj) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB) return;
        try {
          var payload = {
            updatedAt: Date.now(),
            shabbatClosingInfo: (scObj && typeof scObj === 'object') ? scObj : null,
            shabbatInfo: (siObj && typeof siObj === 'object') ? siObj : null
          };
          window.KFIR_FIREBASE_DB.ref('rabanut/shabbatClosing').set(payload).catch(function() {});
        } catch (e) {}
      };

      function kfirApplyRemoteShabClosing(remSc, remSi) {
        var didChange = false;
        if (remSc && typeof remSc === 'object' && typeof shabbatClosingInfo !== 'undefined') {
          var prevJson = JSON.stringify(shabbatClosingInfo || {});
          var merged = kfirMergeShabClosingFb(shabbatClosingInfo, remSc);
          if (JSON.stringify(merged) !== prevJson) {
            shabbatClosingInfo = merged;
            didChange = true;
            try { localStorage.setItem('kfir_shabbat_closing_v1', JSON.stringify(shabbatClosingInfo)); } catch (eLs) {}
          }
        }
        if (remSi && typeof remSi === 'object' && typeof shabbatInfo !== 'undefined' && shabbatInfo) {
          var remSiTs = Number(remSi.updatedAt || 0);
          var locSiTs = Number(shabbatInfo.updatedAt || 0);
          if ((remSi.parasha || remSi.inTime || remSi.outTime) && remSiTs >= locSiTs) {
            if (shabbatInfo.parasha !== remSi.parasha || shabbatInfo.inTime !== remSi.inTime || shabbatInfo.outTime !== remSi.outTime) {
              shabbatInfo.parasha = String(remSi.parasha || '').trim();
              shabbatInfo.inTime = String(remSi.inTime || '').trim();
              shabbatInfo.outTime = String(remSi.outTime || '').trim();
              shabbatInfo.updatedAt = remSiTs;
              didChange = true;
              try { localStorage.setItem('kfir_shabbat_info_v1', JSON.stringify(shabbatInfo)); } catch (eLi) {}
            }
          }
        }
        if (didChange) {
          try { if (typeof renderShabbatClosingBannerRow === 'function') renderShabbatClosingBannerRow(); } catch (eB) {}
          try { if (typeof updateShabbatUI === 'function') updateShabbatUI(); } catch (eU) {}
          try {
            var thModal = document.getElementById('thursday-cmd-preshabbat-modal');
            if (thModal && !thModal.classList.contains('hidden')) {
              var activeEl = document.activeElement;
              var isTyping = activeEl && (activeEl.id && activeEl.id.indexOf('th-s') === 0);
              if (!isTyping) {
                if (typeof _resetThShabDraftFromLive === 'function') _resetThShabDraftFromLive();
                if (typeof renderThursdayCmdPreShabbatBody === 'function') renderThursdayCmdPreShabbatBody();
              }
            }
          } catch (eM) {}
        }
      }

      window.KFIR_FIREBASE_DB.ref('rabanut/shabbatClosing').on('value', function(snap) {
        try {
          var val = snap && snap.val();
          if (val && typeof val === 'object') {
            kfirApplyRemoteShabClosing(val.shabbatClosingInfo, val.shabbatInfo);
          }
        } catch (e) {}
      });

            // v5.4.709: Permanent Multi-Year Archive (Firebase RTDB Spark Free Plan — 1GB ≈ ~1,000,000 text entries)
      function kfirSanitizeArchiveKey(rawId) {
        return String(rawId || '').replace(/[.#$\[\]/]/g, '_').slice(0, 80);
      }

      function kfirGetArchiveMonthKey(entry) {
        if (entry && typeof entry.isoDate === 'string' && /^\d{4}-\d{2}/.test(entry.isoDate)) {
          return entry.isoDate.slice(0, 7);
        }
        var d = (entry && entry.ts) ? new Date(Number(entry.ts)) : new Date();
        if (isNaN(d.getTime())) d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      }

      function kfirSlimArchiveForPermanentStore(entry) {
        if (!entry || typeof entry !== 'object') return null;
        var safePhotos = [];
        if (Array.isArray(entry.photos)) {
          entry.photos.forEach(function(p) {
            if (!p) return;
            var u = (typeof p === 'string') ? p : String(p.dataUrl || p.url || '');
            var lbl = (typeof p === 'object' && p.label) ? String(p.label).slice(0, 120) : '';
            // Prefer remote HTTPS URLs (unlimited count: 20, 30, 50+ photos all kept!); keep compact base64 fallback (<=160KB, up to 30 photos) when Storage upload fails on weak signal
            if (u && (u.indexOf('http://') === 0 || u.indexOf('https://') === 0)) {
              safePhotos.push({ url: u, dataUrl: u, label: lbl });
            } else if (u && u.indexOf('data:image/') === 0 && u.length <= 165000 && safePhotos.length < 30) {
              safePhotos.push({ url: u, dataUrl: u, label: lbl });
            }
          });
        }
        return {
          id: String(entry.id || ('arc_' + Date.now())),
          ts: Number(entry.ts || Date.now()),
          isoDate: String(entry.isoDate || ''),
          hebrewDate: String(entry.hebrewDate || ''),
          dateStr: String(entry.dateStr || ''),
          timeStr: String(entry.timeStr || ''),
          category: String(entry.category || ''),
          camp: String(entry.camp || 'all'),
          title: String(entry.title || ''),
          details: String(entry.details || ''),
          actor: String(entry.actor || ''),
          isReportUpdate: Boolean(entry.isReportUpdate),
          originalActor: String(entry.originalActor || ''),
          previousActor: String(entry.previousActor || ''),
          itemsSnapshot: Array.isArray(entry.itemsSnapshot) ? entry.itemsSnapshot.slice(0, 80) : [],
          photos: safePhotos
        };
      }

      window.kfirFbArchiveEntry = function(entry) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !entry || typeof entry !== 'object') return;
        try {
          var slim = kfirSlimArchiveForPermanentStore(entry);
          if (!slim) return;
          var ym = kfirGetArchiveMonthKey(slim);
          var key = kfirSanitizeArchiveKey(slim.id);
          if (!key) return;
          var updates = {};
          updates['rabanut/archive/' + ym + '/' + key] = slim;
          updates['rabanut/archiveIndex/' + ym] = true;
          window.KFIR_FIREBASE_DB.ref().update(updates).catch(function() {});
        } catch (_eArcFb) {}
      };

      window.kfirFbBackfillRecentArchive = function() {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB) return;
        if (window._kfirArchiveBackfillDone) return;
        if (typeof systemArchiveLog === 'undefined' || !Array.isArray(systemArchiveLog) || systemArchiveLog.length === 0) return;
        window._kfirArchiveBackfillDone = true;
        try {
          var updates = {};
          var batch = systemArchiveLog.slice(0, 120);
          var count = 0;
          batch.forEach(function(entry) {
            var slim = kfirSlimArchiveForPermanentStore(entry);
            if (!slim) return;
            var ym = kfirGetArchiveMonthKey(slim);
            var key = kfirSanitizeArchiveKey(slim.id);
            if (!key) return;
            updates['rabanut/archive/' + ym + '/' + key] = slim;
            updates['rabanut/archiveIndex/' + ym] = true;
            count++;
          });
          if (count > 0) {
            window.KFIR_FIREBASE_DB.ref().update(updates).catch(function() {});
          }
        } catch (_eBf) {}
      };

      window.kfirFbListArchiveMonths = function(cb) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB) {
          if (typeof cb === 'function') cb([]);
          return;
        }
        window.KFIR_FIREBASE_DB.ref('rabanut/archiveIndex').once('value').then(function(snap) {
          var val = (snap && snap.val()) || {};
          var months = Object.keys(val).filter(function(k) { return /^\d{4}-\d{2}$/.test(k); }).sort().reverse();
          if (typeof cb === 'function') cb(months);
        }).catch(function() {
          if (typeof cb === 'function') cb([]);
        });
      };

      window.kfirFbLoadArchiveByMonth = function(ymKey, cb) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !/^\d{4}-\d{2}$/.test(String(ymKey || ''))) {
          if (typeof cb === 'function') cb([]);
          return;
        }
        window.KFIR_FIREBASE_DB.ref('rabanut/archive/' + ymKey).once('value').then(function(snap) {
          var val = (snap && snap.val()) || {};
          var list = Object.keys(val).map(function(k) { return val[k]; }).filter(Boolean);
          list.sort(function(a, b) { return Number(b.ts || 0) - Number(a.ts || 0); });
          if (typeof cb === 'function') cb(list);
        }).catch(function() {
          if (typeof cb === 'function') cb([]);
        });
      };

      // Quietly mirror recent local archive into permanent Firebase archive 4s after boot
      setTimeout(function() {
        try { if (typeof window.kfirFbBackfillRecentArchive === 'function') window.kfirFbBackfillRecentArchive(); } catch (e) {}
      }, 4000);

            // v5.4.710: Real-time Daily Checklist Sync (instant commander visibility when soldier submits)
      window.kfirFbSaveDailyChecklistStatus = function(camp, dateKey, rec) {
        if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB || !camp || !dateKey || !rec) return;
        try {
          var safePhotos = [];
          if (Array.isArray(rec.photos)) {
            rec.photos.forEach(function(p) {
              if (!p) { safePhotos.push(null); return; }
              var u = String(p.dataUrl || p.url || '');
              if (u && (u.indexOf('http://') === 0 || u.indexOf('https://') === 0)) {
                safePhotos.push({ name: p.name || '', at: p.at || '', url: u, dataUrl: u });
              } else {
                safePhotos.push({ name: p.name || '', at: p.at || '' });
              }
            });
          }
          var slim = {
            done: Boolean(rec.done),
            updatedAt: Number(rec.updatedAt || Date.now()),
            score: Number(rec.score || 0),
            by: String(rec.by || '').trim(),
            shift: String(rec.shift || '').trim(),
            at: String(rec.at || '').trim(),
            answers: Array.isArray(rec.answers) ? rec.answers : [],
            reasons: Array.isArray(rec.reasons) ? rec.reasons : [],
            subAnswers: Array.isArray(rec.subAnswers) ? rec.subAnswers : [],
            photos: safePhotos
          };
          window.KFIR_FIREBASE_DB.ref('rabanut/dailyChecklist/' + String(camp) + '/' + String(dateKey)).set(slim).catch(function() {});
        } catch (_eDcFb) {}
      };

      window.KFIR_FIREBASE_DB.ref('rabanut/dailyChecklist').on('value', function(snap) {
        try {
          var val = snap && snap.val();
          if (!val || typeof val !== 'object' || typeof dailyChecklistLogs === 'undefined') return;
          if (!dailyChecklistLogs || typeof dailyChecklistLogs !== 'object') dailyChecklistLogs = { peles: {}, bekaot: {}, saara: {} };
          var changed = false;
          ['peles', 'bekaot', 'saara'].forEach(function(ck) {
            var campMap = val[ck];
            if (!campMap || typeof campMap !== 'object') return;
            if (!dailyChecklistLogs[ck] || typeof dailyChecklistLogs[ck] !== 'object') dailyChecklistLogs[ck] = {};
            Object.keys(campMap).forEach(function(dk) {
              var rem = campMap[dk];
              if (!rem || typeof rem !== 'object' || !rem.done) return;
              var cur = dailyChecklistLogs[ck][dk];
              if (!cur || typeof cur !== 'object' || Number(rem.updatedAt || 0) > Number(cur.updatedAt || 0)) {
                // Keep any local base64 photos if remote has only metadata
                if (cur && Array.isArray(cur.photos) && Array.isArray(rem.photos)) {
                  rem.photos = rem.photos.map(function(rp, idx) {
                    if (rp && !rp.dataUrl && !rp.url && cur.photos[idx] && cur.photos[idx].dataUrl) return cur.photos[idx];
                    return rp;
                  });
                }
                dailyChecklistLogs[ck][dk] = rem;
                changed = true;
              }
            });
          });
          if (changed) {
            try { if (typeof saveStateSafely === 'function') saveStateSafely(true); } catch (_eS) {}
            try {
              var bodyEl = document.getElementById('cmd-sub-body');
              if (bodyEl && window._activeCommanderSub === 'cmd-daily-checklist' && typeof openCommanderSub === 'function') {
                openCommanderSub('cmd-daily-checklist', { forceRender: true });
              }
            } catch (_eR) {}
          }
        } catch (_eDcL) {}
      });

      // 6. Single-Source-of-Truth Live Audit State Engine (v5.4.733)
      //    Firebase Realtime Database is the primary live store for weekly audit modules;
      //    Apps Script / Google Sheets remains as a passive background backup.
      // v5.4.747: Immediately load current + previous month archive (handles cross-month weeks like Dec 27 -> Jan 2!)
      (function kfirAutoLoadRecentArchiveMonths() {
        try {
          if (!db) return;
          var now = new Date();
          var curYm = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
          var prevD = new Date(now.getFullYear(), now.getMonth() - 1, 15);
          var prevYm = prevD.getFullYear() + '-' + String(prevD.getMonth() + 1).padStart(2, '0');
          var months = (prevYm !== curYm) ? [curYm, prevYm] : [curYm];
          Promise.all(months.map(function(ym) {
            return db.ref('rabanut/archive/' + ym).once('value').then(function(snap) {
              var val = (snap && snap.val()) || {};
              return Object.keys(val).map(function(k) { return val[k]; }).filter(Boolean);
            }).catch(function() { return []; });
          })).then(function(results) {
            var merged = [];
            results.forEach(function(arr) { merged = merged.concat(arr); });
            if (!merged.length) return;
            if (typeof systemArchiveLog === 'undefined' || !Array.isArray(systemArchiveLog)) {
              window.systemArchiveLog = [];
            }
            var seen = {};
            systemArchiveLog.forEach(function(e) { if (e && e.id) seen[String(e.id)] = true; });
            var added = 0;
            merged.forEach(function(entry) {
              if (!entry || !entry.id) return;
              var eid = String(entry.id);
              if (seen[eid]) return;
              seen[eid] = true;
              systemArchiveLog.push(entry);
              added++;
            });
            if (added > 0) {
              systemArchiveLog.sort(function(a, b) { return Number((b && b.ts) || 0) - Number((a && a.ts) || 0); });
            }
            try { if (typeof ensureMissingDefaultsSynced === 'function') ensureMissingDefaultsSynced('all'); } catch (_e1) {}
            try { if (typeof recomputeWeeklyCampScoresFromArchive === 'function') recomputeWeeklyCampScoresFromArchive(); } catch (_e2) {}
            try { if (typeof updateHomeScores === 'function') updateHomeScores(true); } catch (_e3) {}
            try {
              var _mm = document.getElementById('missing-details-modal');
              if (_mm && !_mm.classList.contains('hidden') && typeof openMissingDetailsModal === 'function') {
                openMissingDetailsModal(window._lastMissingModalScope || 'all');
              }
            } catch (_e4) {}
          });
        } catch (_eAL) {}
      })();

      (function setupKfirLiveStateEngine() {
        var _LS_REF = db.ref('rabanut/liveState');
        var _lsSeedDone = false;
        var _lsPushTimer = null;
        var _stripDataUrl = function(obj) {
          try {
            return JSON.parse(JSON.stringify(obj, function(k, v) {
              if ((k === 'mediaData' || k === 'dataUrl' || k === 'photo') && typeof v === 'string' && v.indexOf('data:') === 0) return '';
              return v;
            }));
          } catch (_eSt) { return null; }
        };
        var _countEiruv = function(arr) {
          return Array.isArray(arr) ? arr.filter(function(x) { return x && (x.status === 'תקין' || x.status === 'לא תקין'); }).length : 0;
        };
        var _countMez = function(arr) {
          return Array.isArray(arr) ? arr.filter(function(x) { return x && String(x.status || '').trim(); }).length : 0;
        };
        var _countTrek = function(arr) {
          return Array.isArray(arr) ? arr.filter(function(x) { return x && x.status; }).length : 0;
        };

        window.kfirFbPublishLiveState = function(immediate) {
          if (!window.KFIR_FIREBASE_ACTIVE || !window.KFIR_FIREBASE_DB) return;
          var _doPush = function() {
            try {
              var now = Date.now();
              var wkReset = Number((typeof lastWeeklyResetAt !== 'undefined' && lastWeeklyResetAt) || 0);
              var payload = {
                updatedAt: now,
                lastWeeklyResetAt: wkReset
              };
              if (typeof eiruvByCamp === 'object' && eiruvByCamp) payload.eiruvByCamp = _stripDataUrl(eiruvByCamp);
              if (typeof mezuzotStateByCamp === 'object' && mezuzotStateByCamp) payload.mezuzotStateByCamp = _stripDataUrl(mezuzotStateByCamp);
              if (typeof treklinimStateByCompany === 'object' && treklinimStateByCompany) payload.treklinimStateByCompany = _stripDataUrl(treklinimStateByCompany);
              if (typeof treklinimLockedByCompany === 'object' && treklinimLockedByCompany) payload.treklinimLockedByCompany = _stripDataUrl(treklinimLockedByCompany);
              if (typeof treklinimSubmittedByCompany === 'object' && treklinimSubmittedByCompany) payload.treklinimSubmittedByCompany = _stripDataUrl(treklinimSubmittedByCompany);
              if (window.fridaySubmittedByCamp && typeof window.fridaySubmittedByCamp === 'object') payload.fridaySubmittedByCamp = _stripDataUrl(window.fridaySubmittedByCamp);
              if (typeof havdalahStateByCamp === 'object' && havdalahStateByCamp) payload.havdalahStateByCamp = _stripDataUrl(havdalahStateByCamp);
              if (typeof torahBooksData !== 'undefined' && Array.isArray(torahBooksData)) payload.torahBooksData = _stripDataUrl(torahBooksData);
              window._kfirFbLiveStateTs = now;
              _LS_REF.update(payload).catch(function() {});
            } catch (_eLp) {}
          };
          if (_lsPushTimer) clearTimeout(_lsPushTimer);
          if (immediate) _doPush();
          else _lsPushTimer = setTimeout(_doPush, 1200);
        };

        _LS_REF.on('value', function(snap) {
          try {
            var rem = snap.val();
            if (!rem || typeof rem !== 'object') {
              // First run on empty liveState: safely seed from current local state
              if (!_lsSeedDone) {
                _lsSeedDone = true;
                window.kfirFbPublishLiveState(true);
              }
              return;
            }
            var remTs = Number(rem.updatedAt || 0);
            var remReset = Number(rem.lastWeeklyResetAt || 0);
            var locReset = Number((typeof lastWeeklyResetAt !== 'undefined' && lastWeeklyResetAt) || 0);
            var isNewerReset = remReset > locReset;
            var changed = false;

            // Eiruv (array-safe merge by answered count)
            if (rem.eiruvByCamp && typeof rem.eiruvByCamp === 'object' && typeof eiruvByCamp === 'object' && eiruvByCamp) {
              ['peles', 'bekaot'].forEach(function(ck) {
                if (!Array.isArray(rem.eiruvByCamp[ck])) return;
                if (isNewerReset || _countEiruv(rem.eiruvByCamp[ck]) > _countEiruv(eiruvByCamp[ck])) {
                  eiruvByCamp[ck] = rem.eiruvByCamp[ck];
                  changed = true;
                }
              });
            }

            // Mezuzot (array-safe merge by filled status count)
            if (rem.mezuzotStateByCamp && typeof rem.mezuzotStateByCamp === 'object' && typeof mezuzotStateByCamp === 'object' && mezuzotStateByCamp) {
              ['peles', 'bekaot'].forEach(function(ck) {
                if (!Array.isArray(rem.mezuzotStateByCamp[ck])) return;
                if (isNewerReset || _countMez(rem.mezuzotStateByCamp[ck]) > _countMez(mezuzotStateByCamp[ck])) {
                  mezuzotStateByCamp[ck] = rem.mezuzotStateByCamp[ck];
                  changed = true;
                }
              });
            }

            // Treklinim state (per camp / per company by answered count)
            if (rem.treklinimStateByCompany && typeof rem.treklinimStateByCompany === 'object') {
              if (typeof treklinimStateByCompany !== 'object' || !treklinimStateByCompany) treklinimStateByCompany = {};
              Object.keys(rem.treklinimStateByCompany).forEach(function(ck) {
                var rCamp = rem.treklinimStateByCompany[ck];
                if (!rCamp || typeof rCamp !== 'object') return;
                if (!treklinimStateByCompany[ck] || typeof treklinimStateByCompany[ck] !== 'object') treklinimStateByCompany[ck] = {};
                Object.keys(rCamp).forEach(function(comp) {
                  if (!Array.isArray(rCamp[comp])) return;
                  if (isNewerReset || _countTrek(rCamp[comp]) > _countTrek(treklinimStateByCompany[ck][comp])) {
                    treklinimStateByCompany[ck][comp] = rCamp[comp];
                    changed = true;
                  }
                });
              });
            }

            // Treklinim locked & submitted (union per camp / per company)
            if (rem.treklinimLockedByCompany && typeof rem.treklinimLockedByCompany === 'object') {
              if (typeof treklinimLockedByCompany !== 'object' || !treklinimLockedByCompany) treklinimLockedByCompany = {};
              Object.keys(rem.treklinimLockedByCompany).forEach(function(ck) {
                var rL = rem.treklinimLockedByCompany[ck];
                if (!rL || typeof rL !== 'object') return;
                if (!treklinimLockedByCompany[ck] || typeof treklinimLockedByCompany[ck] !== 'object') treklinimLockedByCompany[ck] = {};
                Object.keys(rL).forEach(function(comp) {
                  if (isNewerReset || (rL[comp] && !treklinimLockedByCompany[ck][comp])) {
                    treklinimLockedByCompany[ck][comp] = rL[comp];
                    changed = true;
                  }
                });
              });
            }
            if (rem.treklinimSubmittedByCompany && typeof rem.treklinimSubmittedByCompany === 'object') {
              if (typeof treklinimSubmittedByCompany !== 'object' || !treklinimSubmittedByCompany) treklinimSubmittedByCompany = {};
              Object.keys(rem.treklinimSubmittedByCompany).forEach(function(ck) {
                var rS = rem.treklinimSubmittedByCompany[ck];
                if (!rS || typeof rS !== 'object') return;
                if (!treklinimSubmittedByCompany[ck] || typeof treklinimSubmittedByCompany[ck] !== 'object') treklinimSubmittedByCompany[ck] = {};
                Object.keys(rS).forEach(function(comp) {
                  if (isNewerReset || (rS[comp] && !treklinimSubmittedByCompany[ck][comp])) {
                    treklinimSubmittedByCompany[ck][comp] = rS[comp];
                    changed = true;
                  }
                });
              });
            }

            // Friday checklist submitted
            if (rem.fridaySubmittedByCamp && typeof rem.fridaySubmittedByCamp === 'object') {
              if (!window.fridaySubmittedByCamp || typeof window.fridaySubmittedByCamp !== 'object') window.fridaySubmittedByCamp = { peles: false, bekaot: false, saara: false };
              ['peles', 'bekaot', 'saara'].forEach(function(ck) {
                var rF = rem.fridaySubmittedByCamp[ck];
                var lF = window.fridaySubmittedByCamp[ck];
                var rOn = Boolean(rF && (rF === true || rF.saved));
                var lOn = Boolean(lF && (lF === true || lF.saved));
                if (isNewerReset || (rOn && !lOn)) {
                  window.fridaySubmittedByCamp[ck] = rF || false;
                  changed = true;
                }
              });
            }

            // Havdalah state (keep newer clearedAt / checked synagogues)
            if (rem.havdalahStateByCamp && typeof rem.havdalahStateByCamp === 'object' && typeof havdalahStateByCamp === 'object' && havdalahStateByCamp) {
              ['peles', 'bekaot', 'saara'].forEach(function(ck) {
                var rH = rem.havdalahStateByCamp[ck];
                var lH = havdalahStateByCamp[ck];
                if (!rH || typeof rH !== 'object') return;
                if (!lH || typeof lH !== 'object') { havdalahStateByCamp[ck] = rH; changed = true; return; }
                var rClr = Number(rH.clearedAt || 0), lClr = Number(lH.clearedAt || 0);
                if (rClr > lClr) { havdalahStateByCamp[ck] = rH; changed = true; return; }
                if (rH.bySynagogue && typeof rH.bySynagogue === 'object') {
                  if (!lH.bySynagogue || typeof lH.bySynagogue !== 'object') lH.bySynagogue = {};
                  Object.keys(rH.bySynagogue).forEach(function(sn) {
                    if (rH.bySynagogue[sn] && rH.bySynagogue[sn].checked && (!lH.bySynagogue[sn] || !lH.bySynagogue[sn].checked)) {
                      lH.bySynagogue[sn] = rH.bySynagogue[sn];
                      changed = true;
                    }
                  });
                }
              });
            }

            // Torah books (preserve assigned locations over warehouse default)
            if (Array.isArray(rem.torahBooksData) && rem.torahBooksData.length > 0 && typeof torahBooksData !== 'undefined' && Array.isArray(torahBooksData)) {
              var _locByKey = {};
              torahBooksData.forEach(function(lb, idx) {
                if (!lb) return;
                var k = String(lb.id || lb.name || idx);
                var rItem = rem.torahBooksData.find(function(rb) { return rb && String(rb.id || rb.name || '') === k; });
                if (!rItem) return;
                var lAssigned = String(lb.location || '').trim() && String(lb.location || '').indexOf('במחסן') === -1;
                var rAssigned = String(rItem.location || '').trim() && String(rItem.location || '').indexOf('במחסן') === -1;
                if (rAssigned && !lAssigned) {
                  lb.location = rItem.location;
                  changed = true;
                }
              });
            }

            if (remTs > (window._kfirFbLiveStateTs || 0)) window._kfirFbLiveStateTs = remTs;
            var _isFirstLsSnap = !window._kfirLsFirstSnapDone;
            window._kfirLsFirstSnapDone = true;
            if (changed || _isFirstLsSnap) {
              if (changed) { try { if (typeof saveStateSafely === 'function') saveStateSafely(true); } catch (_eSv) {} }
              try { if (typeof ensureMissingDefaultsSynced === 'function') ensureMissingDefaultsSynced('all'); } catch (_eEm) {}
              try { if (typeof recomputeWeeklyCampScoresFromArchive === 'function') recomputeWeeklyCampScoresFromArchive(); } catch (_eRc) {}
              try { if (typeof updateHomeScores === 'function') updateHomeScores(true); } catch (_eUh) {}
              try {
                var _mm = document.getElementById('missing-details-modal');
                if (_mm && !_mm.classList.contains('hidden') && typeof openMissingDetailsModal === 'function') {
                  openMissingDetailsModal(window._lastMissingModalScope || 'all');
                }
              } catch (_eOm) {}
            } else if (!_lsSeedDone) {
              _lsSeedDone = true;
            }
          } catch (_eLsOn) {}
        });
      })();

            // Pre-login Firebase toast removed per user request (clean login screen)
      var umNow = document.getElementById('users-manager-modal');
      if (umNow && !umNow.classList.contains('hidden') && typeof renderUsersManagerModalBody === 'function') {
        renderUsersManagerModalBody();
      }
    } catch (e) {
      console.warn('[KFIR-FB] Init error:', e);
    }
  }

  loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js', function() {
    loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js', function() {
      loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-storage-compat.js', initFirebaseEngine);
    });
  });
})();
