
(function () {
  "use strict";
  var cfg = window.REEL_CONFIG || {};
  var SCOPE = "https://www.googleapis.com/auth/drive.readonly";
  var FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  var UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
  var PLAN_NAME = "reel-sahne-zinciri.json", PLAN_MIME = "application/json";
  var GIS_JS = "https://accounts.google.com/gsi/client";
  var FILES = "https://www.googleapis.com/drive/v3/files";
  var LOAD_TIMEOUT = 15000;
  var FIELDS = "nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,hasThumbnail,videoMediaMetadata(durationMillis,width,height))";
  var EXT = { video: /\.(mp4|mov|m4v|webm|mkv|avi|3gp|mts)$/i, audio: /\.(m4a|mp3|wav|aac|ogg|oga|flac|amr|opus|caf)$/i };
  var configured = !!cfg.GOOGLE_CLIENT_ID;
  var ua = navigator.userAgent || "";
  var inApp = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|Twitter|LinkedInApp|Pinterest|MicroMessenger|; wv\)/i.test(ua);
  function fail(code) { var e = new Error(code); e.code = code; return e; }
  var loading = null;
  function ready() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        var timer = setTimeout(function () { reject(fail("network")); }, LOAD_TIMEOUT);
        s.src = GIS_JS; s.async = true;
        s.onload = function () { clearTimeout(timer); resolve(); };
        s.onerror = function () { clearTimeout(timer); reject(fail("network")); };
        document.head.appendChild(s);
      });
      loading.catch(function () { loading = null; });
    }
    return loading;
  }
  var tokenClient = null, token = null, tokenExp = 0, pending = null, writable = false;
  function granted(r, scope) {
    var o = window.google.accounts.oauth2;
    if (o.hasGrantedAllScopes) { try { return o.hasGrantedAllScopes(r, scope); } catch (e) {   } }
    return String(r.scope || "").split(" ").indexOf(scope) >= 0;
  }
  function gisReady() { return !!(window.google && window.google.accounts && window.google.accounts.oauth2); }
  function hasToken() { return !!token && Date.now() < tokenExp - 60000; }
  var TOKEN_KEY = "reel-sahne-zinciri:gtoken";
  function keepToken() {
    try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ t: token, e: tokenExp, w: writable })); } catch (e) {   }
  }
  function dropToken() {
    token = null; tokenExp = 0;
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {   }
  }
  var signedBefore = false;
  if (configured && !inApp) {
    try {
      var kept = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || "null");
      if (kept && kept.t && Number(kept.e) > Date.now() + 60000) { token = kept.t; tokenExp = Number(kept.e); writable = !!kept.w; signedBefore = true; }
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) {   }
  }
  function requestToken() {
    return new Promise(function (resolve, reject) {
      pending = { resolve: resolve, reject: reject };
      if (!tokenClient) {
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: cfg.GOOGLE_CLIENT_ID,
          scope: SCOPE + " " + FILE_SCOPE,
          callback: function (r) {
            var p = pending; pending = null;
            if (!p) return;
            if (r && r.access_token && granted(r, SCOPE)) {
              token = r.access_token;
              writable = granted(r, FILE_SCOPE);
              tokenExp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
              signedBefore = true;
              keepToken();
              p.resolve(true);
            } else if (r && r.access_token) p.reject(fail("denied"));
            else p.reject(fail(r && r.error === "access_denied" ? "denied" : "network"));
          },
          error_callback: function (err) {
            var p = pending; pending = null;
            if (!p) return;
            var t = err && err.type;
            if (t === "popup_failed_to_open") p.reject(fail("popup_blocked"));
            else if (t === "popup_closed") p.resolve(null);
            else p.reject(fail("network"));
          },
        });
      }
      tokenClient.requestAccessToken({ prompt: signedBefore ? "" : "select_account" });
    });
  }
  function authorize() {
    if (hasToken()) return Promise.resolve(true);
    if (gisReady()) return requestToken();
    return ready().then(requestToken);
  }
  function preload() { if (!gisReady()) ready().catch(function () {}); }
  var cache = {};
  function matches(f, kind) {
    var t = String(f.mimeType || "");
    if (t.indexOf(kind + "/") === 0) return true;
    return t === "application/octet-stream" && EXT[kind].test(f.name || "");
  }
  function toFile(f) {
    var out = { id: f.id, name: f.name || "", mimeType: f.mimeType || "", hasThumbnail: !!f.hasThumbnail,
      url: f.webViewLink || "https://drive.google.com/file/d/" + encodeURIComponent(f.id) + "/view" };
    if (f.thumbnailLink) out.thumbnailLink = f.thumbnailLink;
    var ms = f.videoMediaMetadata && Number(f.videoMediaMetadata.durationMillis);
    if (ms > 0) out.durationSec = Math.round(ms / 100) / 10;
    return out;
  }
  function query(folderId, kind) {
    return "'" + String(folderId).replace(/'/g, "") + "' in parents and trashed=false and (mimeType contains '" + kind +
      "/' or mimeType = 'application/octet-stream')";
  }
  function fetchPage(folderId, kind, pageToken) {
    var p = new URLSearchParams({ q: query(folderId, kind), fields: FIELDS, orderBy: "name_natural", pageSize: "100",
      supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
    if (pageToken) p.set("pageToken", pageToken);
    return fetch(FILES + "?" + p.toString(), { headers: { Authorization: "Bearer " + token } })
      .catch(function () { throw fail("network"); })
      .then(function (res) {
        if (res.status === 401) { dropToken(); throw fail("auth"); }
        if (res.status === 403 || res.status === 404) throw fail("folder");
        if (!res.ok) throw fail("network");
        return res.json();
      });
  }
  function listOnce(folderId, kind) {
    var files = [];
    var step = function (pageToken, n) {
      return fetchPage(folderId, kind, pageToken).then(function (body) {
        (body.files || []).forEach(function (f) { if (matches(f, kind)) files.push(toFile(f)); });
        if (body.nextPageToken && n < 50) return step(body.nextPageToken, n + 1);
        return files;
      });
    };
    return step("", 0);
  }
  function list(folderId, kind) {
    var key = folderId + "|" + kind;
    var run = function () { return listOnce(folderId, kind).then(function (files) { cache[key] = files; return files; }); };
    return run().catch(function (e) {
      if (e.code !== "auth") throw e;
      return requestToken().then(function (ok) { if (!ok) throw fail("denied"); return run(); });
    });
  }
  function cached(folderId, kind) { return cache[folderId + "|" + kind] || null; }
  function known(id) {
    for (var k in cache) for (var i = 0; i < cache[k].length; i++) if (cache[k][i].id === id) return cache[k][i];
    return null;
  }
  var blobs = {};
  function sized(link) { return String(link).replace(/=s\d+(-[a-z0-9-]+)?$/i, "=s800"); }
  function thumb(file, img) {
    var f = file && file.thumbnailLink ? file : (known(file && file.id) || file || {});
    var steps = [];
    if (blobs[f.id]) steps.push(["a", function () { return Promise.resolve(blobs[f.id]); }]);
    else if (f.thumbnailLink && token) steps.push(["a", function () {
      return fetch(sized(f.thumbnailLink), { headers: { Authorization: "Bearer " + token } }).then(function (res) {
        if (!res.ok) throw new Error("http");
        return res.blob();
      }).then(function (b) {
        if (!/^image\//.test(b.type)) throw new Error("type");
        return (blobs[f.id] = URL.createObjectURL(b));
      });
    }]);
    if (f.thumbnailLink) steps.push(["b", function () { return Promise.resolve(sized(f.thumbnailLink)); }]);
    if (f.id) steps.push(["c", function () { return Promise.resolve("https://drive.google.com/thumbnail?id=" + encodeURIComponent(f.id) + "&sz=w800"); }]);
    img.referrerPolicy = "no-referrer";
    var i = 0;
    var next = function () {
      if (i >= steps.length) { img.dataset.thumb = "none"; img.removeAttribute("src"); return; }
      var s = steps[i++];
      s[1]().then(function (src) {
        img.onload = function () { if (img.naturalWidth > 1) { img.dataset.thumb = s[0]; img.classList.add("on"); } else next(); };
        img.onerror = function () { next(); };
        img.src = src;
      }, next);
    };
    next();
  }
  function release(keepIds) {
    var keep = {};
    (keepIds || []).forEach(function (id) { keep[id] = true; });
    Object.keys(blobs).forEach(function (id) { if (!keep[id]) { URL.revokeObjectURL(blobs[id]); delete blobs[id]; } });
  }
  function folderName(folderId) {
    var p = "?supportsAllDrives=true&fields=name";
    var tries = [];
    if (token && Date.now() < tokenExp - 60000) tries.push({ url: FILES + "/" + encodeURIComponent(folderId) + p, headers: { Authorization: "Bearer " + token } });
    if (cfg.GOOGLE_API_KEY) tries.push({ url: FILES + "/" + encodeURIComponent(folderId) + p + "&key=" + encodeURIComponent(cfg.GOOGLE_API_KEY), headers: {} });
    var i = 0;
    var next = function () {
      if (i >= tries.length) return Promise.resolve(null);
      var t = tries[i++];
      return fetch(t.url, { headers: t.headers }).then(function (res) { return res.ok ? res.json() : null; }, function () { return null; })
        .then(function (body) { return body && body.name ? body.name : next(); });
    };
    return next();
  }
  function call(url, opts) {
    if (!hasToken()) return Promise.reject(fail("auth"));
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: "Bearer " + token }, opts.headers || {});
    return fetch(url, opts).catch(function () { throw fail("network"); }).then(function (res) {
      if (res.ok) return res;
      if (res.status === 401) { dropToken(); throw fail("auth"); }
      return res.text().then(function (t) { return t; }, function () { return ""; }).then(function (t) {
        if ((res.status === 403 && !/rateLimit/i.test(t)) || res.status === 404) throw fail("nowrite");
        throw fail("network");
      });
    });
  }
  function plans(folderId) {
    var p = new URLSearchParams({
      q: "'" + String(folderId).replace(/'/g, "") + "' in parents and name = '" + PLAN_NAME + "' and mimeType = '" + PLAN_MIME + "' and trashed = false",
      fields: "files(id,modifiedTime)", orderBy: "modifiedTime desc", pageSize: "20", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
    return call(FILES + "?" + p.toString()).then(function (res) { return res.json(); }).then(function (b) { return b.files || []; });
  }
  function readPlan(id) {
    return call(FILES + "/" + encodeURIComponent(id) + "?alt=media&supportsAllDrives=true").then(function (res) { return res.text(); });
  }
  var META = "&supportsAllDrives=true&fields=id,modifiedTime";
  function writePlan(id, text) {
    if (!writable) return Promise.reject(fail("nowrite"));
    return call(UPLOAD + "/" + encodeURIComponent(id) + "?uploadType=media" + META,
      { method: "PATCH", headers: { "Content-Type": PLAN_MIME }, body: text }).then(function (res) { return res.json(); });
  }
  function createPlan(folderId, text) {
    if (!writable) return Promise.reject(fail("nowrite"));
    var b = "plan" + Math.random().toString(36).slice(2);
    var body = "--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
      JSON.stringify({ name: PLAN_NAME, mimeType: PLAN_MIME, parents: [folderId] }) +
      "\r\n--" + b + "\r\nContent-Type: " + PLAN_MIME + "\r\n\r\n" + text + "\r\n--" + b + "--";
    return call(UPLOAD + "?uploadType=multipart" + META,
      { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + b }, body: body }).then(function (res) { return res.json(); });
  }
  function folderVisible(folderId) {
    if (!hasToken()) return Promise.resolve(null);
    return fetch(FILES + "/" + encodeURIComponent(folderId) + "?supportsAllDrives=true&fields=id", { headers: { Authorization: "Bearer " + token } })
      .then(function (res) { return res.ok ? true : res.status === 403 || res.status === 404 ? false : null; }, function () { return null; });
  }
  window.ReelPicker = { enabled: configured && !inApp, configured: configured, inApp: inApp,
    authorize: authorize, list: list, folderName: folderName, cached: cached, thumb: thumb, release: release, known: known,
    preload: preload, hasToken: hasToken, canWrite: function () { return hasToken() && writable; },
    folderVisible: folderVisible, plans: plans, readPlan: readPlan, writePlan: writePlan, createPlan: createPlan };
})();
