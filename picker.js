
(function () {
  "use strict";
  var cfg = window.REEL_CONFIG || {};
  var SCOPE = "https://www.googleapis.com/auth/drive.file";
  var API_JS = "https://apis.google.com/js/api.js";
  var GIS_JS = "https://accounts.google.com/gsi/client";
  var LOAD_TIMEOUT = 15000;
  var MIME = {
    video: "video/mp4,video/quicktime,video/x-m4v,video/webm,video/x-matroska,video/x-msvideo,video/3gpp,video/mpeg",
    audio: "audio/mpeg,audio/mp4,audio/x-m4a,audio/m4a,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm,audio/flac,audio/amr,audio/3gpp",
  };
  var configured = !!(cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_API_KEY && cfg.GOOGLE_PROJECT_NUMBER);
  var ua = navigator.userAgent || "";
  var inApp = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|Twitter|LinkedInApp|Pinterest|MicroMessenger|; wv\)/i.test(ua);
  function fail(code) { var e = new Error(code); e.code = code; return e; }
  var loading = null;
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      var timer = setTimeout(function () { reject(fail("network")); }, LOAD_TIMEOUT);
      s.src = src; s.async = true;
      s.onload = function () { clearTimeout(timer); resolve(); };
      s.onerror = function () { clearTimeout(timer); reject(fail("network")); };
      document.head.appendChild(s);
    });
  }
  function ready() {
    if (!loading) {
      loading = Promise.all([loadScript(API_JS), loadScript(GIS_JS)]).then(function () {
        return new Promise(function (resolve, reject) {
          var timer = setTimeout(function () { reject(fail("network")); }, LOAD_TIMEOUT);
          window.gapi.load("picker", { callback: function () { clearTimeout(timer); resolve(); }, onerror: function () { clearTimeout(timer); reject(fail("network")); } });
        });
      });
      loading.catch(function () { loading = null; });
    }
    return loading;
  }
  var tokenClient = null, token = null, tokenExp = 0, pending = null;
  function getToken() {
    if (token && Date.now() < tokenExp - 60000) return Promise.resolve(token);
    return new Promise(function (resolve, reject) {
      pending = { resolve: resolve, reject: reject };
      if (!tokenClient) {
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: cfg.GOOGLE_CLIENT_ID,
          scope: SCOPE,
          callback: function (r) {
            var p = pending; pending = null;
            if (!p) return;
            if (r && r.access_token) {
              token = r.access_token;
              tokenExp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
              p.resolve(token);
            } else p.reject(fail(r && r.error === "access_denied" ? "denied" : "network"));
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
      tokenClient.requestAccessToken({ prompt: "" });
    });
  }
  function openPicker(accessToken, folderId, kind) {
    return new Promise(function (resolve) {
      var gp = window.google.picker;
      var view = new gp.DocsView(gp.ViewId.DOCS).setMimeTypes(MIME[kind] || MIME.video);
      if (folderId) view.setParent(folderId);
      var VM = gp.DocsViewMode || {};
      if (view.setMode) view.setMode(kind === "audio" ? (VM.LIST || "list") : (VM.GRID || "grid"));
      var R = gp.Response || {}, D = gp.Document || {}, A = gp.Action || {};
      var builder = new gp.PickerBuilder();
      if (builder.setOrigin) builder.setOrigin(window.location.protocol + "//" + window.location.host);
      if (builder.setLocale) builder.setLocale("tr");
      if (builder.setSize) builder.setSize(Math.min(window.innerWidth - 16, 1051), Math.min(window.innerHeight - 16, 650));
      var picker = builder
        .addView(view)
        .enableFeature(gp.Feature.NAV_HIDDEN)
        .setDeveloperKey(cfg.GOOGLE_API_KEY)
        .setAppId(String(cfg.GOOGLE_PROJECT_NUMBER))
        .setOAuthToken(accessToken)
        .setCallback(function (data) {
          var action = data[R.ACTION || "action"];
          if (action === (A.PICKED || "picked")) {
            var doc = (data[R.DOCUMENTS || "docs"] || [])[0] || {};
            resolve({ id: doc[D.ID || "id"], name: doc[D.NAME || "name"], mimeType: doc[D.MIME_TYPE || "mimeType"], url: doc[D.URL || "url"] });
          } else if (action === (A.CANCEL || "cancel")) resolve(null);
        })
        .build();
      picker.setVisible(true);
    });
  }
  function details(accessToken, f) {
    var url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(f.id) +
      "?supportsAllDrives=true&fields=" + encodeURIComponent("id,name,mimeType,webViewLink,videoMediaMetadata(durationMillis)");
    return fetch(url, { headers: { Authorization: "Bearer " + accessToken } }).then(function (res) {
      if (res.status === 401) { token = null; tokenExp = 0; }
      return res.ok ? res.json() : null;
    }).catch(function () { return null; }).then(function (meta) {
      var out = { id: f.id, name: (meta && meta.name) || f.name || "", mimeType: (meta && meta.mimeType) || f.mimeType || "",
        url: (meta && meta.webViewLink) || "https://drive.google.com/file/d/" + encodeURIComponent(f.id) + "/view" };
      var ms = meta && meta.videoMediaMetadata && Number(meta.videoMediaMetadata.durationMillis);
      if (ms > 0) out.durationSec = Math.round(ms / 100) / 10;
      return out;
    });
  }
  function pick(opts) {
    return ready()
      .then(getToken)
      .then(function (t) {
        if (!t) return null;
        return openPicker(t, opts.folderId, opts.kind).then(function (f) { return f && f.id ? details(t, f) : null; });
      });
  }
  window.ReelPicker = { enabled: configured && !inApp, configured: configured, inApp: inApp, pick: pick };
})();
