// הדבק את הקוד הזה בתוך Google Apps Script (Code.gs) שלך כדי לשלוח התראות פוש אמיתיות דרך OneSignal
// 1. הכנס את ה-REST API Key מ-OneSignal (Settings -> API keys and IDs)
var ONESIGNAL_APP_ID = '244af3f4-0396-4936-8155-64eaf976a6d9';
var ONESIGNAL_REST_API_KEY = 'הדבק_כאן_את_ה_REST_API_KEY_שלך_מ_ONESIGNAL';

function handleOneSignalPushRequest(data) {
  if (!data || data.type !== 'send_push') return false;
  if (!ONESIGNAL_REST_API_KEY || ONESIGNAL_REST_API_KEY.indexOf('הדבק_כאן') !== -1) return false;

  var payload = {
    app_id: ONESIGNAL_APP_ID,
    headings: { en: data.title || 'רבנות בא"ח כפיר', he: data.title || 'רבנות בא"ח כפיר' },
    contents: { en: data.body || '', he: data.body || '' }
  };

  if (data.targetUserId) {
    payload.include_aliases = { external_id: [String(data.targetUserId)] };
    payload.target_channel = 'push';
  } else if (data.targetRole) {
    payload.filters = [{ field: 'tag', key: 'role', relation: '=', value: String(data.targetRole) }];
  } else if (data.targetShift) {
    payload.filters = [{ field: 'tag', key: 'shift', relation: '=', value: String(data.targetShift) }];
  } else {
    payload.included_segments = ['Total Subscriptions'];
  }

  UrlFetchApp.fetch('https://api.onesignal.com/notifications', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Key ' + ONESIGNAL_REST_API_KEY },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  return true;
}

// בתוך פונקציית doPost(e) הקיימת שלך, הוסף מיד אחרי JSON.parse(e.postData.contents):
// if (handleOneSignalPushRequest(data)) return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
