/* ===== Progrès TD — logique serveur (partagée avec l'aperçu local) ===== */
function PTDCore(store, email, ownerEmail) {
  email = String(email || "").toLowerCase().trim();
  ownerEmail = String(ownerEmail || "").toLowerCase().trim();
  var DEF_BAR = { pmax: 3, penAB: 0.25, penABJ: 0, exAB: 5, exTot: 5, partMax: 5, intMax: 9, tpMax: 3, pass: 10 };
  function settings() {
    var s = store.read("settings") || {};
    if (!s.admins || !s.admins.length) s.admins = [ownerEmail];
    if (!s.bar) s.bar = DEF_BAR;
    return s;
  }
  function isAdmin() {
    if (!email) return false;
    if (email === ownerEmail) return true;
    return settings().admins.map(function (x) { return String(x).toLowerCase().trim(); }).indexOf(email) >= 0;
  }
  function index() { return store.read("index") || {}; }
  var _tl = null;
  function teachers() { if (!_tl) _tl = store.read("teachers") || []; return _tl; }
  function tRec(em) { em = String(em || "").toLowerCase(); return teachers().filter(function (x) { return x.email === em; })[0] || null; }
  function role() { if (!email) return "none"; if (isAdmin()) return "head"; var t = tRec(email); if (!t) return "none"; return t.role === "head" ? "viewer" : "teacher"; }
  function canSee(m) { var r = role(); return r === "head" || r === "viewer" || (r === "teacher" && !!m && (m.teacherEmail || "").toLowerCase() === email); }
  function tNames(em) { var t = tRec(em), st = settings(); if (t) return { fr: ((t.nom || "") + " " + (t.prenom || "")).trim(), ar: t.ar || "" }; return { fr: st.teacher || "", ar: st.teacherAr || "" }; }
  function attDiff(a, b, by, t) {
    var out = [], ids = {}; Object.keys(a || {}).forEach(function (k) { ids[k] = 1; }); Object.keys(b || {}).forEach(function (k) { ids[k] = 1; });
    Object.keys(ids).forEach(function (sid) {
      var x = (a || {})[sid] || {}, y = (b || {})[sid] || {}, xa = x.att || [], ya = y.att || [], n = Math.max(xa.length, ya.length);
      for (var j = 0; j < n; j++) { var o = xa[j] || "", v = ya[j] || ""; if (o !== v) out.push({ t: t, by: by, sid: sid, k: "att", j: j, o: o, n: v }); }
      ["part", "int", "tp"].forEach(function (f) { var o = x[f] == null ? "" : String(x[f]), v = y[f] == null ? "" : String(y[f]); if (o !== v) out.push({ t: t, by: by, sid: sid, k: f, o: o, n: v }); });
    });
    return out;
  }
  function hasMarks(m) {
    var k = Object.keys(m.marks || {});
    for (var i = 0; i < k.length; i++) {
      var r = m.marks[k[i]];
      if ((r.att || []).some(function (a) { return a; }) || r.part !== "" && r.part != null || r.int !== "" && r.int != null || r.tp !== "" && r.tp != null) return true;
    }
    return false;
  }
  function summary(m) {
    return { id: m.id, classId: m.classId, nameFr: m.nameFr, nameAr: m.nameAr, teacherEmail: m.teacherEmail || "",
      locked: !!m.locked, rev: m.rev || 0, updatedAt: m.updatedAt || "", validatedAt: m.validatedAt || "",
      started: hasMarks(m), stats: m.stats || null };
  }
  function now() { return new Date().toISOString(); }
  var PERIOD = 60000;
  function fnv(str) { var h = 0x811c9dc5; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return h >>> 0; }
  function per(lv) { if (lv && lv.periodSec) return lv.periodSec * 1000; return lv && lv.period === 0 ? 0 : ((lv && lv.period) || 1) * 60000; }
  function codeAt(seed, ms, pp) { if (pp === undefined) pp = PERIOD; return String(1000 + fnv(seed + ":" + (pp ? Math.floor(ms / pp) : 0)) % 9000); }
  function liveKey(mid) { return "live_" + mid; }
  function ownTeacher(m) { return !!m && (isAdmin() || (role() === "teacher" && (m.teacherEmail || "").toLowerCase() === email)); }
  function liveView(lv, ms) {
    var open = ms >= lv.openAt && ms <= lv.closeAt;
    return { j: lv.j, openAt: lv.openAt, closeAt: lv.closeAt, now: ms, open: open, waiting: ms < lv.openAt,
      code: open ? codeAt(lv.seed, ms, per(lv)) : "", period: per(lv), roam: !!lv.periodSec, nextIn: open ? (per(lv) ? per(lv) - (ms % per(lv)) : lv.closeAt - ms) : 0, signs: lv.signs || {} };
  }
  function deny(msg) { return { error: msg || "forbidden" }; }

  var api = {
    boot: function () {
      var r = role();
      if (r === "none") return { role: "none", email: email, settings: {} };
      var idx = index(), mods = Object.keys(idx).map(function (k) { return store.read("m_" + k); }).filter(Boolean), cls = store.read("classes") || [];
      if (r === "teacher") { mods = mods.filter(canSee); var cids = {}; mods.forEach(function (m) { cids[m.classId] = 1; }); cls = cls.filter(function (c) { return cids[c.id]; }); }
      return { role: r, email: email, settings: settings(), classes: cls, teachers: teachers().map(function (t) { return { nom: t.nom, prenom: t.prenom, ar: t.ar, email: t.email, role: t.role || "teacher" }; }),
        modules: mods, empty: !store.read("classes") };
    },
    getModule: function (p) {
      var m = store.read("m_" + p.id);
      if (!m) return deny("notfound");
      if (!canSee(m)) return deny();
      return { module: m };
    },
    getLog: function (p) {
      var m = store.read("m_" + p.mid);
      if (!m || !canSee(m)) return deny();
      return { log: store.read("log_" + p.mid) || [] };
    },
    saveModule: function (p) {
      var inc = p.module, stored = store.read("m_" + inc.id), t = now();
      if (!isAdmin() && !(stored && ownTeacher(stored))) return deny();
      if (stored && (p.base || 0) !== (stored.rev || 0)) return { conflict: true, reason: "rev", module: stored };
      var m = JSON.parse(JSON.stringify(inc)); delete m.partial;
      m.createdAt = (stored && stored.createdAt) || t;
      if (m.locked && !(stored && stored.locked)) m.validatedAt = t;
      m.teacherEmail = isAdmin() ? String(inc.teacherEmail || (stored && stored.teacherEmail) || email).toLowerCase() : stored.teacherEmail;
      if (!isAdmin() && stored) { m.classId = stored.classId; }
      m.rev = ((stored && stored.rev) || 0) + 1; m.updatedAt = t; m.updatedBy = email;
      var dl = attDiff(stored ? stored.marks : {}, m.marks, email, t);
      if (stored && !!stored.locked !== !!m.locked) dl.push({ t: t, by: email, k: m.locked ? "lock" : "unlock" });
      if (dl.length) { var lg = store.read("log_" + m.id) || []; lg = lg.concat(dl); if (lg.length > 6000) lg = lg.slice(lg.length - 6000); store.write("log_" + m.id, lg); }
      store.write("m_" + m.id, m);
      var idx = index(); idx[m.id] = summary(m); store.write("index", idx);
      return { ok: true, module: m };
    },
    deleteModule: function (p) {
      if (!isAdmin()) return deny();
      var idx = index(); delete idx[p.id]; store.write("index", idx); store.remove("m_" + p.id);
      return { ok: true };
    },
    saveClasses: function (p) { if (!isAdmin()) return deny(); store.write("classes", p.classes || []); return { ok: true }; },
    saveTeachers: function (p) {
      if (!isAdmin()) return deny();
      var list = (p.teachers || []).map(function (x) { x.email = String(x.email || "").toLowerCase().trim(); return x; });
      store.write("teachers", list); return { ok: true };
    },
    openSign: function (p) {
      var m = store.read("m_" + p.mid);
      if (!ownTeacher(m)) return deny();
      if (m.locked) return deny("locked");
      var ms = Date.now(), cfg = m.sign || {}, delay = +cfg.delay || 0, dur = +cfg.duration || 40;
      var lv = { mid: m.id, classId: m.classId, j: p.j, seed: String(Math.random()) + ms, openAt: ms + delay * 60000, closeAt: ms + (delay + dur) * 60000, period: cfg.period === 0 ? 0 : (+cfg.period || 1), signs: {}, devices: {} };
      store.write(liveKey(m.id), lv);
      var li = store.read("live_index") || {}; li[m.id] = { classId: m.classId, openAt: lv.openAt, closeAt: lv.closeAt }; store.write("live_index", li);
      return { ok: true, live: liveView(lv, ms) };
    },
    setSignMode: function (p) {
      var m = store.read("m_" + p.mid);
      if (!ownTeacher(m)) return deny();
      var lv = store.read(liveKey(p.mid)); if (!lv) return deny("nolive");
      if (p.roam) lv.periodSec = 20; else delete lv.periodSec;
      store.write(liveKey(p.mid), lv);
      return { ok: true, live: liveView(lv, Date.now()) };
    },
    getLive: function (p) {
      var m = store.read("m_" + p.mid);
      if (!canSee(m)) return deny();
      var lv = store.read(liveKey(p.mid));
      return { live: lv ? liveView(lv, Date.now()) : null };
    },
    closeSign: function (p) {
      var m = store.read("m_" + p.mid);
      if (!ownTeacher(m)) return deny();
      var lv = store.read(liveKey(p.mid)); if (!lv) return { ok: true };
      var ms = Date.now(); if (lv.closeAt > ms) lv.closeAt = ms; store.write(liveKey(p.mid), lv);
      var li = store.read("live_index") || {}; delete li[p.mid]; store.write("live_index", li);
      return { ok: true, live: liveView(lv, ms) };
    },
    studentStatus: function (p) {
      var mat = String(p.mat || "").replace(/\s+/g, "").toLowerCase();
      if (!mat) return { error: "input" };
      var classes = store.read("classes") || [], mine = {};
      classes.forEach(function (c) { (c.students || []).forEach(function (s) { if (String(s.mat || "").replace(/\s+/g, "").toLowerCase() === mat) mine[c.id] = { c: c, s: s }; }); });
      if (!Object.keys(mine).length) return { known: false };
      var ms = Date.now(), li = store.read("live_index") || {}, teachers = null, out = [];
      Object.keys(li).forEach(function (mid) {
        var e = li[mid]; if (!mine[e.classId] || ms > e.closeAt) return;
        var lv = store.read(liveKey(mid)), m = store.read("m_" + mid); if (!lv || !m) return;
        var tn = tNames(m.teacherEmail), t = { nom: tn.fr, prenom: "", ar: tn.ar };
        var c = mine[e.classId].c;
        out.push({ moduleFr: m.nameFr || "", moduleAr: m.nameAr || "", teacherFr: ((t.nom || "") + " " + (t.prenom || "")).trim(), teacherAr: t.ar || "",
          groupFr: (c.levelFr || "") + " — G" + (c.group || ""), groupAr: (c.levelAr || "") + " — الفوج " + (c.group || ""),
          session: (lv.j || 0) + 1, waiting: ms < lv.openAt, openIn: Math.max(0, lv.openAt - ms), closeIn: Math.max(0, lv.closeAt - ms),
          signed: !!(lv.signs && lv.signs[mine[e.classId].s.id]) });
      });
      var res0 = { known: true, open: out };
      var sv0 = settings().showStu;
      if (p.full && sv0 !== false && sv0 !== "0") {
        var idx0 = index(), sum = [];
        Object.keys(mine).forEach(function (cid) {
          var s0 = mine[cid].s;
          Object.keys(idx0).forEach(function (mid) {
            if (idx0[mid].classId !== cid) return;
            var m = store.read("m_" + mid); if (!m) return;
            var b = m.bar || settings().bar || DEF_BAR, att = ((m.marks || {})[s0.id] || {}).att || [], ab = 0, abj = 0, pr = 0, held = 0;
            (m.sessions || []).forEach(function (ss, j) {
              if (ss.st !== "held" && ss.st !== "makeup") return;
              var a = att[j] || ""; if (!a) return; held++;
              if (a === "AB") ab++; else if (a === "ABJ") abj++; else if (a === "P") pr++;
            });
            var ex = ab >= (+b.exAB || 5) || ab + abj >= (+b.exTot || 5);
            sum.push({ moduleFr: m.nameFr || "", moduleAr: m.nameAr || "", held: held, p: pr, ab: ab, abj: abj, st: ex ? "ex" : ab >= 3 ? "wn" : "ok", locked: !!m.locked });
          });
        });
        res0.summary = sum;
        var em = store.read("stu_emails") || {}; res0.email = em[mat] || "";
        res0.jreq = (store.read("jreq") || []).filter(function (x) { return x.mat === mat; }).slice(-10).map(function (x) { return { from: x.from, to: x.to, at: x.at, status: x.status, reason: x.reason || "" }; });
      }
      return res0;
    },
    studentSign: function (p) {
      var mat = String(p.mat || "").replace(/\s+/g, "").toLowerCase(), code = String(p.code || "").trim(), dev = String(p.dev || "").slice(0, 64);
      if (!mat || !/^\d{4}$/.test(code)) return { error: "input" };
      var ms = Date.now(), li = store.read("live_index") || {}, changed = false, codeOk = false, classes = null, res = null;
      Object.keys(li).forEach(function (mid) {
        if (res) return;
        var e = li[mid];
        if (ms > e.closeAt + 600000) { delete li[mid]; changed = true; return; }
        if (ms < e.openAt || ms > e.closeAt) return;
        var lv = store.read(liveKey(mid)); if (!lv) return;
        var pp = per(lv); if (code !== codeAt(lv.seed, ms, pp) && (!pp || code !== codeAt(lv.seed, ms - pp, pp))) return;
        codeOk = true;
        classes = classes || store.read("classes") || [];
        var c = classes.filter(function (x) { return x.id === lv.classId; })[0]; if (!c) return;
        var s = c.students.filter(function (x) { return String(x.mat || "").replace(/\s+/g, "").toLowerCase() === mat; })[0];
        if (!s) return;
        var nm = (s.fN || "") + " " + (s.fP || "");
        if (lv.signs[s.id]) { res = { ok: true, already: true, name: nm }; return; }
        lv.devices = lv.devices || {};
        if (dev && lv.devices[dev] && lv.devices[dev] !== s.id) { res = { error: "device" }; return; }
        lv.signs[s.id] = new Date(ms).toISOString(); if (dev) lv.devices[dev] = s.id;
        store.write(liveKey(mid), lv);
        res = { ok: true, name: nm, at: lv.signs[s.id] };
      });
      if (changed) store.write("live_index", li);
      return res || { error: codeOk ? "notInGroup" : "badCode" };
    },
    studentSetEmail: function (p) {
      var mat = String(p.mat || "").replace(/\s+/g, "").toLowerCase(), em = String(p.email || "").trim().toLowerCase();
      if (!mat || (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) || em.length > 120) return { error: "input" };
      if (!this.studentStatus({ mat: mat }).known) return { error: "unknown" };
      var all = store.read("stu_emails") || {}; if (em) all[mat] = em; else delete all[mat]; store.write("stu_emails", all);
      return { ok: true };
    },
    studentJustify: function (p) {
      var mat = String(p.mat || "").replace(/\s+/g, "").toLowerCase(), from = String(p.from || ""), to = String(p.to || p.from || ""), img = String(p.img || "");
      if (!mat || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return { error: "input" };
      if (!img || img.length > 900000) return { error: "img" };
      var classes = store.read("classes") || [], who = null;
      classes.forEach(function (c) { (c.students || []).forEach(function (s) { if (String(s.mat || "").replace(/\s+/g, "").toLowerCase() === mat) who = who || s; }); });
      if (!who) return { error: "unknown" };
      var list = store.read("jreq") || [];
      if (list.filter(function (x) { return x.mat === mat && x.status === "pending"; }).length >= 5) return { error: "toomany" };
      var id = "r" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      var fid = store.putFile ? store.putFile("just_" + id + ".jpg", img, "image/jpeg") : "";
      list.push({ id: id, mat: mat, name: ((who.fN || "") + " " + (who.fP || "")).trim(), nameAr: ((who.aN || "") + " " + (who.aP || "")).trim(), from: from, to: to, note: String(p.note || "").slice(0, 300), file: fid, at: now(), status: "pending" });
      store.write("jreq", list);
      return { ok: true };
    },
    listJustReq: function () {
      var r = role(); if (r === "none") return deny();
      return { list: (store.read("jreq") || []).slice().reverse() };
    },
    getJustFile: function (p) {
      if (role() === "none") return deny();
      var x = (store.read("jreq") || []).filter(function (y) { return y.id === p.id; })[0];
      if (!x || !x.file || !store.getFile) return deny("notfound");
      return { img: store.getFile(x.file) };
    },
    decideJustReq: function (p) {
      if (!isAdmin()) return deny();
      var list = store.read("jreq") || [], x = list.filter(function (y) { return y.id === p.id; })[0];
      if (!x) return deny("notfound");
      x.status = p.ok ? "accepted" : "rejected"; x.reason = String(p.reason || "").slice(0, 200); x.decidedAt = now(); x.by = email;
      store.write("jreq", list);
      if (p.ok) {
        var st = settings(), classes = store.read("classes") || [];
        st.just = st.just || [];
        classes.forEach(function (c) { (c.students || []).forEach(function (s) {
          if (String(s.mat || "").replace(/\s+/g, "").toLowerCase() === x.mat) st.just.push({ id: "j" + x.id + c.id, classId: c.id, sid: s.id, from: x.from, to: x.to, src: p.src || "med", note: x.note || "", req: x.id, at: now() });
        }); });
        store.write("settings", st);
        return { ok: true, settings: st };
      }
      return { ok: true };
    },
    myLive: function () {
      var r = role(); if (r === "none") return deny();
      var li = store.read("live_index") || {}, ms = Date.now(), out = [], classes = store.read("classes") || [];
      Object.keys(li).forEach(function (mid) {
        var e = li[mid]; if (ms > e.closeAt) return;
        var m = store.read("m_" + mid); if (!m || !ownTeacher(m)) return;
        var lv = store.read(liveKey(mid)) || {}, c = classes.filter(function (x) { return x.id === m.classId; })[0] || {};
        out.push({ mid: mid, j: lv.j, moduleAr: m.nameAr || "", moduleFr: m.nameFr || "", groupFr: (c.levelFr || "") + " — G" + (c.group || ""), n: Object.keys(lv.signs || {}).length, total: (c.students || []).length, closeIn: Math.max(0, e.closeAt - ms) });
      });
      return { live: out };
    },
    scanMark: function (p) {
      var m = store.read("m_" + p.mid); if (!ownTeacher(m)) return deny();
      var lv = store.read(liveKey(p.mid)), ms = Date.now();
      if (!lv || ms > lv.closeAt) return deny("closed");
      var mat = String(p.mat || "").replace(/^PTD:/i, "").replace(/\s+/g, "").toLowerCase();
      var c = (store.read("classes") || []).filter(function (x) { return x.id === lv.classId; })[0];
      var s = c && c.students.filter(function (x) { return String(x.mat || "").replace(/\s+/g, "").toLowerCase() === mat; })[0];
      if (!s) return { error: "notInGroup" };
      var nm = ((s.fN || "") + " " + (s.fP || "")).trim();
      if (lv.signs[s.id]) return { ok: true, already: true, name: nm };
      lv.signs[s.id] = new Date(ms).toISOString(); lv.scan = lv.scan || {}; lv.scan[s.id] = 1;
      store.write(liveKey(p.mid), lv);
      return { ok: true, name: nm };
    },
    mailInfo: function () {
      if (role() === "none") return deny();
      return { emails: Object.keys(store.read("stu_emails") || {}).length };
    },
    saveSettings: function (p) {
      if (!isAdmin()) return deny();
      var s = p.settings || {};
      s.admins = (s.admins || []).map(function (x) { return String(x).toLowerCase().trim(); }).filter(Boolean);
      if (ownerEmail && s.admins.indexOf(ownerEmail) < 0) s.admins.unshift(ownerEmail);
      store.write("settings", s); return { ok: true, settings: s };
    }
  };
  return api;
}

/* ===== Adaptateur Google Drive / Apps Script ===== */
var FOLDER_NAME = "Progrès TD — données (ne pas modifier)";
function ptdFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty("FOLDER");
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var it = DriveApp.getFoldersByName(FOLDER_NAME);
  var f = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  p.setProperty("FOLDER", f.getId());
  return f;
}
function ptdFile_(name, create) {
  var p = PropertiesService.getScriptProperties(), key = "F_" + name, id = p.getProperty(key), f = null;
  if (id) { try { f = DriveApp.getFileById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; } }
  if (!f) {
    var it = ptdFolder_().getFilesByName(name + ".json");
    if (it.hasNext()) { f = it.next(); p.setProperty(key, f.getId()); }
  }
  return f;
}
var ptdStore_ = {
  read: function (name) { var f = ptdFile_(name); return f ? JSON.parse(f.getBlob().getDataAsString("UTF-8")) : null; },
  write: function (name, obj) {
    var txt = JSON.stringify(obj), f = ptdFile_(name);
    if (f) f.setContent(txt);
    else { f = ptdFolder_().createFile(name + ".json", txt, "application/json"); PropertiesService.getScriptProperties().setProperty("F_" + name, f.getId()); }
  },
  remove: function (name) { var f = ptdFile_(name); if (f) f.setTrashed(true); PropertiesService.getScriptProperties().deleteProperty("F_" + name); },
  putFile: function (name, b64, mime) {
    var p = PropertiesService.getScriptProperties(), id = p.getProperty("JFOLDER"), fo = null;
    if (id) { try { fo = DriveApp.getFolderById(id); } catch (e) { fo = null; } }
    if (!fo) { fo = ptdFolder_().createFolder("justificatifs"); p.setProperty("JFOLDER", fo.getId()); }
    var b = Utilities.newBlob(Utilities.base64Decode(String(b64).replace(/^data:[^,]+,/, "")), mime || "image/jpeg", name);
    return fo.createFile(b).getId();
  },
  getFile: function (id) { var f = DriveApp.getFileById(id); return "data:" + f.getMimeType() + ";base64," + Utilities.base64Encode(f.getBlob().getBytes()); }
};
/* Appels POST de la page GitHub (étudiants : justificatifs ; enseignant : scanner de cartes) */
var POST_ACTIONS = { studentStatus: 1, studentSign: 1, studentSetEmail: 1, studentJustify: 1, login: 1, myLive: 1, scanMark: 1 };
function doPost(e) {
  var out;
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    out = POST_ACTIONS[b.api] ? api(b.api, JSON.stringify(b.d || {}), String(b.t || "")) : JSON.stringify({ error: "forbidden" });
  } catch (err) { out = JSON.stringify({ error: "input" }); }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}
function doGet(e) {
  var prm = (e && e.parameter) || {};
  if (prm.api) {   /* page des étudiants hébergée hors Google (GitHub Pages) */
    var out = PUBLIC_ACTIONS[prm.api] ? api(prm.api, prm.d || "{}", "") : JSON.stringify({ error: "forbidden" });
    return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
  }
  if (prm.p === "e") return HtmlService.createHtmlOutputFromFile("Etudiant").setTitle("Signature de présence — TD").addMetaTag("viewport", "width=device-width, initial-scale=1");
  if (e && e.parameter && e.parameter.p === "e")
    return HtmlService.createHtmlOutputFromFile("Etudiant").setTitle("Signature de présence — TD").addMetaTag("viewport", "width=device-width, initial-scale=1");
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("Progrès TD — Suivi continu")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}
/* ===== Accès par mot de passe (tout compte, tout appareil) ===== */
var AUTH_ACTIONS = { authStatus: 1, login: 1, setPw: 1, logout: 1, adminSetUserPw: 1, adminRemoveUser: 1 };
var PUBLIC_ACTIONS = { studentStatus: 1, studentSign: 1, studentSetEmail: 1, studentJustify: 1 };
function pwHash_(salt, pw) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + "|" + pw, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(b);
}
function tokens_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty("TOKENS") || "{}"); } catch (e) { return {}; } }
function saveTokens_(t) { PropertiesService.getScriptProperties().setProperty("TOKENS", JSON.stringify(t)); }
function tokExp_(v) { return typeof v === "number" ? v : (v && v.x) || 0; }
function tokenEmail_(tok, owner) {
  if (!tok) return "";
  var t = tokens_(), now = Date.now(), ch = false;
  Object.keys(t).forEach(function (k) { if (tokExp_(t[k]) < now) { delete t[k]; ch = true; } });
  if (ch) saveTokens_(t);
  var v = t[tok]; if (!v) return "";
  return typeof v === "number" ? owner : String(v.e || "");
}
function tokenOk_(tok) { return !!tokenEmail_(tok, "owner"); }
function newToken_(em) {
  var tok = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, "");
  var t = tokens_(); t[tok] = { e: String(em || "").toLowerCase(), x: Date.now() + 180 * 24 * 3600 * 1000 }; saveTokens_(t); return tok;
}
function upw_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty("UPW") || "{}"); } catch (e) { return {}; } }
function saveUpw_(u) { PropertiesService.getScriptProperties().setProperty("UPW", JSON.stringify(u)); }
function isAdminEmail_(em, owner) {
  if (!em) return false; if (em === owner) return true;
  var st = ptdStore_.read("settings") || {}; return (st.admins || []).map(function (x) { return String(x).toLowerCase(); }).indexOf(em) >= 0;
}
function auth_(action, p, tok, activeEmail, owner) {
  var props = PropertiesService.getScriptProperties(), stored = props.getProperty("PW");
  var me = (activeEmail && activeEmail === owner) ? owner : tokenEmail_(tok, owner);
  if (action === "authStatus") return { hasPw: !!stored, ok: !!me, email: me };
  if (action === "logout") { var t = tokens_(); delete t[tok]; saveTokens_(t); return { ok: true }; }
  if (action === "login") {
    var em = String(p.email || "").trim().toLowerCase(); if (!em) em = owner;
    var isOwner = em === owner, rec = isOwner ? stored : upw_()[em];
    if (!rec) return { error: isOwner ? "nopw" : "badpw" };
    var fk = "FAILS_" + em, fails = JSON.parse(props.getProperty(fk) || '{"n":0,"t":0}'), now = Date.now();
    if (fails.n >= 8 && now - fails.t < 15 * 60000) return { error: "wait" };
    var parts = rec.split(":");
    if (pwHash_(parts[0], String(p.pw || "")) !== parts[1]) {
      fails = { n: (now - fails.t < 15 * 60000 ? fails.n : 0) + 1, t: now }; props.setProperty(fk, JSON.stringify(fails));
      return { error: "badpw" };
    }
    props.deleteProperty(fk);
    return { ok: true, token: newToken_(em), email: em };
  }
  if (action === "setPw") {
    var pw = String(p.pw || "");
    if (pw.length < 6) return { error: "short" };
    if (!stored && activeEmail === owner) me = owner;
    if (!me) return { error: "forbidden" };
    var salt = Utilities.getUuid(), h = salt + ":" + pwHash_(salt, pw);
    if (me === owner) props.setProperty("PW", h); else { var u = upw_(); u[me] = h; saveUpw_(u); }
    var tk = tokens_(); Object.keys(tk).forEach(function (k) { var v = tk[k]; if ((typeof v === "number" ? owner : v.e) === me) delete tk[k]; }); saveTokens_(tk);
    return { ok: true, token: newToken_(me) };
  }
  if (action === "adminSetUserPw") {
    if (!isAdminEmail_(me, owner)) return { error: "forbidden" };
    var target = String(p.email || "").trim().toLowerCase();
    if (!target || target === owner) return { error: "input" };
    var chars = "abcdefghjkmnpqrstuvwxyz23456789", np = ""; for (var i = 0; i < 8; i++) np += chars.charAt(Math.floor(Math.random() * chars.length));
    var s2 = Utilities.getUuid(), u2 = upw_(); u2[target] = s2 + ":" + pwHash_(s2, np); saveUpw_(u2);
    var tk2 = tokens_(); Object.keys(tk2).forEach(function (k) { var v = tk2[k]; if (typeof v !== "number" && v.e === target) delete tk2[k]; }); saveTokens_(tk2);
    return { ok: true, pw: np };
  }
  if (action === "adminRemoveUser") {
    if (!isAdminEmail_(me, owner)) return { error: "forbidden" };
    var tg = String(p.email || "").trim().toLowerCase(), u3 = upw_(); delete u3[tg]; saveUpw_(u3);
    var tk3 = tokens_(); Object.keys(tk3).forEach(function (k) { var v = tk3[k]; if (typeof v !== "number" && v.e === tg) delete tk3[k]; }); saveTokens_(tk3);
    return { ok: true };
  }
}
function api(action, payloadJson, tok) {
  var active = String(Session.getActiveUser().getEmail() || "").toLowerCase();
  var owner = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
  var payload = payloadJson ? JSON.parse(payloadJson) : {};
  var lock = LockService.getScriptLock();
  if (AUTH_ACTIONS[action]) { lock.waitLock(20000); try { return JSON.stringify(auth_(action, payload, tok, active, owner)); } finally { lock.releaseLock(); } }
  var email = (active && active === owner) ? owner : tokenEmail_(tok, owner);
  if (action === "backupNow" || action === "backupInfo") {
    if (!isAdminEmail_(email, owner)) return JSON.stringify({ error: "forbidden" });
    if (action === "backupInfo") return JSON.stringify(backupInfo_());
    lock.waitLock(20000); try { return JSON.stringify(sauvegarde_()); } finally { lock.releaseLock(); }
  }
  var core = PTDCore(ptdStore_, email, owner);
  if (!core[action]) return JSON.stringify({ error: "unknown action" });
  var writes = ["boot", "getModule", "getLive", "studentStatus", "getLog", "listJustReq", "getJustFile", "myLive", "mailInfo"].indexOf(action) < 0;
  if (writes) lock.waitLock(20000);
  try { return JSON.stringify(core[action](payload)); }
  finally { if (writes) lock.releaseLock(); }
}
/* Secours : définir le mot de passe depuis l'éditeur (remplacer le texte puis exécuter) */
function definirMotDePasse() {
  var pw = "CHANGER-ICI";
  if (pw === "CHANGER-ICI" || pw.length < 6) throw new Error("Écrivez d'abord votre mot de passe (6 caractères min.) à la place de CHANGER-ICI");
  var salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty("PW", salt + ":" + pwHash_(salt, pw));
  var tk = tokens_(); Object.keys(tk).forEach(function (k) { if (typeof tk[k] === "number" || tk[k].e === String(Session.getEffectiveUser().getEmail()).toLowerCase()) delete tk[k]; }); saveTokens_(tk);
  Logger.log("Mot de passe enregistré.");
}
/* À exécuter une fois depuis l'éditeur pour accorder les autorisations Drive */
function installer() { ptdFolder_(); Logger.log("Dossier de données : " + ptdFolder_().getUrl()); }

/* ===== Sauvegardes (copie datée de toutes les données dans Google Drive) ===== */
var BK_NAME = "Progrès TD — sauvegardes";
function bkRoot_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty("BKROOT");
  if (id) { try { var f0 = DriveApp.getFolderById(id); if (!f0.isTrashed()) return f0; } catch (e) {} }
  var it = DriveApp.getFoldersByName(BK_NAME), f = it.hasNext() ? it.next() : DriveApp.createFolder(BK_NAME);
  p.setProperty("BKROOT", f.getId()); return f;
}
function sauvegarde_() {
  var src = ptdFolder_(), root = bkRoot_();
  var name = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Africa/Algiers", "yyyy-MM-dd HH-mm");
  var dst = root.createFolder(name), it = src.getFiles(), n = 0;
  while (it.hasNext()) { var f = it.next(); if (/\.json$/.test(f.getName())) { f.makeCopy(f.getName(), dst); n++; } }
  var all = [], fi = root.getFolders(); while (fi.hasNext()) all.push(fi.next());
  all.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  all.slice(12).forEach(function (f) { f.setTrashed(true); });
  PropertiesService.getScriptProperties().setProperty("LASTBK", name);
  return { ok: true, name: name, files: n, url: dst.getUrl() };
}
function backupInfo_() {
  var p = PropertiesService.getScriptProperties();
  return { last: p.getProperty("LASTBK") || "", auto: p.getProperty("BKAUTO") === "1", url: p.getProperty("BKROOT") ? bkRoot_().getUrl() : "" };
}
function sauvegardeAuto() { sauvegarde_(); }
/* À exécuter UNE FOIS depuis l'éditeur : sauvegarde automatique chaque dimanche soir */
function installerSauvegarde() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "sauvegardeAuto") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("sauvegardeAuto").timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(20).create();
  PropertiesService.getScriptProperties().setProperty("BKAUTO", "1");
  var r = sauvegarde_();
  Logger.log("Sauvegarde automatique installée (chaque dimanche vers 20h). Première copie : " + r.name + " — " + r.files + " fichiers — " + r.url);
}

/* ===== Alertes par courriel (absences) ===== */
function alertes_() {
  var st = ptdStore_.read("settings") || {};
  if (st.mailOn === false || st.mailOn === "0") return { sent: 0 };
  var idx = ptdStore_.read("index") || {}, classes = ptdStore_.read("classes") || [], emails = ptdStore_.read("stu_emails") || {}, log = ptdStore_.read("mail_log") || {}, teachers = ptdStore_.read("teachers") || [];
  var owner = String(Session.getEffectiveUser().getEmail() || "").toLowerCase(), digest = {}, sent = 0, today = Utilities.formatDate(new Date(), "Africa/Algiers", "yyyy-MM-dd");
  Object.keys(idx).forEach(function (mid) {
    var m = ptdStore_.read("m_" + mid); if (!m || m.locked) return;
    var c = classes.filter(function (x) { return x.id === m.classId; })[0]; if (!c) return;
    var b = m.bar || st.bar || { exAB: 5, exTot: 5 };
    c.students.forEach(function (s) {
      var att = ((m.marks || {})[s.id] || {}).att || [], ab = 0, abj = 0;
      (m.sessions || []).forEach(function (ss, j) { if (ss.st !== "held" && ss.st !== "makeup") return; if (att[j] === "AB") ab++; else if (att[j] === "ABJ") abj++; });
      var lvl = (ab >= (+b.exAB || 5) || ab + abj >= (+b.exTot || 5)) ? 3 : ab >= 3 ? 2 : ab >= 2 ? 1 : 0;
      if (!lvl) return;
      var key = mid + "|" + s.id, prev = log[key] || 0; if (prev >= lvl) return;
      log[key] = lvl;
      var nm = ((s.fN || "") + " " + (s.fP || "")).trim(), nmA = ((s.aN || "") + " " + (s.aP || "")).trim() || nm;
      var mod = (m.nameAr || m.nameFr || "") + (m.nameFr && m.nameAr ? " / " + m.nameFr : "");
      var te = String(m.teacherEmail || owner).toLowerCase(); (digest[te] = digest[te] || []).push([lvl, nm, c.levelFr + " G" + c.group, m.nameFr || m.nameAr, ab, abj]);
      var to = emails[String(s.mat || "").replace(/\s+/g, "").toLowerCase()]; if (!to) return;
      var tAr = ["", "تنبيه: لديك غيابان غير مبررين", "إنذار: 3 غيابات غير مبررة – في انتظار قرار رئيس القسم", "مقصى – في انتظار قرار رئيس القسم"][lvl];
      var tFr = ["", "Rappel : 2 absences non justifiées", "Avertissement : 3 absences non justifiées – en attente de la décision du chef de département", "Exclu(e) – en attente de la décision du chef de département"][lvl];
      var body = nmA + "\n\n" + tAr + "\nالمقياس: " + mod + "\nالغيابات غير المبررة: " + ab + " · المبررة: " + abj + "\n\n— — —\n\n" + nm + "\n\n" + tFr + "\nModule : " + (m.nameFr || m.nameAr) + "\nAbsences non justifiées : " + ab + " · justifiées : " + abj + "\n\nProgrès TD — " + (st.univFr || "");
      try { MailApp.sendEmail({ to: to, subject: "Progrès TD — " + tFr.split(" –")[0] + " — " + (m.nameFr || m.nameAr), body: body, name: "Progrès TD" }); sent++; } catch (e) {}
    });
  });
  Object.keys(digest).forEach(function (te) {
    var L = digest[te], lab = ["", "2 AB", "AVERTISSEMENT (3 AB)", "EXCLUSION"];
    var txt = "Nouvelles alertes d'absence (" + today + ") :\n\n" + L.map(function (r) { return "• " + lab[r[0]] + " — " + r[1] + " — " + r[2] + " — " + r[3] + " (AB " + r[4] + ", ABJ " + r[5] + ")"; }).join("\n");
    try { MailApp.sendEmail({ to: te, subject: "Progrès TD — " + L.length + " alerte(s) d'absence", body: txt, name: "Progrès TD" }); } catch (e) {}
  });
  ptdStore_.write("mail_log", log);
  return { sent: sent };
}
function alertesAuto() { alertes_(); }
/* À exécuter UNE FOIS depuis l'éditeur : alertes chaque jour vers 18h */
function installerAlertes() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "alertesAuto") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("alertesAuto").timeBased().everyDays(1).atHour(18).create();
  PropertiesService.getScriptProperties().setProperty("MAILAUTO", "1");
  Logger.log("Alertes installées (chaque jour vers 18h). Quota de courriels restant aujourd'hui : " + MailApp.getRemainingDailyQuota());
}
