/* Follo G13 – lag-app. Én fil, ingen byggesteg.
   Data: Supabase (når config.js er fylt ut) eller DEMO (oppdiktede data i minnet). */
(() => {
"use strict";
const C = window.CONTENT, CFG = window.APP_CONFIG || {};
const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;

/* ---------------- hjelpere ---------------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => iso(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const DAYS = ["SØN", "MAN", "TIR", "ONS", "TOR", "FRE", "LØR"];
const dayLong = s => parse(s).toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" });
const dShort = s => parse(s).toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
const hm = t => (t || "").slice(0, 5);
const week = s => { const d = parse(s); const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const dn = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dn); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y0) / 864e5 + 1) / 7); };
const monday = s => { const d = parse(s); const dn = d.getDay() || 7; d.setDate(d.getDate() - dn + 1); return iso(d); };
const kindLabel = { trening: "Trening", kamp: "Kamp", glede: "Glede og konkurranse", annet: "Annet" };
const ytId = u => { const m = String(u || "").match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/); return m && m[1]; };
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const ask = t => DEMO ? true : confirm(t);
const msg = (el, text, kind = "err") => { el.innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ""; };

/* ---------------- vekstsoner (FKH) ----------------
   Rød: > 2 cm siste måned. Gul: snitt > 0,6 cm/mnd siste 3 mnd eller > 1 cm siste måned.
   Står i sona minst 3 måneder etter siste flagg. */
function growth(hs) {
  const s = [...hs].sort((a, b) => a.measured_on.localeCompare(b.measured_on));
  const M = 30.44 * 864e5, t = x => parse(x.measured_on).getTime();
  const res = { zone: "ukjent", last: null, avg: null, latest: s[s.length - 1] || null, stale: false };
  if (res.latest) res.stale = (Date.now() - t(res.latest)) / 864e5 > 35;
  if (s.length < 2) return res;
  const flags = [];
  for (let i = 1; i < s.length; i++) {
    const last = (s[i].cm - s[i - 1].cm) / Math.max(0.5, (t(s[i]) - t(s[i - 1])) / M);
    let j = 0; for (let k = i - 1; k >= 0; k--) { if (t(s[i]) - t(s[k]) >= 2.5 * M) { j = k; break; } }
    const avg = (s[i].cm - s[j].cm) / Math.max(0.5, (t(s[i]) - t(s[j])) / M);
    const z = last > 2 ? "r" : (avg > 0.6 || last > 1) ? "y" : "g";
    flags.push({ at: t(s[i]), z, last, avg });
  }
  const f = flags[flags.length - 1]; res.last = f.last; res.avg = f.avg;
  const recent = flags.filter(x => Date.now() - x.at <= 3 * M);
  res.zone = recent.some(x => x.z === "r") ? "r" : recent.some(x => x.z === "y") ? "y" : f.z;
  return res;
}
/* Måledager: startpunkt + siste fredag i hver måned etter det. Varsel fredag, påminnelse lørdag og søndag. */
function measureDays(to = addDays(today(), 400)) {
  const out = [C.measure.start]; let d = parse(C.measure.start); d.setDate(1);
  for (let i = 0; i < 24; i++) {
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0); while (last.getDay() !== 5) last.setDate(last.getDate() - 1);
    const x = iso(last); if (x > C.measure.start && x <= to && !out.includes(x)) out.push(x); d.setMonth(d.getMonth() + 1);
  }
  return out.sort();
}
const measureNow = (d = today()) => measureDays().find(m => d >= m && d <= addDays(m, 2)) || null;
const nextMeasure = (d = today()) => measureDays().find(m => m >= d) || null;
const ZONE = { g: ["g", "Grønn"], y: ["y", "Gul"], r: ["r", "Rød"], ukjent: ["x", "For få målinger"] };
const zonePill = z => `<span class="pill ${ZONE[z][0]}">${ZONE[z][1]}</span>`;
const TILTAK = {
  r: "Ca. 50 % belastning. Ut av spilldelen én gang mer i uka enn gul, alternativ plan (styrke, rolig utholdenhet, mobilitet). Kamp bare uten smerter, med redusert spilletid.",
  y: "Ca. 75 % belastning. Mindre hopp og løpsintensitet. Ut før spilldelen et par økter i uka. Alternativ trening uten støt ved behov.",
  g: "Normal trening. Følg med på smerter og totalbelastning (skole, annen idrett).",
};

/* =================================================================
   DATALAG
   ================================================================= */
let api;

/* ---------- Supabase ---------- */
function supaApi() {
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  const email = u => `${u.toLowerCase()}@${CFG.EMAIL_DOMAIN || "brukere.follo-g13.invalid"}`;
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const notify = (type, id) => sb.functions.invoke("notify", { body: { type, id } }).catch(() => {});
  return {
    async me() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return null;
      const p = ok(await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle());
      return p;
    },
    async login(u, pw) {
      const { error } = await sb.auth.signInWithPassword({ email: email(u), password: pw });
      if (error) throw new Error("Feil brukernavn eller passord.");
    },
    async signup(code, u, pw) {
      const { error } = await sb.rpc("register_with_code", { p_code: code.trim(), p_username: u, p_password: pw });
      if (error) throw new Error(error.message);
      await this.login(u, pw);
    },
    async resetPw(u, code, pw) { ok(await sb.rpc("reset_password_with_code", { u, c: code.trim(), new_password: pw })); },
    async changePw(pw) { const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw new Error(error.message); },
    async logout() { await sb.auth.signOut(); },
    players: async () => ok(await sb.from("players").select("*").order("name")),
    addPlayer: async p => ok(await sb.from("players").insert(p).select().single()),
    updatePlayer: async (id, p) => ok(await sb.from("players").update(p).eq("id", id)),
    giveConsent: async name => ok(await sb.rpc("give_consent", { p_name: name, p_version: CONSENT_V })),
    async withdrawConsent(pid) { await sb.storage.from("player-photos").remove([pid + ".jpg"]).catch(() => {}); ok(await sb.rpc("withdraw_consent", { p_player: pid })); },
    profiles: async () => ok(await sb.from("profiles").select("*").order("name")),
    periods: async () => ok(await sb.from("periods").select("*").order("start_date")),
    async sessions(from, to) {
      let q = sb.from("sessions").select("*, session_players(player_id)").order("date").order("start_time");
      if (from) q = q.gte("date", from); if (to) q = q.lte("date", to);
      return ok(await q).map(s => ({ ...s, players: (s.session_players || []).map(x => x.player_id) }));
    },
    async addSession(s, ids, quiet) {
      const row = ok(await sb.from("sessions").insert(s).select().single());
      if (s.note && !quiet) notify("session", row.id);
      if (!s.for_all && ids.length) ok(await sb.from("session_players").insert(ids.map(player_id => ({ session_id: row.id, player_id }))));
      return row;
    },
    updateSession: async (id, p) => ok(await sb.from("sessions").update(p).eq("id", id)),
    deleteSession: async id => ok(await sb.from("sessions").delete().eq("id", id)),
    posts: async () => ok(await sb.from("posts").select("*").order("created_at", { ascending: false }).limit(30)),
    addPost: async p => { const r = ok(await sb.from("posts").insert(p).select().single()); notify("post", r.id); return r; },
    deletePost: async id => ok(await sb.from("posts").delete().eq("id", id)),
    goals: async pid => ok(await sb.from("goals").select("*").eq("player_id", pid).order("created_at", { ascending: false })),
    addGoal: async g => ok(await sb.from("goals").insert(g)),
    updateGoal: async (id, p) => ok(await sb.from("goals").update(p).eq("id", id)),
    logs: async pid => { let q = sb.from("logs").select("*").order("created_at", { ascending: false }).limit(200); if (pid) q = q.eq("player_id", pid); return ok(await q); },
    saveLog: async l => ok(await sb.from("logs").upsert(l, { onConflict: "session_id,player_id" })),
    heights: async pid => { let q = sb.from("heights").select("*").order("measured_on"); if (pid) q = q.eq("player_id", pid); return ok(await q); },
    addHeight: async h => { const r = ok(await sb.from("heights").upsert(h, { onConflict: "player_id,measured_on" }).select().single()); if (me.role !== "trener") notify("height", r.id); return r; },
    deleteGoal: async id => ok(await sb.from("goals").delete().eq("id", id)),
    followup: async pid => ok(await sb.from("followup").select("*").eq("player_id", pid).order("created_at", { ascending: false })),
    addFollowup: async f => { const r = ok(await sb.from("followup").insert(f).select().single()); notify("followup", r.id); return r; },
    deleteFollowup: async id => ok(await sb.from("followup").delete().eq("id", id)),
    comments: async pid => ok(await sb.from("followup_comments").select("*").eq("player_id", pid).order("created_at")),
    addComment: async c => { const r = ok(await sb.from("followup_comments").insert(c).select().single()); notify("comment", r.id); return r; },
    attendance: async ids => ids.length ? ok(await sb.from("attendance").select("*").in("session_id", ids)) : [],
    async setAbsence(sid, pid, reason, note) { const r = ok(await sb.from("attendance").upsert({ session_id: sid, player_id: pid, status: "nei", reason, note: note || null, updated_at: new Date().toISOString() }, { onConflict: "session_id,player_id" }).select().single()); notify("absence", r.id); return r; },
    clearAbsence: async (sid, pid) => ok(await sb.from("attendance").delete().eq("session_id", sid).eq("player_id", pid)),
    testPush: async () => { const { data, error } = await sb.functions.invoke("notify", { body: { type: "test" } }); if (error) throw new Error(error.message); return data; },
    saveSub: async (sub, ua) => { const j = sub.toJSON(); ok(await sb.from("push_subs").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: ua }, { onConflict: "endpoint" })); },
    deleteSub: async endpoint => ok(await sb.from("push_subs").delete().eq("endpoint", endpoint)),
    deleteComment: async id => ok(await sb.from("followup_comments").delete().eq("id", id)),
    bodyChecks: async (from, pid) => { let q = sb.from("body_check").select("*").gte("day", from).order("day", { ascending: false }); if (pid) q = q.eq("player_id", pid); return ok(await q); },
    setBodyCheck: async (pid, status) => ok(await sb.from("body_check").upsert({ player_id: pid, day: today(), status, updated_at: new Date().toISOString() }, { onConflict: "player_id,day" })),
    touchSeen: async () => ok(await sb.rpc("touch_seen")),
    commentsSince: async since => ok(await sb.from("followup_comments").select("*").gt("created_at", since).order("created_at", { ascending: false }).limit(50)),
    followupSince: async since => ok(await sb.from("followup").select("*").gt("created_at", since).order("created_at", { ascending: false }).limit(50)),
    postsSince: async since => ok(await sb.from("posts").select("*").gt("created_at", since).order("created_at", { ascending: false })),
    sessionsSince: async since => ok(await sb.from("sessions").select("*").gt("created_at", since).gte("date", today()).order("date")),
    async photoUrls(players) {
      const ps = players.filter(p => p.photo_at);
      if (!ps.length) return {};
      const { data } = await sb.storage.from("player-photos").createSignedUrls(ps.map(p => p.id + ".jpg"), 3600);
      return Object.fromEntries((data || []).filter(d => d.signedUrl).map(d => [d.path.replace(".jpg", ""), d.signedUrl]));
    },
    async uploadPhoto(pid, blob) {
      const { error } = await sb.storage.from("player-photos").upload(pid + ".jpg", blob, { upsert: true, contentType: "image/jpeg" });
      if (error) throw new Error(error.message);
      ok(await sb.from("players").update({ photo_at: new Date().toISOString() }).eq("id", pid));
    },
    makeCode: async (kind, role, name, player, profile) => ok(await sb.rpc("make_code", { p_kind: kind, p_role: role, p_name: name, p_player: player, p_profile: profile })),
    codes: async () => ok(await sb.from("invite_codes").select("*").is("used_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false })),
  };
}

/* ---------- DEMO ---------- */
function demoApi() {
  const uid = () => Math.random().toString(36).slice(2, 10);
  const names = [["Ola N.", "Keeper"], ["Jonas B.", "Stopper"], ["Elias K.", "Stopper"], ["Filip H.", "Back"], ["Noah S.", "Back"], ["Lucas M.", "Sekser"], ["Emil T.", "Åtter"], ["Henrik L.", "Åtter"], ["Oskar R.", "Spiss"], ["Aksel D.", "Back"], ["Theo F.", "Åtter"], ["Isak G.", "Keeper"], ["Magnus A.", "Stopper"], ["William J.", "Spiss"]];
  const players = names.map(([name, position], i) => ({ id: "p" + i, name, position, consent: i !== 9, active: true }));
  const t0 = today();
  const heights = [];
  const growthPattern = [0.3, 0.4, 0.5, 0.7, 0.4, 0.2, 2.3, 0.5, 0.4, 0, 0.6, 0.3, 1.2, 0.3];
  players.forEach((p, i) => { if (!p.consent) return; let cm = 152 + i * 1.3; for (let m = 5; m >= 0; m--) { if (i === 5 && m === 0) continue; const d = new Date(); d.setMonth(d.getMonth() - m); d.setDate(Math.min(18, d.getDate())); cm += m === 5 ? 0 : growthPattern[i] * (m <= 1 ? 1.2 : 0.8); heights.push({ id: uid(), player_id: p.id, measured_on: iso(d), cm: Math.round(cm * 10) / 10 }); } });
  const sessions = [];
  const start = monday(t0);
  for (let w = -1; w < 6; w++) {
    const m = addDays(start, w * 7);
    sessions.push({ id: uid(), date: addDays(m, 0), start_time: "17:30", end_time: "19:00", meet_time: "17:15", place: "Kunstgress (eksempel)", kind: "trening", title: "Fellestrening", theme: "Spille oss ut", for_all: true, cancelled: false, players: [] });
    sessions.push({ id: uid(), date: addDays(m, 2), start_time: "17:30", end_time: "19:00", meet_time: "17:15", place: "Kunstgress (eksempel)", kind: "trening", title: "Fellestrening", theme: "Spille oss fremover", for_all: true, cancelled: false, players: [] });
    sessions.push({ id: uid(), date: addDays(m, 4), start_time: "17:30", end_time: "18:45", meet_time: "17:15", place: "Kunstgress (eksempel)", kind: "glede", title: "Glede- og konkurranseøkt", theme: "Konkurranser og avslutninger", for_all: true, cancelled: false, players: [] });
    if (w >= 0) sessions.push({ id: uid(), date: addDays(m, 5), start_time: "12:00", end_time: "13:15", meet_time: "11:15", place: "Bortekamp (eksempel)", kind: "kamp", title: "Kamp mot Eksempel IL", theme: "", for_all: true, cancelled: false, players: [] });
  }
  sessions.push({ id: uid(), date: addDays(start, 3), start_time: "16:00", end_time: "17:00", meet_time: "", place: "Kunstgress (eksempel)", kind: "annet", title: "Keeperøkt", theme: "Keeper som frimann", for_all: false, cancelled: false, players: ["p0", "p11"] });
  const firstPast = sessions.filter(s => s.date < t0 && s.kind !== "kamp").sort((a, b) => b.date.localeCompare(a.date))[0];
  const db = {
    players, heights, sessions,
    periods: [
      ["P1", "Oppstart", "Bli kjent, PULS-workshop, spille oss ut, scanning og fysisk oppstart.", "Spille oss ut", -14, 14],
      ["P2", "Vinne ballen", "Høyt press, gjenpress, balanse og riktig side.", "Vinne ballen", 15, 42],
      ["P3", "Spille oss fremover", "Frimann, tredjemann, progressive pasninger, keeper som frimann.", "Spille oss fremover", 43, 73],
      ["P4", "Eksplosjon", "Siste tredjedel, 1v1, backløp, tilbakelegg og avslutninger.", "Eksplosjon", 74, 112],
      ["P5", "Kampperiode 1", "Alle intensjoner i kamp. Gode feil, ikke dårlige.", "Alle", 113, 154],
    ].map(([id, name, focus, intention, a, b]) => ({ id, name, focus, intention, start_date: addDays(t0, a), end_date: addDays(t0, b) })),
    posts: [
      { id: uid(), title: "Velkommen til lagets app!", url: "", body: "Her finner du økter, spillmodellen vår, PULS og din egen side med mål og logg. Legg appen på hjemskjermen.", question: "Hva gleder du deg mest til i 2027?", created_at: new Date().toISOString() },
      { id: uid(), title: "Ukens tema: Spille oss ut", url: "", body: "Keeperen er alltid med som frimann. Når de presser likt antall, er det keeperen som er ledig.", question: "Hvor står den ledige spilleren når de presser med tre?", created_at: new Date(Date.now() - 864e5 * 2).toISOString() },
    ],
    goals: [
      { id: uid(), player_id: "p4", period_id: "P1", horizon: "kort", text: "Scanne før jeg får ballen", how: "Se over skulderen to ganger før ballen kommer, særlig når vi spiller oss ut.", status: "aktiv", coach_comment: "Godt mål! Vi ser etter det i Keeperen er sjefen.", created_at: new Date().toISOString() },
      { id: uid(), player_id: "p4", period_id: "P1", horizon: "lang", text: "Bruke venstrefoten mer", how: "20 pasninger med venstre hver økt.", status: "aktiv", coach_comment: "", created_at: new Date().toISOString() },
    ],
    logs: firstPast ? [
      { id: uid(), session_id: firstPast.id, player_id: "p6", pain: "litt", pain_where: "Hælen", good1: "Mange gode vendinger", good2: "Snakket mye", good3: "", better: "Scanne før mottak", wants_talk: false, created_at: new Date().toISOString() },
      { id: uid(), session_id: firstPast.id, player_id: "p3", pain: "mye", pain_where: "Kneet, under kneskåla", good1: "Bra innsats", good2: "", good3: "", better: "Pasningstempo", wants_talk: true, created_at: new Date().toISOString() },
    ] : [],
    followup: [], comments: [],
    profiles: [
      { id: "u-trener", username: "trener.demo", name: "Vetle", role: "trener", player_id: null },
      { id: "u-spiller", username: "noah.s", name: "Noah S.", role: "spiller", player_id: "p4" },
      { id: "u-forelder", username: "forelder.demo", name: "Mor til Noah", role: "forelder", player_id: "p4" },
    ],
    codes: [],
  };
  let current = null;
  const delay = v => new Promise(r => setTimeout(() => r(structuredClone(v)), 60));
  const vis = s => s.for_all || (current && s.players.includes(current.player_id)) || current?.role === "trener";
  return {
    db, setRole(role) { current = db.profiles.find(p => p.role === role); },
    async me() { return current ? structuredClone(current) : null; },
    async login() { current = db.profiles[0]; },
    async signup() { throw new Error("I demoen kan du ikke lage konto. Bruk knappene øverst for å se appen som trener, spiller eller forelder."); },
    async resetPw() { throw new Error("Ikke tilgjengelig i demoen."); },
    async changePw() { },
    async logout() { current = null; },
    players: () => delay(db.players.slice().sort((a, b) => a.name.localeCompare(b.name))),
    async addPlayer(p) { const r = { id: uid(), active: true, ...p }; db.players.push(r); return r; },
    async updatePlayer(id, p) { Object.assign(db.players.find(x => x.id === id), p); },
    async giveConsent(name) { if (!name) throw new Error("Skriv det fulle navnet ditt."); Object.assign(db.players.find(x => x.id === current.player_id), { consent: true, consent_at: new Date().toISOString(), consent_by_name: name, consent_version: CONSENT_V }); },
    async withdrawConsent(pid) { Object.assign(db.players.find(x => x.id === pid), { consent: false, consent_at: null, consent_by_name: null }); db.heights = db.heights.filter(h => h.player_id !== pid); },
    profiles: () => delay(db.profiles),
    periods: () => delay(db.periods),
    sessions: (from, to) => delay(db.sessions.filter(s => vis(s) && (!from || s.date >= from) && (!to || s.date <= to)).sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time))),
    attendance: async ids => (db.att = db.att || []).filter(a => ids.includes(a.session_id)),
    async setAbsence(sid, pid, reason, note) { db.att = (db.att || []).filter(a => !(a.session_id === sid && a.player_id === pid)); db.att.push({ id: uid(), session_id: sid, player_id: pid, status: "nei", reason, note, updated_at: new Date().toISOString() }); },
    async clearAbsence(sid, pid) { db.att = (db.att || []).filter(a => !(a.session_id === sid && a.player_id === pid)); },
    saveSub: async () => {}, deleteSub: async () => {}, testPush: async () => ({ sent: 0 }),
    async addSession(s, ids) { db.sessions.push({ id: uid(), cancelled: false, ...s, players: s.for_all ? [] : ids }); },
    async updateSession(id, p) { Object.assign(db.sessions.find(x => x.id === id), p); },
    async deleteSession(id) { db.sessions = db.sessions.filter(x => x.id !== id); },
    posts: () => delay(db.posts.slice().sort((a, b) => b.created_at.localeCompare(a.created_at))),
    async addPost(p) { db.posts.push({ id: uid(), created_at: new Date().toISOString(), ...p }); },
    async deletePost(id) { db.posts = db.posts.filter(x => x.id !== id); },
    goals: pid => delay(db.goals.filter(g => g.player_id === pid)),
    async addGoal(g) { db.goals.unshift({ id: uid(), status: "aktiv", coach_comment: "", created_at: new Date().toISOString(), ...g }); },
    async updateGoal(id, p) { Object.assign(db.goals.find(x => x.id === id), p); },
    async deleteGoal(id) { db.goals = db.goals.filter(x => x.id !== id); },
    followup: pid => delay(db.followup.filter(x => x.player_id === pid).sort((a, b) => b.created_at.localeCompare(a.created_at))),
    async addFollowup(f) { db.followup.push({ id: uid(), created_at: new Date().toISOString(), author: current.id, author_name: current.name, author_role: current.role, ...f }); },
    async deleteFollowup(id) { db.followup = db.followup.filter(x => x.id !== id); db.comments = db.comments.filter(c => c.item_id !== id); },
    comments: pid => delay(db.comments.filter(x => x.player_id === pid)),
    async addComment(c) { const pid = c.item_id ? db.followup.find(x => x.id === c.item_id).player_id : db.goals.find(x => x.id === c.goal_id).player_id; db.comments.push({ id: uid(), created_at: new Date().toISOString(), author: current.id, author_name: current.name, author_role: current.role, player_id: pid, item_id: null, goal_id: null, ...c }); },
    async deleteComment(id) { db.comments = db.comments.filter(x => x.id !== id); },
    logs: pid => delay(db.logs.filter(l => !pid || l.player_id === pid)),
    async saveLog(l) {
      const pl = db.players.find(p => p.id === l.player_id); if (!pl.consent) throw new Error("Mangler samtykke fra foresatte.");
      const i = db.logs.findIndex(x => x.session_id === l.session_id && x.player_id === l.player_id);
      const row = { id: uid(), created_at: new Date().toISOString(), ...l }; if (i >= 0) db.logs[i] = row; else db.logs.push(row);
    },
    heights: pid => delay(db.heights.filter(h => !pid || h.player_id === pid)),
    async addHeight(h) {
      const pl = db.players.find(p => p.id === h.player_id); if (!pl.consent) throw new Error("Mangler samtykke fra foresatte.");
      db.heights = db.heights.filter(x => !(x.player_id === h.player_id && x.measured_on === h.measured_on)); db.heights.push({ id: uid(), ...h });
    },
    bodyChecks: (from, pid) => delay((db.body = db.body || [{ player_id: "p3", day: today(), status: "redusert" }, { player_id: "p6", day: today(), status: "tilpasset" }]).filter(b => b.day >= from && (!pid || b.player_id === pid))),
    async setBodyCheck(pid, status) { db.body = (db.body || []).filter(b => !(b.player_id === pid && b.day === today())); db.body.push({ player_id: pid, day: today(), status }); },
    touchSeen: async () => new Date(Date.now() - 3 * 864e5).toISOString(),
    commentsSince: async () => [{ id: "c1", player_id: "p4", goal_id: db.goals[0]?.id, body: "Bra mål! Husk å se over skulderen før ballen kommer.", author_name: "Tor", author_role: "trener", author: "u-tor", created_at: new Date().toISOString() }].filter(c => current?.role === "trener" ? false : c.player_id === current?.player_id),
    followupSince: async () => [],
    postsSince: async () => delay(db.posts.slice(0, 1)),
    sessionsSince: async () => delay(db.sessions.filter(s => s.date >= today() && s.note).slice(0, 1)),
    photoUrls: async () => ({}),
    async uploadPhoto() { throw new Error("Bilder lagres ikke i demoen."); },
    async makeCode(kind, role, name, player, profile) { const k = Math.random().toString(16).slice(2, 12).toUpperCase().padEnd(10, "0"); db.codes.unshift({ code: k, kind, role, name, player_id: player, profile_id: profile, expires_at: new Date(Date.now() + 14 * 864e5).toISOString() }); return k; },
    codes: () => delay(db.codes),
  };
}

/* =================================================================
   UI
   ================================================================= */
let me = null;
const app = $("#app");
const isCoach = () => me?.role === "trener";

function shell(active, inner) {
  const tabs = [["hjem", "⌂", "Hjem"], ["uke", "◷", "Uka"], ["spillmodell", "◈", "Spillmodell"], isCoach() ? ["trener", "✎", "Trener"] : ["meg", "☺", "Min side"], ["mer", "☰", "Mer"]];
  const demoBar = DEMO ? `<div class="demo"><b>DEMO</b> – oppdiktede spillere, ingenting lagres. Se appen som:
    ${["trener", "spiller", "forelder"].map(r => `<button data-role="${r}" class="${me?.role === r ? "on" : ""}">${r[0].toUpperCase() + r.slice(1)}</button>`).join("")}</div>` : "";
  app.innerHTML = `${demoBar}<header class="top"><a href="#/hjem" class="brandlink"><img src="logo.svg" alt="Follo FK" class="logoimg"><b>FOLLO FK <span>G13</span></b></a><a href="#/meg" class="who" title="Min side">${esc(me.name.split(" ")[0])} ☺</a></header><div class="stripe"></div>
  <main id="main">${inner}</main>
  <nav class="bottom">${tabs.map(([r, i, l]) => `<a href="#/${r}" class="${active === r ? "on" : ""}"><span class="i">${i}</span>${l}</a>`).join("")}</nav>`;
  $$(".demo button").forEach(b => b.onclick = () => { api.setRole(b.dataset.role); route(true); });
  return $("#main");
}

/* ---------- innlogging ---------- */
function authPage(kind) {
  const brand = `<div class="brand"><img src="logo.svg" alt="Follo FK" style="height:84px"><div><h1 style="margin:0">FOLLO FK G13</h1><div class="mute">Lagets side · ${esc(C.motto)}</div></div></div>`;
  const forms = {
    login: `<form id="f"><label>Brukernavn</label><input name="u" autocomplete="username" autocapitalize="none" required>
      <label>Passord</label><input name="p" type="password" autocomplete="current-password" required>
      <div id="m"></div><button class="btn full">LOGG INN</button></form>
      <div class="center"><a href="#/forste-gang">Første gang? Bruk koden fra treneren</a><br><a href="#/glemt" class="small">Glemt passord?</a></div>`,
    first: `<h2>Første gang</h2><p class="mute">Bruk koden du har fått fra treneren, og lag ditt eget brukernavn og passord.</p>
      <form id="f"><label>Kode fra treneren</label><input name="c" autocapitalize="characters" required>
      <label>Velg brukernavn</label><input name="u" autocapitalize="none" pattern="[a-z0-9.\\-]{3,30}" required><div class="hint">3–30 tegn: små bokstaver, tall, punktum eller bindestrek. For eksempel ola.n</div>
      <label>Velg passord</label><input name="p" type="password" minlength="8" autocomplete="new-password" required><div class="hint">Minst 8 tegn.</div>
      <label>Gjenta passord</label><input name="p2" type="password" minlength="8" autocomplete="new-password" required>
      <div id="m"></div><button class="btn full">LAG KONTO</button></form><div class="center"><a href="#/login">Tilbake til innlogging</a></div>`,
    forgot: `<h2>Glemt passord</h2><p class="mute">Be treneren om en passordkode. Den gjelder i 14 dager.</p>
      <form id="f"><label>Brukernavn</label><input name="u" autocapitalize="none" required>
      <label>Passordkode fra treneren</label><input name="c" autocapitalize="characters" required>
      <label>Nytt passord</label><input name="p" type="password" minlength="8" required><label>Gjenta passord</label><input name="p2" type="password" minlength="8" required>
      <div id="m"></div><button class="btn full">LAGRE NYTT PASSORD</button></form><div class="center"><a href="#/login">Tilbake til innlogging</a></div>`,
  };
  const demoNote = DEMO ? `<div class="msg info">Dette er en demo. Trykk <b>Logg inn</b> med hva som helst, eller velg rolle:<div class="seg" style="margin-top:8px">${["trener", "spiller", "forelder"].map(r => `<button data-role="${r}">${r}</button>`).join("")}</div></div>` : "";
  app.innerHTML = `<div class="stripe"></div><div class="auth">${brand}${demoNote}${forms[kind]}<p class="center small mute">Bare for spillere, foreldre og trenere i Follo G13.</p></div>`;
  $$(".auth [data-role]").forEach(b => b.onclick = () => { api.setRole(b.dataset.role); location.hash = "#/hjem"; route(true); });
  const f = $("#f"), m = $("#m");
  f.onsubmit = async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(f)); msg(m, "");
    try {
      if (kind !== "login" && v.p !== v.p2) throw new Error("Passordene er ikke like.");
      if (kind === "login") await api.login(v.u.trim(), v.p);
      if (kind === "first") await api.signup(v.c, v.u.trim(), v.p);
      if (kind === "forgot") { await api.resetPw(v.u.trim(), v.c, v.p); msg(m, "Passordet er endret. Logg inn.", "ok"); setTimeout(() => location.hash = "#/login", 1200); return; }
      location.hash = "#/hjem"; route(true);
    } catch (err) { msg(m, err.message); }
  };
}

/* ---------- Hjem ---------- */
async function pageHome(main) {
  const posts = await api.posts();
  const first = esc(me.name.split(" ")[0]);
  main.innerHTML = `<p class="kicker">Follo G13</p><h1>Hei, ${first}!</h1>
  <a href="#/puls" style="text-decoration:none"><div class="puls">${C.puls.map(x => `<div><b>${x.l}</b><span>${x.w}</span></div>`).join("")}</div></a>
  <p class="small mute" style="margin-top:6px">«${esc(C.motto)}»</p>
  <div id="since"></div>
  <div id="nextAtt"></div>
  <div id="body"></div>
  ${(() => { const nw = planNow(); const wk = (nw?.x?.words || []).filter(isOpen); const cs = C.concepts.filter(c => isOpen(c.id) && c.videos.length); const c = wk.length ? C.concepts.find(x => x.id === wk[0]) : cs[week(today()) % cs.length]; return `<a href="#/begrep/${c.id}" style="text-decoration:none"><div class="card hero"><p class="kicker">Ukens begrep</p><h2 style="margin:0 0 4px">${esc(c.word)}</h2><p style="margin:0">${esc(c.short)}</p><p class="small" style="margin:8px 0 0">Se videoeksempler ›</p></div></a>`; })()}
  <a href="#/velkommen" style="text-decoration:none;color:inherit"><div class="card row between"><div><h3 style="margin:0">Slik bruker du appen</h3><div class="small mute">Hjemskjerm, varsler og hvor du finner ting.</div></div><b>›</b></div></a>
  ${isCoach() ? `<details id="newpost"><summary>+ Del noe nytt med laget</summary><div><form id="pf">
    <label>Overskrift</label><input name="title" required><label>Lenke (YouTube, artikkel …)</label><input name="url" type="url" placeholder="https://">
    <label>Tekst</label><textarea name="body"></textarea><label>Spørsmål til spillerne</label><input name="question" placeholder="Hva hadde du gjort …?">
    <div class="hint">Del lenker til andres videoer – ikke last opp videofilene selv.</div><div id="pm"></div><button class="btn full">DEL</button></form></div></details>` : ""}
  <div id="feed">${posts.map(p => postCard(p)).join("") || `<p class="mute">Ingen innlegg ennå.</p>`}</div>`;
  sinceCard($("#since"));
  nextCard($("#nextAtt"));
  if (!isCoach()) bodyCard($("#body"));
  if (isCoach()) {
    $("#pf").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); try { await api.addPost({ ...v, created_by: DEMO ? null : me.id }); route(true); } catch (err) { msg($("#pm"), err.message); } };
    $$("[data-delpost]").forEach(b => b.onclick = async () => { if (ask("Slette innlegget?")) { await api.deletePost(b.dataset.delpost); route(true); } });
  }
}
function postCard(p) {
  const yt = ytId(p.url);
  return `<div class="card"><div class="row between"><span class="small mute">Trenerne · ${esc(new Date(p.created_at).toLocaleDateString("nb-NO", { day: "numeric", month: "long" }))}${p.url ? " · " + esc(host(p.url)) : ""}</span>
    ${isCoach() ? `<button class="btn ghost small" data-delpost="${p.id}">Slett</button>` : ""}</div>
    <h3 style="margin-top:6px">${esc(p.title)}</h3>
    ${yt ? `<a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="" style="width:100%;border-radius:12px;margin:6px 0"></a>` : ""}
    ${p.body ? `<p>${esc(p.body)}</p>` : ""}${p.question ? `<div class="msg info"><b>Spørsmål:</b> ${esc(p.question)}</div>` : ""}
    ${p.url ? `<a class="btn ghost small" href="${esc(p.url)}" target="_blank" rel="noopener">Åpne ›</a>` : ""}</div>`;
}

/* ---------- Varsler (push) ---------- */
const VAPID_PUBLIC = "BNBqVEJEfOiSh8DoEXQjLE3veCQVqtS4vVLnoUWo5BoytwWopfFhG1t5Df9OWW1UR_McicSBnrlIwAooyCKYCNM";
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
async function pushStatus() {
  if (DEMO) return "demo";
  if (!pushSupported()) return isIOS() && !isStandalone() ? "ios-home" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub ? "on" : "off";
}
async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Du må trykke «Tillat» for å få varsler.");
  const reg = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(VAPID_PUBLIC.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - VAPID_PUBLIC.length % 4) % 4)), c => c.charCodeAt(0));
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api.saveSub(sub, navigator.userAgent.slice(0, 200));
}
async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await api.deleteSub(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
}
const HOME_HOWTO = () => isIOS() ? `<ol class="steps"><li>Åpne appen i <b>Safari</b>.</li><li>Trykk på <b>Del-knappen</b> (firkanten med pil opp) nederst.</li><li>Velg <b>«Legg til på Hjem-skjerm»</b> og trykk <b>Legg til</b>.</li><li>Lukk Safari og åpne appen fra det nye ikonet.</li></ol>`
  : /android/i.test(navigator.userAgent) ? `<ol class="steps"><li>Åpne appen i <b>Chrome</b>.</li><li>Trykk på <b>⋮</b> øverst til høyre.</li><li>Velg <b>«Installer app»</b> eller <b>«Legg til på startsiden»</b>.</li><li>Åpne appen fra det nye ikonet.</li></ol>`
  : `<ol class="steps"><li>I Chrome eller Edge: trykk på <b>installer-ikonet</b> helt til høyre i adresselinja (en skjerm med pil).</li><li>Eller lagre siden som bokmerke.</li></ol>`;
async function pushCard(el, compact) {
  const st = await pushStatus();
  const txt = {
    on: `<div class="msg ok" style="margin:0">Varsler er slått på på denne enheten ✓</div>`,
    off: `<p class="small" style="margin:0 0 8px">Du får ingen varsler ennå på denne enheten.</p><button class="btn full" id="pushOn">SLÅ PÅ VARSLER</button>`,
    blocked: `<div class="msg err" style="margin:0">Varsler er blokkert for appen. Gå til innstillingene for nettleseren (eller telefonen), finn denne siden og velg «Tillat varsler». Kom så tilbake hit.</div>`,
    "ios-home": `<div class="msg info" style="margin:0 0 8px">På iPhone kan du bare få varsler når appen ligger på hjemskjermen. Gjør dette først:</div>${HOME_HOWTO()}<p class="small mute" style="margin:6px 0 0">Når du åpner appen fra ikonet, kommer knappen for varsler her.</p>`,
    unsupported: `<p class="small" style="margin:0">Denne nettleseren støtter ikke varsler. Prøv Chrome, Edge eller Safari (på iPhone: legg appen på hjemskjermen først).</p>`,
    demo: `<p class="small mute" style="margin:0">Varsler virker ikke i demoen.</p>`,
  }[st];
  el.innerHTML = `${compact ? "" : `<h2>Varsler</h2>`}<div class="card">${compact ? "" : `<p class="small mute" style="margin:0 0 8px">Få beskjed når trenerne legger ut noe nytt, når noen kommenterer, og når det kommer en beskjed om en økt.</p>`}${txt}${st === "on" ? `<div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn ghost small" id="pushTest">Send testvarsel til meg</button>${compact ? "" : `<button class="btn ghost small" id="pushOff">Slå av på denne enheten</button>`}</div>` : ""}<div id="pushMsg"></div></div>`;
  if ($("#pushOn", el)) $("#pushOn", el).onclick = async () => { try { $("#pushOn", el).disabled = true; await enablePush(); pushCard(el, compact); } catch (e) { msg($("#pushMsg", el), e.message); $("#pushOn", el).disabled = false; } };
  if ($("#pushTest", el)) $("#pushTest", el).onclick = async () => { try { const r = await api.testPush(); msg($("#pushMsg", el), r.sent ? "Testvarsel sendt. Det kommer om noen sekunder." : "Fant ingen enhet med varsler på. Prøv å slå varsler av og på igjen.", r.sent ? "ok" : "err"); } catch (e) { msg($("#pushMsg", el), e.message); } };
  if ($("#pushOff", el)) $("#pushOff", el).onclick = async () => { await disablePush(); pushCard(el, compact); };
}

/* ---------- Velkommen: slik bruker du appen ---------- */
function introSteps() {
  const coach = isCoach(), parent = me.role === "forelder";
  return [
    { h: `Velkommen, ${esc(me.name.split(" ")[0])}!`, b: `<p>Dette er lagappen til Follo G13. Her samler trenerne alt ${parent ? "du og barnet ditt" : "du"} trenger: beskjeder, ukas tema, spillmodellen og ${parent ? "utviklingen til barnet" : coach ? "oppfølgingen av hver spiller" : "din egen utvikling"}.</p><p><b>Oppmøte:</b> ${coach ? "alle spillere står som påmeldt. Du ser hvem som har meldt seg av, og hvorfor." : `${parent ? "barnet ditt står" : "du står"} alltid som påmeldt til trening og kamp. Kan ${parent ? "han" : "du"} ikke komme, melder du av i appen og skriver hvorfor. Kvelden før får du en påminnelse.`}</p><p class="small mute">Det tar to minutter å komme i gang. Trykk «Neste».</p>` },
    { h: "1. Legg appen på hjemskjermen", b: isStandalone() ? `<div class="msg ok">Du har allerede åpnet appen fra hjemskjermen ✓</div>` : `<p>Da åpner den seg som en vanlig app, og du kan få varsler.</p>${HOME_HOWTO()}` },
    { h: "2. Slå på varsler", b: `<p><b>Dette er det viktigste steget.</b> Med varsler får du beskjed med en gang når:</p><ul class="clean"><li>📣 trenerne legger ut en beskjed eller et spørsmål</li><li>💬 noen kommenterer ${parent ? "målene til barnet ditt" : coach ? "et mål eller et innslag" : "målene dine"}</li><li>▶ det kommer et videoklipp eller en kamp ${coach ? "på en spiller" : "til deg"}</li><li>📅 en økt får en beskjed, for eksempel «ta med innesko»</li><li>⏰ kvelden før hver økt, som påminnelse om å melde av hvis ${parent ? "han" : coach ? "noen" : "du"} ikke kan komme</li></ul><div id="introPush"></div><p class="small mute">Du kan slå varsler av og på senere under ${coach ? "Trener" : "Min side"}. Slå på på hver enhet du bruker.</p>`, push: true },
    { h: "3. Slik finner du fram", b: `<div class="list"><div class="item"><b style="width:112px;flex:none">⌂ Hjem</b><span class="small">Siden sist, beskjeder${coach ? "" : " og kroppssjekken"}.</span></div><div class="item"><b style="width:112px;flex:none">◷ Uka</b><span class="small">Neste økt, ukas tema og kalenderen. ${coach ? "Her ser du hvem som kommer." : "Her melder du av."}</span></div><div class="item"><b style="width:112px;flex:none">◈ Spillmodell</b><span class="small">Hvordan vi spiller, rollene og fotballspråket vårt. Ord med lås åpner seg når vi kommer dit.</span></div><div class="item"><b style="width:112px;flex:none">${coach ? "✎ Trener" : "☺ Min side"}</b><span class="small">${coach ? "Kroppssjekk, spillere, bilder, høyde og koder." : parent ? "Utviklingen til barnet: mål, video, kamper og dialog med trenerne." : "Din utvikling: mål, video, kamper og dialog med trenerne."}</span></div><div class="item"><b style="width:112px;flex:none">☰ Mer</b><span class="small">PULS, slik vi opptrer og lærer, egentrening${coach ? "" : " og info til foreldre"}.</span></div></div>` },
    coach ? { h: "4. For trenere", b: `<ul class="clean"><li><b>Del noe nytt</b> på Hjem sender varsel til alle.</li><li>Skriver du en <b>beskjed på en økt</b> i kalenderen, får alle varsel.</li><li>Kommentarer på mål og innslag går til spilleren, foreldrene og trenerne.</li><li>Kroppssjekk og nye meldinger ser du under «Siden sist».</li></ul>` }
      : { h: "4. Kroppssjekk", b: `<p>På Hjem står kroppssjekken alltid på <b>«Klar for full økt»</b>. Du trenger bare å endre den når kroppen sier noe annet:</p><ul class="clean"><li><b>Ønsker redusert belastning</b> – støl eller tung kropp.</li><li><b>Trenger tilpasset økt</b> – smerte eller plage. Snakk med treneren.</li></ul><p class="small mute">Det koster aldri plass eller spilletid å si fra.</p>` },
    { h: "Klar!", b: `<p>Da er du i gang. Finner du ikke noe, ligger denne veiledningen under <b>Mer → Slik bruker du appen</b>.</p>` },
  ];
}
function pageIntro(main, arg) {
  const steps = introSteps(); let i = Math.max(0, Math.min(steps.length - 1, Number(arg) || 0));
  const draw = () => {
    const s = steps[i];
    main.innerHTML = `<div class="intro"><div class="dots">${steps.map((_, k) => `<span class="${k === i ? "on" : k < i ? "done" : ""}"></span>`).join("")}</div>
      <h1>${s.h}</h1><div class="card">${s.b}</div>
      <div class="row between" style="gap:10px">${i ? `<button class="btn ghost" id="back">‹ Tilbake</button>` : `<span></span>`}<button class="btn" id="next">${i === steps.length - 1 ? "GÅ TIL APPEN" : "NESTE ›"}</button></div>
      ${i < steps.length - 1 ? `<p class="center" style="margin-top:12px"><a href="#" id="skip" class="small">Hopp over</a></p>` : ""}</div>`;
    if (s.push) pushCard($("#introPush"), true);
    const done = () => { try { localStorage.setItem("introDone", "1"); } catch (e) {} location.hash = "#/hjem"; };
    $("#next").onclick = () => { if (i === steps.length - 1) done(); else { i++; draw(); window.scrollTo(0, 0); } };
    if ($("#back")) $("#back").onclick = () => { i--; draw(); };
    if ($("#skip")) $("#skip").onclick = e => { e.preventDefault(); done(); };
  };
  draw();
}

/* ---------- Siden sist ---------- */
async function sinceCard(el) {
  let prev = null;
  try { prev = sessionStorage.getItem("seenPrev"); } catch (e) {}
  if (!prev) {
    const last = await api.touchSeen().catch(() => null);
    prev = last || new Date(Date.now() - 7 * 864e5).toISOString();
    try { sessionStorage.setItem("seenPrev", prev); } catch (e) {}
  }
  const [cs, fs, ps, ss] = await Promise.all([api.commentsSince(prev).catch(() => []), api.followupSince(prev).catch(() => []), api.postsSince(prev).catch(() => []), api.sessionsSince(prev).catch(() => [])]);
  const mine = x => x.author !== me.id;
  const devLink = pid => isCoach() ? `#/utvikling/${pid}` : "#/utvikling";
  const items = [];
  const pnames = isCoach() ? Object.fromEntries((await api.players()).map(p => [p.id, p.name])) : {};
  const forWho = pid => isCoach() ? ` (${esc(pnames[pid] || "?")})` : "";
  cs.filter(mine).filter(c => !isCoach() || c.author_role !== "trener").forEach(c => items.push([c.created_at, "💬", `<b>${esc(c.author_name || "Noen")}</b> har kommentert ${c.goal_id ? (isCoach() ? "et mål" : "målet ditt") : "et innslag"}${forWho(c.player_id)}: «${esc(c.body.slice(0, 80))}${c.body.length > 80 ? "…" : ""}»`, devLink(c.player_id)]));
  fs.filter(mine).forEach(f => items.push([f.created_at, f.kind === "video" ? "▶" : f.kind === "kamp" ? "⚽" : "📝", `<b>${esc(f.author_name || "Noen")}</b> har lagt inn ${f.kind === "video" ? "et videoklipp" : f.kind === "kamp" ? "en kamp" : "et notat"}${forWho(f.player_id)}${f.title ? ": " + esc(f.title) : ""}`, devLink(f.player_id)]));
  ps.filter(p => p.created_by !== me.id).forEach(p => items.push([p.created_at, p.question ? "❓" : "📣", p.question ? `<b>Svar på dette:</b> ${esc(p.question)}` : `<b>Ny beskjed:</b> ${esc(p.title)}`, "#/hjem"]));
  ss.filter(x => x.note && !x.cancelled).forEach(x => items.push([x.created_at, "📅", `<b>${esc(x.title)} ${DAYS[parse(x.date).getDay()]} ${dShort(x.date)}:</b> ${esc(x.note)}`, "#/uke"]));
  if (isCoach()) {
    const bc = await api.bodyChecks(prev.slice(0, 10)).catch(() => []);
    bc.filter(b => b.status !== "klar" && b.updated_at > prev).forEach(b => items.push([b.updated_at, "🩹", `<b>${esc(pnames[b.player_id] || "?")}</b>: ${BODY[b.status].t.toLowerCase()} (${dShort(b.day)})`, `#/spiller/${b.player_id}`]));
  }
  items.sort((a, b) => b[0].localeCompare(a[0]));
  el.innerHTML = `<div class="card since"><p class="kicker">Siden sist</p>${items.length ? `<div class="list">${items.slice(0, 8).map(([t, i, h, l]) => `<a class="item" href="${l}" style="text-decoration:none;color:inherit"><span class="si">${i}</span><div style="flex:1" class="small">${h}<div class="mute" style="font-size:12px">${dShort(t.slice(0, 10))}</div></div></a>`).join("")}</div>${items.length > 8 ? `<p class="small mute" style="margin:6px 0 0">+ ${items.length - 8} til</p>` : ""}` : `<p class="mute" style="margin:0">Ingenting nytt siden sist du var innom.</p>`}</div>`;
}

/* ---------- Spond ---------- */
const spondBtn = (label = "SVAR I SPOND", light) => `<a class="btn full" href="${C.spond.app}" target="_blank" rel="noopener"${light ? ' style="background:#fff;color:var(--navy)"' : ""}>${label} ›</a>`;
const spondCard = () => `<div class="card"><h3 style="margin:0 0 4px">Kommer du?</h3><p class="small mute" style="margin:0 0 10px">Innkallinger og svar på trening og kamp gjør vi i Spond.</p>${spondBtn()}<p class="small" style="margin:8px 0 0;text-align:center">Ikke med i gruppa ennå? <a href="${C.spond.invite}" target="_blank" rel="noopener">Bli med i Spond</a></p></div>`;

/* ---------- Oppmøte: alle står som påmeldt, man melder seg av ---------- */
const REASONS = { syk: "Syk", skade: "Skade eller vondt", skole: "Skole", annen: "Annen aktivitet", familie: "Familie eller reise", annet: "Annet" };
const nowHM = () => new Date().toTimeString().slice(0, 5);
const started = s => s.date < today() || (s.date === today() && !!s.start_time && hm(s.start_time) <= nowHM());
const invitedP = (s, pid) => s.for_all || (s.players || []).includes(pid);
function attPlayer(s, atts) {
  if (!me.player_id || s.cancelled || !invitedP(s, me.player_id)) return "";
  const a = atts.find(x => x.session_id === s.id && x.player_id === me.player_id), lock = started(s);
  return `<div class="att">${a ? `<span class="att-off">✕ Meldt av · ${esc(REASONS[a.reason] || "Annet")}${a.note ? ": " + esc(a.note) : ""}</span>${lock ? "" : `<button type="button" class="btn ghost small" data-on="${s.id}">Meld på igjen</button>`}`
    : `<span class="att-on">✓ ${me.role === "forelder" ? "Påmeldt" : "Du deltar"}</span>${lock ? "" : `<button type="button" class="btn ghost small" data-off="${s.id}">Meld av</button>`}`}</div><div class="attform" id="af-${s.id}"></div>`;
}
function attCoach(s, atts, players) {
  if (!isCoach() || s.cancelled) return "";
  const inv = players.filter(p => invitedP(s, p.id)), off = atts.filter(a => a.session_id === s.id);
  const offIds = new Set(off.map(a => a.player_id)), on = inv.filter(p => !offIds.has(p.id));
  const pn = id => esc(players.find(p => p.id === id)?.name || "?");
  return `<details class="attc"><summary><b>${on.length}</b> deltar · <b>${off.length}</b> meldt av</summary><div>
    ${off.map(a => `<div class="small"><span class="att-off">✕ ${pn(a.player_id)}</span> – ${esc(REASONS[a.reason] || "Annet")}${a.note ? ": " + esc(a.note) : ""} <span class="mute">(${new Date(a.updated_at).toLocaleString("nb-NO", { weekday: "short", hour: "2-digit", minute: "2-digit" })})</span></div>`).join("")}
    <div class="small" style="margin-top:4px">✓ ${on.map(p => esc(p.name)).join(", ") || "–"}</div></div></details>`;
}
function bindAtt(root, reload) {
  $$("[data-off]", root).forEach(b => b.onclick = e => {
    e.stopPropagation(); const sid = b.dataset.off, box = $("#af-" + sid, root);
    box.innerHTML = `<div class="card" style="margin:8px 0 0;color:var(--ink)"><b>Hvorfor kan ${me.role === "forelder" ? "han" : "du"} ikke komme?</b>
      <div class="chips" style="margin:8px 0">${Object.entries(REASONS).map(([k, v]) => `<label class="chip"><input type="radio" name="r-${sid}" value="${k}" style="display:none"> ${v}</label>`).join("")}</div>
      <input id="an-${sid}" placeholder="Kort forklaring (valgfritt)" maxlength="140"><div id="am-${sid}"></div>
      <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn" id="ao-${sid}">MELD AV</button><button type="button" class="btn ghost" id="ac-${sid}">Avbryt</button></div></div>`;
    $$(`input[name="r-${sid}"]`, box).forEach(r => r.onchange = () => $$("label.chip", box).forEach(l => l.classList.toggle("on", l.contains(r) ? r.checked : false)));
    $("#ac-" + sid, box).onclick = () => { box.innerHTML = ""; };
    $("#ao-" + sid, box).onclick = async () => {
      const r = $(`input[name="r-${sid}"]:checked`, box);
      if (!r) { msg($("#am-" + sid, box), "Velg en årsak."); return; }
      try { await api.setAbsence(sid, me.player_id, r.value, $("#an-" + sid, box).value.trim()); reload(); } catch (err) { msg($("#am-" + sid, box), err.message); }
    };
  });
  $$("[data-on]", root).forEach(b => b.onclick = async e => { e.stopPropagation(); await api.clearAbsence(b.dataset.on, me.player_id); reload(); });
  $$(".attc", root).forEach(d => d.onclick = e => e.stopPropagation());
}
async function nextCard(el) {
  const ss = (await api.sessions(today(), addDays(today(), 14))).filter(s => !s.cancelled && !started(s) && (isCoach() || invitedP(s, me.player_id)));
  const s = ss[0];
  if (!s) { el.innerHTML = ""; return; }
  const [atts, players] = await Promise.all([api.attendance([s.id]), isCoach() ? api.players() : []]);
  el.innerHTML = `<div class="card"><p class="kicker">Neste økt</p><h3 style="margin:2px 0">${esc(s.title)}</h3><p class="small mute" style="margin:0 0 8px;text-transform:capitalize">${dayLong(s.date)} · ${hm(s.start_time)}${s.meet_time ? ` · oppmøte ${hm(s.meet_time)}` : ""} · ${esc(s.place || "")}</p>
    ${isCoach() ? attCoach(s, atts, players) : attPlayer(s, atts)}</div>`;
  bindAtt(el, () => nextCard(el));
}

/* ---------- Denne uka ---------- */
async function pageWeek(main) {
  const [ss, periods, players] = await Promise.all([api.sessions(today(), addDays(today(), 60)), api.periods(), isCoach() ? api.players() : []]);
  const active = ss.filter(s => !s.cancelled);
  const next = active[0];
  const wk = next ? monday(next.date) : monday(today());
  const inWeek = ss.filter(s => monday(s.date) === wk);
  const per = periods.find(p => today() >= p.start_date && today() <= p.end_date);
  const match = active.find(s => s.kind === "kamp");
  const atts = await api.attendance([...new Set([...inWeek, ...(next ? [next] : [])].map(s => s.id))]);
  const att = s => isCoach() ? attCoach(s, atts, players) : attPlayer(s, atts);
  main.innerHTML = `${ukeTabs("uke")}<p class="kicker">Uke ${week(wk)} · ${dShort(wk)}–${dShort(addDays(wk, 6))}</p><h1>Denne uka</h1>
  ${planCard(planNow())}
  ${next ? `<div class="card hero"><p class="kicker">Neste</p><h2 style="margin:0">${esc(next.title)}</h2>
    <p style="margin:4px 0 12px;text-transform:capitalize">${dayLong(next.date)} · ${hm(next.start_time)}–${hm(next.end_time)}</p>
    <div class="grid2"><div><div class="small mute">OPPMØTE</div><b>${hm(next.meet_time) || "–"}</b></div><div><div class="small mute">STED</div><b>${esc(next.place || "–")}</b></div></div>
    ${next.theme ? `<p style="margin:12px 0 0"><span class="pill">${esc(next.theme)}</span></p>` : ""}${next.note ? `<p class="small" style="margin-top:8px">${esc(next.note)}</p>` : ""}<div style="margin-top:12px">${att(next)}</div></div>` : `<div class="card"><p class="mute">Ingen økter lagt inn.</p></div>`}
  <h2>Resten av uka</h2><div class="card list">${inWeek.filter(s => s !== next).map(s => sessionItem(s, att(s))).join("") || `<p class="mute">Ingenting mer denne uka.</p>`}</div>
  <h2>Neste kamp</h2><div class="card">${match ? `<b>${esc(match.title)}</b><div class="mute" style="text-transform:capitalize">${dayLong(match.date)} · oppmøte ${hm(match.meet_time) || "–"} · ${esc(match.place || "")}</div>` : `<span class="mute">Ingen kamper lagt inn ennå.</span>`}</div>`;
  bindAtt(main, () => route(true));
}
function sessionItem(s, extra = "") {
  const d = parse(s.date);
  return `<div class="item ${s.cancelled ? "cancel" : ""}" ${isCoach() ? `data-edit="${s.id}" style="cursor:pointer"` : ""}><div class="date">${DAYS[d.getDay()]}<small>${pad(d.getDate())}.${pad(d.getMonth() + 1)}</small></div>
    <div style="flex:1"><b>${esc(s.title)}</b>${s.cancelled ? ' <span class="pill r">Avlyst</span>' : ""}${s.kind === "glede" ? ' <span class="pill g">Glede</span>' : ""}${s.kind === "kamp" ? ' <span class="pill y">Kamp</span>' : ""}${!s.for_all ? ' <span class="pill x">Utvalgte</span>' : ""}
    <div class="small mute">${hm(s.start_time)}–${hm(s.end_time)} · ${esc(s.place || "")}${s.theme ? " · " + esc(s.theme) : ""}</div>${extra}</div></div>`;
}

/* ---------- Opplåsing: bare det vi jobber med nå (eller har jobbet med) er åpent ---------- */
const ALWAYS_OPEN = ["aksjon", "oppfatte", "valg", "utforelse"];
const curWeek = () => Math.max(1, Math.floor((parse(today()) - parse(C.planStart)) / 6048e5) + 1);
function openWeek(id) {
  const c = C.concepts.find(x => x.id === id);
  if (!c || ALWAYS_OPEN.includes(id) || c.tag === "Holdning") return 0;
  const ws = C.plan.flatMap(p => (p.weeks || []).filter(x => (x.words || []).includes(id)).map(x => x.w));
  return ws.length ? Math.min(...ws) : 16;
}
const isOpen = id => isCoach() || openWeek(id) <= curWeek();
const lockTag = id => `<span class="lock">🔒 Åpnes uke ${openWeek(id)}</span>`;

/* ---------- Kroppssjekk ---------- */
const BODY = {
  klar: { t: "Klar for full økt", d: "Kroppen kjennes bra.", c: "" },
  redusert: { t: "Ønsker redusert belastning", d: "Stølhet eller tung kropp etter mye trening og kamp.", c: "y" },
  tilpasset: { t: "Trenger tilpasset økt", d: "Smerte eller plage som påvirker bevegelsen. Snakk med treneren.", c: "r" },
};
async function bodyCard(el) {
  if (!me.player_id) { el.innerHTML = ""; return; }
  const pl = (await api.players().catch(() => [])).find(p => p.id === me.player_id);
  if (!pl?.consent) { el.innerHTML = pl && me.role === "forelder" ? `<a href="#/meg" style="text-decoration:none"><div class="card hero"><p class="kicker">Før første måling 8. januar</p><h2 style="margin:0 0 4px">Gi samtykke</h2><p style="margin:0">Vi trenger samtykke fra dere før vi kan lagre høyde, kroppssjekk og bilde av ${esc(pl.name)}. Tar ett minutt. Åpne ›</p></div></a>` : pl && me.role === "spiller" ? `<div class="card"><p class="small mute" style="margin:0">Be foreldrene dine gi samtykke i appen, så kan du bruke kroppssjekk og høyde.</p></div>` : ""; return; }
  const rows = await api.bodyChecks(today(), me.player_id);
  const cur = rows[0]?.status || "klar";
  el.innerHTML = `<div class="card"><p class="kicker">Kroppssjekk i dag</p><h3 style="margin:2px 0 4px">${me.role === "spiller" ? "Hvordan er kroppen?" : "Hvordan er kroppen til barnet ditt?"}</h3>
    <p class="small mute" style="margin:0 0 8px">Står på «Klar» hvis du ikke endrer. Treneren ser svaret og tilpasser økta.</p>
    <div class="bodysel">${Object.entries(BODY).map(([k, v]) => `<button type="button" data-b="${k}" class="${k === cur ? "on " + v.c : ""}"><b>${v.t}</b><span>${v.d}</span></button>`).join("")}</div><div id="bcm"></div></div>`;
  $$(".bodysel button", el).forEach(b => b.onclick = async () => { try { await api.setBodyCheck(me.player_id, b.dataset.b); bodyCard(el); } catch (e) { msg($("#bcm", el), e.message); } });
}

/* ---------- Periodeplan (uke for uke) ---------- */
const wkStart = w => addDays(C.planStart, (w - 1) * 7);
const pFrom = p => p.weeks ? p.weeks[0].w : p.from, pTo = p => p.weeks ? p.weeks[p.weeks.length - 1].w : p.to;
const fixturesIn = (from, to) => (C.fixtures || []).filter(f => f.date >= from && f.date <= to && (!f.wish || isCoach()));
const fixLine = f => `<div class="small" style="margin-top:4px">${f.cup ? "🏆" : f.level ? "⚽" : "–"} <b>${esc(f.title)}</b>${f.level ? ` · ${esc(f.level)}` : ""} <span class="mute">${dShort(f.date)}${f.to ? "–" + dShort(f.to) : ""}${f.wish ? " · ønske" : ""}</span></div>`;
const wordChips = ids => (ids || []).length ? `<div class="chips" style="gap:6px;margin-top:6px">${ids.map(id => { const c = C.concepts.find(x => x.id === id); return c ? (isOpen(id) ? `<a class="chip sm" href="#/begrep/${id}">${esc(c.word)}</a>` : `<span class="chip sm locked">🔒 ${esc(c.word)}</span>`) : ""; }).join("")}</div>` : "";
function planNow(d = today()) {
  for (const p of C.plan) {
    if (d < wkStart(pFrom(p)) || d > addDays(wkStart(pTo(p)), 6)) continue;
    const x = (p.weeks || []).find(x => d >= wkStart(x.w) && d <= addDays(wkStart(x.w), 6));
    return { p, x, soon: false };
  }
  if (d < C.planStart) return { p: C.plan[0], x: C.plan[0].weeks[0], soon: true };
  return null;
}
function planCard(n) {
  if (!n) return "";
  const { p, x, soon } = n;
  const w = x ? x.w : week(monday(today()));
  return `<div class="card"><p class="kicker">${soon ? "Første uke" : "Ukas tema"} · Uke ${w} · ${dShort(wkStart(w))}–${dShort(addDays(wkStart(w), 6))}</p>
    <span class="pill">${esc(p.name)}</span>${x ? `<h2 style="margin:8px 0 2px">${esc(x.sub)}</h2><p class="mute" style="margin:0">${esc(x.focus)}</p>${wordChips(x.words)}` : `<p class="mute" style="margin:8px 0 0">${esc(p.text || "")}</p>`}${p.count ? `<p class="small" style="margin:10px 0 0"><b>Dette teller vi i kamp:</b> ${esc(p.count)}</p>` : ""}${x && x.holiday ? `<p class="small" style="margin:8px 0 0"><span class="pill x">${esc(x.holiday)}</span></p>` : ""}${fixturesIn(wkStart(w), addDays(wkStart(w), 6)).map(fixLine).join("")}</div>`;
}
function planList(n) {
  return C.plan.map(p => {
    const open = n && n.p === p;
    const lk = x => !isCoach() && x.w > curWeek();
    const rows = p.weeks ? p.weeks.map(x => `<div class="wrow ${n && n.x === x ? "now" : ""} ${x.off ? "off" : ""} ${lk(x) ? "locked" : ""}"><div class="wk">Uke ${x.w}<small>${dShort(wkStart(x.w))}</small></div><div style="flex:1">${x.holiday ? `<span class="pill x">${esc(x.holiday)}</span> ` : ""}<b>${lk(x) ? "🔒 " : ""}${esc(x.sub)}</b>${lk(x) ? `<div class="small mute">Åpnes uke ${x.w}.</div>` : `<div class="small mute">${esc(x.focus)}</div>${wordChips(x.words)}`}${fixturesIn(wkStart(x.w), addDays(wkStart(x.w), 6)).map(fixLine).join("")}</div></div>`).join("")
      : `<p class="small mute" style="margin:0">${esc(p.text)}</p>`;
    const cnt = p.count ? `<p class="small" style="margin:8px 0 0"><b>Dette teller vi i kamp:</b> ${esc(p.count)}</p>` : "";
    return `<details ${open ? "open" : ""}><summary>${esc(p.name)} <span class="small mute" style="font-weight:400">· uke ${pFrom(p)}${pTo(p) !== pFrom(p) ? "–" + pTo(p) : ""}</span></summary><div>${rows}${cnt}</div></details>`;
  }).join("");
}

const subTabs = (items, on) => `<div class="seg subtabs">${items.map(([r, l]) => `<a href="#/${r}" class="${r === on ? "on" : ""}">${l}</a>`).join("")}</div>`;
const ukeTabs = on => subTabs([["uke", "Denne uka"], ["kalender", "Kalender"]], on);
const modelTabs = on => subTabs([["spillmodell", "Modell"], ["begreper", "Fotballspråk"]], on);

/* ---------- Kalender ---------- */
async function pageCalendar(main) {
  const [ss, periods, players] = await Promise.all([api.sessions(addDays(today(), -7), addDays(today(), 120)), api.periods(), isCoach() ? api.players() : []]);
  const per = periods.find(p => today() >= p.start_date && today() <= p.end_date) || periods[0];
  const byWeek = {}; ss.forEach(s => (byWeek[monday(s.date)] ||= []).push(s));
  const intentions = C.model.intentions.map(i => i.name).concat(["Konkurranser og avslutninger", "Keeper som frimann"]);
  main.innerHTML = `${ukeTabs("kalender")}<h1>Kalender</h1><p class="mute">Treninger, kamper og periodene i årshjulet.</p>
  ${isCoach() ? `<details><summary>+ Ny økt eller kamp</summary><div><form id="sf">
    <div class="grid2"><div><label>Dato</label><input type="date" name="date" required value="${today()}"></div><div><label>Type</label><select name="kind">${Object.entries(kindLabel).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div></div>
    <label>Tittel</label><input name="title" value="Fellestrening" required>
    <div class="grid2"><div><label>Start</label><input type="time" name="start_time" value="17:30"></div><div><label>Slutt</label><input type="time" name="end_time" value="19:00"></div></div>
    <div class="grid2"><div><label>Oppmøte</label><input type="time" name="meet_time" value="17:15"></div><div><label>Sted</label><input name="place"></div></div>
    <label>Tema / lagsintensjon</label><input name="theme" list="themes"><datalist id="themes">${intentions.map(t => `<option value="${esc(t)}">`).join("")}</datalist>
    <label>Beskjed</label><input name="note">
    <label>Hvem</label><div class="seg" id="who"><button type="button" class="on" data-v="all">Hele laget</button><button type="button" data-v="some">Enkeltspillere</button></div>
    <div id="pick" style="display:none;margin-top:8px">${players.map(p => `<label style="font-weight:400;display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" value="${p.id}" style="width:auto"> ${esc(p.name)}</label>`).join("")}</div>
    <label style="font-weight:400;display:flex;gap:8px;align-items:center"><input type="checkbox" name="repeat" style="width:auto"> Gjenta hver uke i 8 uker</label>
    <div id="sm"></div><button class="btn full">LAGRE</button></form></div></details>` : ""}
  ${planCard(planNow())}
  <h2>Kamper og cuper frem til serien</h2><div class="card">${fixturesIn("2000-01-01", "2100-01-01").map(f => fixLine(f)).join("") || `<p class="mute" style="margin:0">Ingen planlagt ennå.</p>`}<p class="small mute" style="margin:8px 0 0">Tider og oppmøte kommer i kalenderen når de er klare.${isCoach() ? " «Ønske» ser bare trenerne." : ""}</p></div>
  <h2>Klubbens datoer</h2><div class="card list">${C.clubEvents.map(e => `<div class="item" style="align-items:flex-start"><div class="date ev">${esc(e.when)}</div><div><b>${esc(e.title)}</b><div class="small mute">${esc(e.text)}</div></div></div>`).join("")}</div>
  <h2>Årshjulet</h2><p class="small mute" style="margin-top:-6px">Ett tema i hver periode, og ett undertema hver uke. Trykk på et ord for å lese mer.</p>
  ${planList(planNow())}
  <h2>Økter og kamper</h2>
  ${Object.keys(byWeek).sort().map(w => `<h2>Uke ${week(w)} <span class="small mute" style="font-weight:400">${dShort(w)}–${dShort(addDays(w, 6))}</span></h2><div class="card list">${byWeek[w].map(sessionItem).join("")}</div>`).join("") || `<p class="mute">Ingen økter.</p>`}`;
  if (!isCoach()) return;
  let who = "all";
  $$("#who button").forEach(b => b.onclick = () => { who = b.dataset.v; $$("#who button").forEach(x => x.classList.toggle("on", x === b)); $("#pick").style.display = who === "some" ? "block" : "none"; });
  $("#sf").onsubmit = async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); const ids = $$("#pick input:checked").map(i => i.value);
    const base = { date: v.date, kind: v.kind, title: v.title, start_time: v.start_time || null, end_time: v.end_time || null, meet_time: v.meet_time || null, place: v.place, theme: v.theme, note: v.note, for_all: who === "all" };
    try { if (!base.for_all && !ids.length) throw new Error("Velg minst én spiller.");
      const n = v.repeat ? 8 : 1; for (let i = 0; i < n; i++) await api.addSession({ ...base, date: addDays(v.date, 7 * i) }, ids, i > 0);
      route(true); } catch (err) { msg($("#sm"), err.message); }
  };
  $$("[data-edit]").forEach(el => el.onclick = () => editSession(ss.find(s => s.id === el.dataset.edit)));
}
function editSession(s) {
  const main = $("#main");
  main.innerHTML = `<a href="#/kalender">‹ Kalender</a><h1>${esc(s.title)}</h1><p class="mute" style="text-transform:capitalize">${dayLong(s.date)}</p>
  <form id="ef" class="card"><label>Tittel</label><input name="title" value="${esc(s.title)}">
  <div class="grid2"><div><label>Dato</label><input type="date" name="date" value="${s.date}"></div><div><label>Oppmøte</label><input type="time" name="meet_time" value="${hm(s.meet_time)}"></div></div>
  <div class="grid2"><div><label>Start</label><input type="time" name="start_time" value="${hm(s.start_time)}"></div><div><label>Slutt</label><input type="time" name="end_time" value="${hm(s.end_time)}"></div></div>
  <label>Sted</label><input name="place" value="${esc(s.place || "")}"><label>Tema</label><input name="theme" value="${esc(s.theme || "")}"><label>Beskjed</label><input name="note" value="${esc(s.note || "")}">
  <div id="em"></div><button class="btn full">LAGRE ENDRINGER</button></form>
  <div class="row"><button class="btn ghost" id="cx">${s.cancelled ? "Gjenopprett økta" : "Avlys økta"}</button><button class="btn danger" id="del">Slett</button></div>`;
  $("#ef").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); for (const k of ["meet_time", "start_time", "end_time"]) v[k] = v[k] || null; try { await api.updateSession(s.id, v); location.hash = "#/kalender"; } catch (err) { msg($("#em"), err.message); } };
  $("#cx").onclick = async () => { await api.updateSession(s.id, { cancelled: !s.cancelled }); location.hash = "#/kalender"; route(true); };
  $("#del").onclick = async () => { if (ask("Slette økta for godt?")) { await api.deleteSession(s.id); location.hash = "#/kalender"; route(true); } };
}

/* ---------- Mer + innholdssider ---------- */
function pageMore(main) {
  const groups = [
    ["Laget vårt", [["puls", "PULS", "Verdiene våre – hva de betyr, bestemmer vi sammen."], ["opptreden", "Slik opptrer vi", "På trening, mot hverandre, når det går galt og på kamp."], ["slik-trener-vi", "Slik lærer vi", "Hvordan uka ser ut, og hvorfor vi spiller mest."]]],
    ["Hjemme", [["egentrening", "Egentrening", "Ball, sprint og styrke du kan gjøre selv."]]],
    ["For foreldre", [["foreldre", "For foreldre", "Vekst og modning, spørsmål etter kamp, samtykke og personvern."]]],
    ["Om appen", [["velkommen", "Slik bruker du appen", "Hjemskjerm, varsler og hvor du finner ting."]]],
  ];
  if (me.role === "forelder") groups.unshift(groups.pop());
  main.innerHTML = `<h1>Mer</h1>${groups.map(([g, items]) => `<h2>${g}</h2>${items.map(([r, h, t]) => `<a href="#/${r}" style="text-decoration:none;color:inherit"><div class="card row between"><div><h3>${h}</h3><div class="mute small">${t}</div></div><b>›</b></div></a>`).join("")}`).join("")}`;
}
function pageModel(main) {
  const M = C.model;
  main.innerHTML = `${modelTabs("spillmodell")}<h1>Spillmodell</h1><p>${esc(M.intro)}</p>
  <div class="seg" id="shape">${Object.entries(M.shapes).map(([k, v], i) => `<button class="${i ? "" : "on"}" data-s="${k}">${v.label}</button>`).join("")}</div>
  <div class="pitch" id="pitch" style="margin-top:10px"><div class="half"></div><div class="box"></div>${M.shapes["4-3-1"].pos.map((p, i) => `<div class="p ${p[0] === "K" ? "k" : ""}" data-i="${i}" style="left:${p[1]}%;top:${p[2]}%">${p[0]}</div>`).join("")}</div>
  <p class="small mute" style="text-align:center;margin-top:6px">${esc(M.roleNote)}</p><div id="role"></div>
  <h2>Våre fem prinsipper</h2>
  ${["Med ball", "Uten ball"].map(ph => `<p class="small mute" style="margin:10px 0 4px;font-weight:700;text-transform:uppercase;letter-spacing:.05em">${ph}</p>${M.intentions.filter(i => i.phase === ph).map(i => `<details class="prin"><summary><span class="num">${M.intentions.indexOf(i) + 1}</span><span><b>${esc(i.name)}</b><span class="small mute" style="display:block;font-weight:400">${esc(i.text)}</span></span></summary><div><ul class="clean">${i.points.map(p => `<li>${esc(p)}</li>`).join("")}</ul>${i.svg ? `<div class="diagram" style="margin-top:10px">${i.svg}</div><p class="small mute" style="margin:6px 0 0">${esc(i.svgNote || "")}</p>` : ""}</div></details>`).join("")}`).join("")}
  <p class="small mute">${esc(M.principlesNote)}</p>
  <h2>Gode og dårlige feil</h2><div class="grid2"><div class="card" style="background:var(--green-l)"><h3 style="color:var(--green)">God feil</h3><ul class="clean small">${M.errors.good.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div><div class="card" style="background:var(--red-l)"><h3 style="color:var(--red)">Dårlig feil</h3><ul class="clean small">${M.errors.bad.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div></div>
  <a class="card row between" href="#/begreper" style="text-decoration:none;color:inherit"><div><h3>Vårt fotballspråk</h3><div class="small mute">Ordene vi bruker på trening og kamp.</div></div><b>›</b></a>`;
  $$("#shape button").forEach(b => b.onclick = () => { $$("#shape button").forEach(x => x.classList.toggle("on", x === b)); const pos = M.shapes[b.dataset.s].pos; $$("#pitch .p").forEach((el, i) => { el.style.left = pos[i][1] + "%"; el.style.top = pos[i][2] + "%"; el.textContent = pos[i][0]; }); });
  $$("#pitch .p").forEach(el => { el.style.cursor = "pointer"; el.onclick = () => { const r = M.roles[el.textContent]; if (!r) return; $$("#pitch .p").forEach(x => x.classList.toggle("sel", x === el)); $("#role").innerHTML = `<div class="card"><p class="kicker">${esc(el.textContent)} · ${esc(r.fn)}</p><h3 style="margin:2px 0 6px">${esc(r.name)}</h3><ul class="clean">${r.tasks.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`; }; });
}
function pagePuls(main) {
  const team = C.pulsTeam;
  main.innerHTML = `<a href="#/mer">‹ Mer</a><h1>PULS</h1><p>PULS er verdiene til Follo FK. Hva bokstavene betyr for oss, bestemmer vi sammen.</p>
  ${C.puls.map(x => `<div class="card"><div class="row"><div class="date" style="font-size:26px;min-width:56px">${x.l}</div><div><h3>${x.w}</h3></div></div>
  <p class="small" style="margin:10px 0 0"><b>For oss betyr det:</b> ${team[x.l]?.length ? team[x.l].map(esc).join(" · ") : '<span class="mute">Bestemmes på PULS-workshopen i januar.</span>'}</p></div>`).join("")}
  <p class="center mute">«${esc(C.motto)}»</p>`;
}
function pageTraining(main) {
  main.innerHTML = `<a href="#/mer">‹ Mer</a><h1>Egentrening</h1><p class="mute">Opplegg du kan gjøre alene eller med en makker. Har treneren sagt at du er i gul eller rød sone, gjør du mindre – se teksten under hvert program.</p>
  ${C.training.map(g => `<h2>${esc(g.group)}</h2>${g.items.map(it => `<details><summary>${esc(it.name)}<div class="small mute" style="font-weight:400">${esc(it.meta)}</div></summary><div><p>${esc(it.why)}</p><ol style="margin:0;padding-left:18px">${it.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol></div></details>`).join("")}`).join("")}`;
}
function pageParents(main) {
  main.innerHTML = `<a href="#/mer">‹ Mer</a><h1>For foreldre</h1>${C.parents.map(x => `<div class="card"><h3>${esc(x.h)}</h3><p style="margin:0">${esc(x.p)}</p></div>`).join("")}`;
}


/* ---------- Vårt fotballspråk ---------- */
function videoCard(v) {
  const id = ytId(v.u);
  return `<a class="video" href="${esc(v.u)}" target="_blank" rel="noopener">${id ? `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" loading="lazy"><span class="play">▶</span>` : `<div class="noimg">${esc(host(v.u))}</div>`}<span class="vt">${esc(v.t)}</span></a>`;
}
function pageConcepts(main) {
  const groups = ["Grunnbegreper", "Med ball", "Siste tredjedel", "Uten ball", "Holdning"];
  main.innerHTML = `${modelTabs("begreper")}<h1 style="margin-top:8px">Vårt fotballspråk</h1><p class="mute">Ordene vi bruker på trening og kamp. Trykk på et ord for forklaring og videoeksempler fra proffene. Ord med lås åpner seg når vi kommer til det temaet.</p>
  ${groups.map(g => `<h2>${g}</h2><div class="cgrid">${C.concepts.filter(c => c.tag === g).map(c => isOpen(c.id) ? `<a class="ccard" href="#/begrep/${c.id}"><b>${esc(c.word)}</b><span>${esc(c.short)}</span>${c.videos.length ? `<em>▶ ${c.videos.length} video${c.videos.length > 1 ? "er" : ""}</em>` : ""}${isCoach() && openWeek(c.id) > curWeek() ? lockTag(c.id).replace("Åpnes", "Spillerne: åpnes") : ""}</a>` : `<div class="ccard locked"><b>${esc(c.word)}</b>${lockTag(c.id)}</div>`).join("")}</div>`).join("")}`;
}
function pageConcept(main, id) {
  const c = C.concepts.find(x => x.id === id); if (!c) { location.hash = "#/begreper"; return; }
  if (!isOpen(id)) { main.innerHTML = `<a href="#/begreper">‹ Vårt fotballspråk</a><h1 style="margin-top:10px">🔒 ${esc(c.word)}</h1><div class="card"><p style="margin:0">Dette ordet åpner seg i uke ${openWeek(id)}, når vi begynner å jobbe med det. Til da: konsentrer deg om ukas tema.</p></div>`; return; }
  main.innerHTML = `<a href="#/begreper">‹ Vårt fotballspråk</a><p class="kicker" style="margin-top:10px">${esc(c.tag)}</p><h1>${esc(c.word)}</h1>
  <div class="card"><p style="font-size:17px;margin:0"><b>${esc(c.short)}</b></p></div>
  <div class="card"><h3>Hvorfor?</h3><p style="margin:0">${esc(c.why)}</p></div>
  ${id === "aapen" ? `<div class="card"><h3>Slik scanner du</h3><ol style="margin:0;padding-left:18px">${C.model.scan.map(x => `<li>${esc(x)}</li>`).join("")}</ol></div>` : ""}
  ${c.svg ? `<div class="card" style="padding:8px"><div class="diagram">${c.svg}</div></div>` : ""}
  ${c.videos.length ? `<h2>Se på proffene</h2><div class="vgrid">${c.videos.map(videoCard).join("")}</div>` : ""}
  ${c.look.length ? `<h2>Se etter dette</h2><div class="card"><ul class="clean">${c.look.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
  ${c.ask ? `<div class="msg info"><b>Spørsmål til deg:</b> ${esc(c.ask)}</div>` : ""}
  <p class="small mute">Videoene ligger på YouTube eller andre nettsider og åpnes der.</p>`;
}
function pageConduct(main) {
  main.innerHTML = `<a href="#/mer">‹ Mer</a><h1 style="margin-top:8px">Slik opptrer vi</h1><p class="mute">Slik er vi mot hverandre – på trening, på kamp og når det går galt.</p>
  ${C.conduct.map(g => `<div class="card"><h3>${esc(g.h)}</h3><ul class="clean">${g.items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("")}
  <a href="#/puls" style="text-decoration:none"><div class="puls" style="margin-top:6px">${C.puls.map(x => `<div><b>${x.l}</b><span>${x.w}</span></div>`).join("")}</div></a>`;
}
function pageMethod(main) {
  const F = C.follosofi;
  main.innerHTML = `<a href="#/mer">‹ Mer</a><h1 style="margin-top:8px">Slik lærer vi</h1><p class="mute">Hvordan vi trener, og hvorfor øktene ser ut som de gjør.</p>
  <div class="card hero"><p class="kicker">Klubbens mål</p><h2 style="margin:0 0 6px">Follosofien</h2><p style="margin:0">${esc(F.intro)}</p></div>
  <div class="pillars">${F.pillars.map((x, i) => `<div class="pillar"><span class="pn">0${i + 1}</span><h3>${esc(x.h)}</h3><p class="small">${esc(x.p)}</p><p class="small"><b>Hos oss:</b> ${esc(x.how)}</p></div>`).join("")}</div>
  <h2>Veien til A-laget</h2><div class="card path">${F.path.map(([y, l, t]) => `<div class="step"><div class="yr">${esc(y)}<small>${esc(l)}</small></div><div>${esc(t)}</div></div>`).join("")}</div>
  <h2>Slik er øktene bygd</h2>
  ${C.method.map((m, i) => `<div class="card row" style="align-items:flex-start"><div class="num">${i + 1}</div><div><h3>${esc(m.h)}</h3><p style="margin:0">${esc(m.p)}</p>${m.url ? `<a class="btn ghost small" style="margin-top:8px" href="${esc(m.url)}" target="_blank" rel="noopener">Åpne ›</a>` : ""}</div></div>`).join("")}`;
}

/* ---------- Min side ---------- */
async function pageMe(main) {
  let html = `<p class="kicker">${esc(me.role)}</p><h1>${esc(me.name)}</h1><p class="mute">Brukernavn: ${esc(me.username)}</p>`;
  let player = null;
  if (me.player_id) player = (await api.players()).find(p => p.id === me.player_id);
  if (player?.consent) { const u = await api.photoUrls([player]).catch(() => ({})); if (u[player.id]) html = `<div class="row" style="gap:14px">${avatar(player, u, 64)}<div>${html}</div></div>`; }
  if (me.role === "spiller" || me.role === "forelder") {
    const [goals, periods, hs, ss, logs] = await Promise.all([api.goals(me.player_id), api.periods(), api.heights(me.player_id), [], []]);
    const per = periods.find(p => today() >= p.start_date && today() <= p.end_date);
    html += `<a href="#/utvikling" style="text-decoration:none"><div class="card hero"><p class="kicker">Individuell oppfølging</p><h2 style="margin:0 0 4px">${me.role === "spiller" ? "Min utvikling" : "Utviklingen til " + esc(player?.name || "barnet")}</h2>
      <p style="margin:0">Mål på kort og lang sikt, videoklipp, kampene dine og dialog med trenerne.</p>
      <p class="small" style="margin:8px 0 0">${goals.filter(g => g.status === "aktiv").length} aktive mål${per ? " · " + esc(per.name) : ""} · Åpne ›</p></div></a>`;
    html += heightBlock(player, hs);
    if (me.role === "forelder" && player) html += consentBlock(player);
  }
  html += `<div id="pushBox"></div><h2>Bytt passord</h2><form id="pw" class="card"><label>Nytt passord</label><input type="password" name="p" minlength="8" required><div class="hint">Minst 8 tegn.</div><label>Gjenta passord</label><input type="password" name="p2" minlength="8" required><div id="pwm"></div><button class="btn full">LAGRE PASSORD</button></form>
  <button class="btn ghost full" id="out">LOGG UT</button>`;
  main.innerHTML = html;
  $$("[data-goal]").forEach(b => b.onclick = async () => { await api.updateGoal(b.dataset.goal, { status: b.dataset.st }); route(true); });
  if ($("#gf")) $("#gf").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); const per = (await api.periods()).find(p => today() >= p.start_date && today() <= p.end_date); try { await api.addGoal({ ...v, player_id: me.player_id, period_id: per?.id || null }); route(true); } catch (err) { msg($("#gm"), err.message); } };
  bindHeight(player);
  bindConsent(player);
  pushCard($("#pushBox"));
  $("#pw").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); try { if (v.p !== v.p2) throw new Error("Passordene er ikke like."); await api.changePw(v.p); msg($("#pwm"), "Passordet er lagret.", "ok"); e.target.reset(); } catch (err) { msg($("#pwm"), err.message); } };
  $("#out").onclick = async () => { await api.logout(); me = null; location.hash = "#/login"; route(true); };
}
const avatar = (p, urls, size = 44) => urls?.[p.id] ? `<img class="ava" src="${urls[p.id]}" alt="" style="width:${size}px;height:${size}px">` : `<span class="ava" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px">${esc((p.name || "?")[0])}</span>`;
async function resizeImage(file, max = 480) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
}
const CONSENT_V = "2027-01";
const CONSENT_TEXT = [
  ["Hva vi lagrer", "Høyden, som dere måler hjemme siste fredag i måneden, og vekstsona appen regner ut fra den. Kroppssjekken, der spilleren eller dere sier hvordan kroppen kjennes før trening. Et bilde av spilleren, hvis treneren laster opp et."],
  ["Hvorfor", "Gutter i vekstspurten får lettere belastningsskader. Med høyden kan vi se hvem som vokser raskt og senke belastningen i tide. Kroppssjekken bruker vi til å tilpasse økta den dagen."],
  ["Hvem ser det", "Bare lagets trenere, spilleren og dere foresatte. Aldri de andre spillerne eller foreldrene."],
  ["Hvor lenge", "Kroppssjekken slettes etter 60 dager. Høyde og bilde slettes når spilleren slutter på laget, eller når dere trekker samtykket."],
  ["Frivillig", "Det er frivillig. Spilleren får trene og spille like mye uten samtykke. Dere kan trekke samtykket når som helst her i appen. Da slettes høyde, kroppssjekk og bilde med en gang."],
];
function consentBlock(p) {
  const list = CONSENT_TEXT.map(([h, t]) => `<p class="small" style="margin:0 0 8px"><b>${h}:</b> ${t}</p>`).join("");
  if (p.consent) return `<h2>Samtykke</h2><div class="card"><p style="margin:0 0 6px"><span class="pill g">✓ Gitt</span> ${p.consent_by_name ? "av " + esc(p.consent_by_name) : ""}${p.consent_at ? " · " + new Date(p.consent_at).toLocaleDateString("nb-NO") : ""}</p>
    <details><summary>Les hva dere har samtykket til</summary><div>${list}</div></details><div id="csm"></div><button class="btn ghost full" id="cwd" style="margin-top:8px">TREKK SAMTYKKE</button></div>`;
  return `<h2>Samtykke</h2><div class="card"><h3 style="margin:0 0 8px">Høyde, kroppssjekk og bilde av ${esc(p.name)}</h3>${list}
    <form id="cf"><label style="font-weight:400;display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="ok" required style="width:auto;margin-top:3px"> Jeg er foresatt til ${esc(p.name)} og samtykker til at laget lagrer og bruker opplysningene slik det står over.</label>
    <label>Ditt fulle navn</label><input name="n" value="${esc(me.name || "")}" required><div id="csm"></div><button class="btn full">GI SAMTYKKE</button></form></div>`;
}
function bindConsent(p) {
  if ($("#cf")) $("#cf").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); try { await api.giveConsent(v.n.trim()); route(true); } catch (err) { msg($("#csm"), err.message); } };
  if ($("#cwd")) $("#cwd").onclick = async () => { if (!confirm("Trekke samtykket? Høyde, kroppssjekk og bilde av " + p.name + " slettes med en gang, og kan ikke hentes tilbake.")) return; try { await api.withdrawConsent(p.id); route(true); } catch (err) { msg($("#csm"), err.message); } };
}
function heightBlock(player, hs) {
  if (!player) return "";
  if (!player.consent) return me.role === "forelder" ? "" : `<h2>Høyde</h2><div class="card"><p class="mute" style="margin:0">Vi har ikke samtykke fra foresatte ennå, så høyde lagres ikke. Be foreldrene dine gi samtykke i appen.</p></div>`;
  const s = [...hs].sort((a, b) => b.measured_on.localeCompare(a.measured_on));
  const mNow = measureNow(), due = mNow && !(s[0] && s[0].measured_on >= mNow), nxt = nextMeasure();
  const own = me.role === "spiller" || me.role === "forelder";
  return `<h2>Høyde</h2><div class="card">${s[0] ? `<div class="row between"><b style="font-size:24px">${String(s[0].cm).replace(".", ",")} cm</b>${due ? '<span class="pill y">Tid for måling</span>' : ""}</div>
    <p class="small mute">Målt ${dShort(s[0].measured_on)}${s[1] ? ` · ${(s[0].cm - s[1].cm) >= 0 ? "+" : ""}${(s[0].cm - s[1].cm).toFixed(1).replace(".", ",")} cm siden ${dShort(s[1].measured_on)}` : ""}</p>` : `<p class="mute">Ingen målinger ennå.</p>`}
    ${own ? `<form id="hf" style="margin-top:10px"><p class="small" style="margin:0 0 6px"><b>Slik måler dere:</b> om morgenen, uten sko, mot samme vegg. Mål to ganger og skriv snittet.</p><div class="grid2"><div><label>Høyde i cm</label><input name="cm" inputmode="decimal" placeholder="f.eks. 158,5" required></div><div><label>Dato</label><input type="date" name="d" value="${today()}" required></div></div><div id="hm"></div><button class="btn full">LAGRE HØYDE</button></form>
    <p class="small mute" style="margin:8px 0 0">${mNow ? "Måledag nå" : nxt ? "Neste måledag: " + dayLong(nxt) : ""} · siste fredag i måneden. Du får varsel på måledagen, og en påminnelse lørdag og søndag hvis høyden ikke er lagt inn. Bare trenerne ser tallene, aldri laget.</p>` : `<p class="small">Foreldrene måler hjemme siste fredag i måneden.</p>`}
    ${s.length ? `<details style="margin-top:12px"><summary>Tidligere målinger</summary><div>${s.map((h, i) => `<div class="row between small" style="padding:4px 0;border-top:1px solid var(--line)"><span>${dShort(h.measured_on)}</span><b>${String(h.cm).replace(".", ",")} cm</b><span class="mute">${s[i + 1] ? ((h.cm - s[i + 1].cm) >= 0 ? "+" : "") + (h.cm - s[i + 1].cm).toFixed(1).replace(".", ",") : ""}</span></div>`).join("")}</div></details>` : ""}</div>`;
}
function bindHeight(player) {
  const f = $("#hf"); if (!f) return;
  f.onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); const cm = Number(String(v.cm).replace(",", "."));
    try { if (!(cm > 100 && cm < 230)) throw new Error("Skriv høyden i cm, f.eks. 158,5."); await api.addHeight({ player_id: player.id, measured_on: v.d, cm }); route(true); } catch (err) { msg($("#hm"), err.message); } };
}

/* ---------- Logg etter økt (ingen RPE) ---------- */
async function pageLog(main, sid) {
  const ss = await api.sessions(addDays(today(), -30), addDays(today(), 1));
  const s = ss.find(x => x.id === sid); const player = (await api.players()).find(p => p.id === me.player_id);
  if (!s || me.role !== "spiller") { main.innerHTML = `<p class="mute">Fant ikke økta.</p>`; return; }
  if (!player?.consent) { main.innerHTML = `<a href="#/meg">‹ Min side</a><h1>Logg økta</h1><div class="card"><p class="mute">Vi har ikke samtykke fra foresatte ennå, så logg kan ikke lagres. Si fra til treneren hvis noe er vondt.</p></div>`; return; }
  const l = (await api.logs(me.player_id)).find(x => x.session_id === sid) || {};
  let pain = l.pain || "nei";
  main.innerHTML = `<a href="#/meg">‹ Min side</a><p class="kicker" style="margin-top:10px">Logg økta</p><h1 style="text-transform:capitalize">${dayLong(s.date)}</h1><p class="mute">${esc(s.title)} · ${hm(s.start_time)}–${hm(s.end_time)}</p>
  <form id="lf" class="card"><label>Har du vondt noe sted etter økta?</label><div class="seg" id="pain">${["nei", "litt", "mye"].map(p => `<button type="button" data-p="${p}" class="${pain === p ? "on" : ""}">${p[0].toUpperCase() + p.slice(1)}</button>`).join("")}</div>
  <div id="where" style="display:${pain === "nei" ? "none" : "block"}"><label>Hvor er det vondt?</label><input name="pain_where" value="${esc(l.pain_where || "")}" placeholder="F.eks. hælen, under kneskåla"></div>
  <label>Tre ting som var bra</label><input name="good1" value="${esc(l.good1 || "")}" placeholder="1."><input name="good2" value="${esc(l.good2 || "")}" placeholder="2." style="margin-top:6px"><input name="good3" value="${esc(l.good3 || "")}" placeholder="3." style="margin-top:6px">
  <label>Én ting å bli bedre på</label><input name="better" value="${esc(l.better || "")}">
  <label style="font-weight:400;display:flex;gap:8px;align-items:center;margin-top:14px"><input type="checkbox" name="wants_talk" ${l.wants_talk ? "checked" : ""} style="width:auto"> Jeg vil gjerne prate med treneren</label>
  <p class="small mute">Bare trenerne ser loggen din. Å si fra om smerter koster aldri plass eller spilletid.</p>
  <div id="lm"></div><button class="btn full">LAGRE LOGGEN</button></form>`;
  $$("#pain button").forEach(b => b.onclick = () => { pain = b.dataset.p; $$("#pain button").forEach(x => x.classList.toggle("on", x === b)); $("#where").style.display = pain === "nei" ? "none" : "block"; });
  $("#lf").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
    try { await api.saveLog({ session_id: sid, player_id: me.player_id, pain, pain_where: pain === "nei" ? "" : v.pain_where, good1: v.good1, good2: v.good2, good3: v.good3, better: v.better, wants_talk: !!v.wants_talk }); location.hash = "#/meg"; } catch (err) { msg($("#lm"), err.message); } };
}

/* Høydeoversikt for trenerne: siste måling, endring, sone og om runden er målt. */
function heightTable(players, hs, G) {
  const lastM = measureDays(today()).filter(m => m <= today()).pop(), nxt = nextMeasure();
  const rows = players.filter(p => p.consent).map(p => {
    const s = hs.filter(h => h.player_id === p.id).sort((a, b) => b.measured_on.localeCompare(a.measured_on)), g = G[p.id];
    const done = lastM && s[0] && s[0].measured_on >= lastM;
    const diff = s[1] ? s[0].cm - s[1].cm : null;
    return { p, s, g, done, diff, order: { r: 0, y: 1, ukjent: 2, g: 3 }[g.zone] };
  }).sort((a, b) => a.order - b.order || a.p.name.localeCompare(b.p.name));
  const f = x => String(x).replace(".", ",");
  return `<h3 style="margin:14px 0 4px">Høyde</h3><p class="small mute" style="margin:0 0 6px">${lastM ? `Siste måledag ${dShort(lastM)}: ${rows.filter(r => r.done).length} av ${rows.length} har målt.` : "Ingen måledag ennå."}${nxt ? ` Neste: ${dShort(nxt)}.` : ""} Oppdateres med en gang foreldrene legger inn.</p>
    <div class="list">${rows.map(r => `<a class="item small" href="#/spiller/${r.p.id}" style="text-decoration:none;color:inherit"><div style="flex:1"><b>${esc(r.p.name)}</b><div class="mute">${r.s[0] ? `${f(r.s[0].cm)} cm · ${dShort(r.s[0].measured_on)}${r.diff !== null ? ` · ${r.diff >= 0 ? "+" : ""}${f(r.diff.toFixed(1))} cm` : ""}${r.g.avg !== null ? ` · snitt ${f(r.g.avg.toFixed(2))} cm/mnd` : ""}` : "Ingen målinger"}</div></div>${zonePill(r.g.zone)}${lastM && !r.done ? ' <span class="pill x">Ikke målt</span>' : ""}</a>`).join("") || `<p class="mute">Ingen spillere med samtykke.</p>`}</div>`;
}

/* ---------- Trener ---------- */
async function pageCoach(main) {
  const [players, hs, logs, profiles, codes, ss] = await Promise.all([api.players(), api.heights(), api.logs(), api.profiles(), api.codes(), api.sessions(addDays(today(), -30), today())]);
  const urls = await api.photoUrls(players.filter(p => p.consent)).catch(() => ({}));
  const G = Object.fromEntries(players.map(p => [p.id, growth(hs.filter(h => h.player_id === p.id))]));
  const recent = logs.filter(l => (Date.now() - new Date(l.created_at)) / 864e5 <= 14);
  const alerts = recent.filter(l => l.pain === "mye" || l.wants_talk || l.pain === "litt");
  const pname = id => players.find(p => p.id === id)?.name || "?";
  const sdate = id => { const s = ss.find(x => x.id === id); return s ? dShort(s.date) : ""; };
  const count = z => players.filter(p => p.consent && G[p.id].zone === z).length;
  const bc = await api.bodyChecks(addDays(today(), -6)).catch(() => []);
  const bcToday = bc.filter(b => b.day === today() && b.status !== "klar"), bcWeek = bc.filter(b => b.status !== "klar");
  const bcRow = b => `<div class="item"><span class="pill ${BODY[b.status].c}">${b.status === "redusert" ? "Redusert" : "Tilpasset"}</span><div style="flex:1"><a href="#/spiller/${b.player_id}"><b>${esc(pname(b.player_id))}</b></a> <span class="small mute">${dShort(b.day)}</span><div class="small">${BODY[b.status].t}</div></div></div>`;
  main.innerHTML = `<p class="kicker">Bare for trenere</p><h1>Trener</h1>
  <h2>Kroppssjekk</h2><div class="card list">${bcToday.map(bcRow).join("") || `<p class="mute" style="margin:0">Alle står på «Klar» i dag.</p>`}
    ${bcWeek.length > bcToday.length ? `<details style="margin-top:8px"><summary class="small">Siste 7 dager (${bcWeek.length})</summary><div>${bcWeek.map(bcRow).join("")}</div></details>` : ""}
    <p class="small mute" style="margin:8px 0 0">Samme spiller flere dager på rad, eller sammen med et vekstflagg: ta en prat og juster belastningen.</p></div>
  <div id="pushBox"></div>
  <h2>Vekstsoner</h2><div class="card"><div class="row" style="gap:6px;flex-wrap:wrap">${zonePill("g")} ${count("g")} ${zonePill("y")} ${count("y")} ${zonePill("r")} ${count("r")}</div>
    <details style="margin-top:10px"><summary>Tiltak fra skaderisikoplanen</summary><div>${["r", "y", "g"].map(z => `<p class="small">${zonePill(z)} ${TILTAK[z]}</p>`).join("")}<p class="small mute">Rød: over 2 cm siste måned. Gul: over 0,6 cm/mnd i snitt siste 3 mnd eller over 1 cm siste måned. Spilleren står i sona minst 3 mnd etter siste flagg. Vurder alltid smerter, funksjon og totalbelastning.</p></div></details>
    ${heightTable(players, hs, G)}</div>
  <h2>Spillere</h2><p class="small mute" style="margin:-4px 0 8px">Samtykke fra foresatte: <b>${players.filter(p => p.consent).length} av ${players.length}</b></p><div class="card list">${players.map(p => { const g = G[p.id]; return `<a class="item" href="#/spiller/${p.id}" style="text-decoration:none;color:inherit">${avatar(p, urls, 40)}<div style="flex:1"><b>${esc(p.name)}</b><div class="small mute">${esc(p.position || "")} · ${profiles.filter(x => x.player_id === p.id && x.role === "forelder").length} foreldre · ${profiles.some(x => x.player_id === p.id && x.role === "spiller") ? "har konto" : "ingen konto"}</div></div>
    ${p.consent ? zonePill(g.zone) + (g.stale ? ' <span class="pill x">Mangler måling</span>' : "") : '<span class="pill x">Uten samtykke</span>'}</a>`; }).join("") || `<p class="mute">Legg til spillerne først.</p>`}</div>
  <details><summary>+ Legg til spiller</summary><div><form id="np"><label>Navn</label><input name="name" required><label>Posisjon</label><select name="position">${["Keeper", "Stopper", "Kanteier", "Sekser", "Åtter", "Spiss"].map(x => `<option>${x}</option>`).join("")}</select>
    <p class="small mute">Foresatte gir samtykke selv i appen når de har logget inn.</p><div id="npm"></div><button class="btn full">LEGG TIL</button></form></div></details>
  <h2>Ny konto</h2><div class="card"><p class="small mute">Lag en kode og send den til personen. Koden gjelder i 14 dager.</p>
    <div class="seg" id="role">${["spiller", "forelder", "trener"].map((r, i) => `<button type="button" data-r="${r}" class="${i ? "" : "on"}">${r[0].toUpperCase() + r.slice(1)}</button>`).join("")}</div>
    <div id="rp"><label>Spiller</label><select id="cp">${players.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>
    <div id="rn" style="display:none"><label>Navn</label><input id="cn" placeholder="Navnet til forelderen eller treneren"></div>
    <div id="cm"></div><button class="btn full" id="mk">LAG KODE</button></div>
  <h2>Glemt passord</h2><div class="card"><select id="pp">${profiles.map(p => `<option value="${p.id}">${esc(p.name)} (${p.role}, ${esc(p.username)})</option>`).join("")}</select><div id="pcm"></div><button class="btn full" id="pmk">LAG PASSORDKODE</button></div>
  ${codes.length ? `<h2>Aktive koder</h2><div class="card list">${codes.map(c => `<div class="item small"><code>${esc(c.code)}</code><span style="flex:1">${c.kind === "passord" ? "Passord: " + esc(profiles.find(p => p.id === c.profile_id)?.name || "") : esc(c.role) + ": " + esc(c.name || pname(c.player_id))}</span><span class="mute">til ${new Date(c.expires_at).toLocaleDateString("nb-NO")}</span></div>`).join("")}</div>` : ""}`;
  let role = "spiller";
  const upd = () => { $("#rp").style.display = role === "trener" ? "none" : "block"; $("#rn").style.display = role === "spiller" ? "none" : "block"; };
  pushCard($("#pushBox"));
  $$("#role button").forEach(b => b.onclick = () => { role = b.dataset.r; $$("#role button").forEach(x => x.classList.toggle("on", x === b)); upd(); });
  const share = (code, text) => `<div class="code">${esc(code)}</div><p class="small">Send dette:</p><textarea readonly style="min-height:110px">${esc(text)}</textarea>`;
  const url = location.href.split("#")[0];
  $("#mk").onclick = async () => { try { const player = role === "trener" ? null : $("#cp").value; const name = role === "spiller" ? null : $("#cn").value.trim(); if (role !== "spiller" && !name) throw new Error("Skriv navnet.");
      const code = await api.makeCode("ny", role, name, player, null);
      $("#cm").innerHTML = share(code, `Hei! Her er koden din til lagets side for Follo G13: ${code}\n\nGå til ${url}, trykk «Første gang?» og lag ditt eget brukernavn og passord. Koden gjelder i 14 dager.`); } catch (err) { msg($("#cm"), err.message); } };
  $("#pmk").onclick = async () => { try { const pid = $("#pp").value; const p = profiles.find(x => x.id === pid); const code = await api.makeCode("passord", null, null, null, pid);
      $("#pcm").innerHTML = share(code, `Hei! Her er en kode for å lage nytt passord: ${code}\n\nGå til ${url}, trykk «Glemt passord?», skriv brukernavnet ditt (${p.username}) og koden. Koden gjelder i 14 dager.`); } catch (err) { msg($("#pcm"), err.message); } };
  $("#np").onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); try { await api.addPlayer({ name: v.name.trim(), position: v.position }); route(true); } catch (err) { msg($("#npm"), err.message); } };
}
async function pagePlayer(main, id) {
  const [players, hs, goals, bcs] = await Promise.all([api.players(), api.heights(id), api.goals(id), api.bodyChecks(addDays(today(), -30), id).catch(() => [])]);
  const p = players.find(x => x.id === id); if (!p) { main.innerHTML = "Fant ikke spilleren."; return; }
  const urls = p.consent ? await api.photoUrls([p]).catch(() => ({})) : {};
  const g = growth(hs);
  const sh = [...hs].sort((a, b) => b.measured_on.localeCompare(a.measured_on));
  main.innerHTML = `<a href="#/trener">‹ Trener</a><div class="row" style="gap:14px;margin-top:8px">${avatar(p, urls, 72)}<div><h1 style="margin:0">${esc(p.name)}</h1><p class="mute" style="margin:0">${esc(p.position || "")}</p></div></div>
  ${p.consent ? `<div class="card"><label style="margin:0">Bilde av spilleren</label><input type="file" id="photo" accept="image/*" style="margin-top:6px"><div id="phm"></div><p class="small mute" style="margin:6px 0 0">Vises bare for trenerne og spilleren selv. Bildet gjøres lite før det lagres.</p></div>` : ""}
  <div class="card">${p.consent ? `<p style="margin:0"><span class="pill g">✓ Samtykke</span> ${p.consent_by_name ? "gitt av " + esc(p.consent_by_name) : ""}${p.consent_at ? " · " + new Date(p.consent_at).toLocaleDateString("nb-NO") : ""}</p><div id="csm"></div><button class="linkbtn small" id="cwd" style="margin-top:6px">Trekk samtykke (når foresatte ber om det)</button>` : `<p style="margin:0"><span class="pill x">Uten samtykke</span> <span class="small mute">Foresatte gir samtykke selv under Min side i appen.</span></p>`}</div>
  <h2>Vekst</h2><div class="card">${p.consent ? `<div class="row between">${zonePill(g.zone)}${g.stale ? '<span class="pill x">Mangler måling</span>' : ""}</div>
    ${g.last != null ? `<p class="small" style="margin-top:8px">Siste måned: <b>${g.last.toFixed(1).replace(".", ",")} cm/mnd</b> · Snitt siste 3 mnd: <b>${g.avg.toFixed(1).replace(".", ",")} cm/mnd</b></p>` : ""}
    ${g.zone !== "ukjent" ? `<p class="small">${TILTAK[g.zone]}</p>` : ""}
    ${sh.map((h, i) => `<div class="row between small" style="padding:4px 0;border-top:1px solid var(--line)"><span>${dShort(h.measured_on)}</span><b>${String(h.cm).replace(".", ",")} cm</b><span class="mute">${sh[i + 1] ? ((h.cm - sh[i + 1].cm) >= 0 ? "+" : "") + (h.cm - sh[i + 1].cm).toFixed(1).replace(".", ",") : ""}</span></div>`).join("") || '<p class="mute">Ingen målinger.</p>'}
    <form id="hf" style="margin-top:10px"><div class="grid2"><div><label>Høyde i cm</label><input name="cm" inputmode="decimal" placeholder="f.eks. 158,5" required></div><div><label>Dato</label><input type="date" name="d" value="${today()}" required></div></div><div id="hm"></div><button class="btn full">LAGRE MÅLING</button></form>` : '<p class="mute" style="margin:0">Uten samtykke lagres ikke høyde.</p>'}</div>
  <a href="#/utvikling/${id}" style="text-decoration:none"><div class="card hero"><p class="kicker">Individuell oppfølging</p><h2 style="margin:0 0 4px">Mål, video og kamper</h2><p style="margin:0">${goals.filter(g => g.status === "aktiv").length} aktive mål · Åpne ›</p></div></a>
  <h2>Kroppssjekk (siste 30 dager)</h2><div class="card list">${bcs.filter(b => b.status !== "klar").map(b => `<div class="item"><span class="pill ${BODY[b.status].c}">${b.status === "redusert" ? "Redusert" : "Tilpasset"}</span><div style="flex:1"><span class="small mute">${dShort(b.day)}</span><div class="small">${BODY[b.status].t}</div></div></div>`).join("") || `<p class="mute" style="margin:0">Har stått på «Klar» hele perioden.</p>`}</div>`;
  bindConsent(p);
  bindHeight(p);
  if ($("#photo")) $("#photo").onchange = async e => { const f = e.target.files[0]; if (!f) return; try { msg($("#phm"), "Laster opp …", "info"); await api.uploadPhoto(id, await resizeImage(f)); route(true); } catch (err) { msg($("#phm"), err.message); } };
}

/* ---------- Individuell oppfølging ---------- */
async function pageDev(main, arg) {
  const pid = isCoach() ? arg : me.player_id;
  if (!pid) { main.innerHTML = isCoach() ? `<a href="#/trener">‹ Trener</a><p class="mute">Velg en spiller under Trener.</p>` : `<p class="mute">Denne siden er for spillere og foreldre.</p>`; return; }
  const [players, goals, items, comments, ss] = await Promise.all([api.players(), api.goals(pid), api.followup(pid), api.comments(pid), api.sessions(addDays(today(), -365), today())]);
  const p = players.find(x => x.id === pid); if (!p) { main.innerHTML = `<p class="mute">Fant ikke spilleren.</p>`; return; }
  const coach = isCoach(), self = me.role === "spiller", write = coach || self;
  const matches = ss.filter(s => s.kind === "kamp" && !s.cancelled && s.date <= today() && (s.for_all || s.players.includes(pid))).reverse();
  const mtitle = id => { const s = ss.find(x => x.id === id); return s ? `${dShort(s.date)} · ${s.title}` : ""; };
  const mine = x => coach || (self && x.author === me.id);
  const when = x => dShort(String(x.created_at).slice(0, 10));
  const who = x => `<span class="who-tag ${x.author_role === "trener" ? "coach" : ""}">${esc(x.author_name || "")}</span>`;
  const thread = (key, id) => { const cs = comments.filter(c => c[key] === id);
    return `<details class="thread" data-open="${key}-${id}"><summary>💬 ${cs.length ? cs.length + (cs.length > 1 ? " kommentarer" : " kommentar") : write ? "Kommenter" : "Ingen kommentarer"}</summary><div>
      ${cs.map(c => `<div class="cmt">${who(c)} <span class="small mute">${when(c)}</span>${mine(c) ? ` <button class="linkbtn" data-delc="${c.id}">slett</button>` : ""}<div>${esc(c.body)}</div></div>`).join("")}
      ${write ? `<form class="cform" data-k="${key}" data-id="${id}"><input name="body" placeholder="Skriv en kommentar …" required autocomplete="off"><button class="btn small">Send</button></form>` : ""}</div></details>`; };
  const goalCard = g => `<div class="card"><div class="row between" style="align-items:flex-start"><h3 style="margin:0">${esc(g.text)}</h3><span class="pill ${g.status === "nådd" ? "g" : g.status === "pause" ? "x" : ""}">${esc(g.status)}</span></div>
    ${g.how ? `<p class="small" style="margin:6px 0 0"><b>Slik:</b> ${esc(g.how)}</p>` : ""}
    ${coach ? `<label>Kommentar fra trener</label><input data-cc="${g.id}" value="${esc(g.coach_comment || "")}" placeholder="Synlig for spilleren">` : g.coach_comment ? `<div class="msg info"><b>Trener:</b> ${esc(g.coach_comment)}</div>` : ""}
    ${write ? `<div class="seg" style="margin-top:10px">${["aktiv", "nådd", "pause"].map(s => `<button data-goal="${g.id}" data-st="${s}" class="${g.status === s ? "on" : ""}">${s}</button>`).join("")}</div>` : ""}
    ${coach ? `<button class="linkbtn" data-delg="${g.id}" style="margin-top:6px">Slett mål</button>` : ""}${thread("goal_id", g.id)}</div>`;
  const goalSec = (h, key, lead) => { const gs = goals.filter(g => (g.horizon || "kort") === key);
    return `<h2>${h}</h2><p class="small mute" style="margin-top:-6px">${lead}</p>${gs.map(goalCard).join("") || `<div class="card"><p class="mute" style="margin:0">Ingen mål ennå.</p></div>`}`; };
  const vids = items.filter(i => i.kind === "video");
  const vidCard = i => `<div class="card" style="padding:10px">${videoCard({ t: i.title || "Videoklipp", u: i.url })}
    <div class="small mute" style="margin-top:8px">${when(i)}${i.session_id ? " · " + esc(mtitle(i.session_id)) : ""}${mine(i) ? ` · <button class="linkbtn" data-deli="${i.id}">slett</button>` : ""}</div>
    ${i.body ? `<p style="margin:6px 0 0">${esc(i.body)}</p>` : ""}${thread("item_id", i.id)}</div>`;
  const entry = i => `<div class="entry ${i.author_role === "trener" ? "coach" : ""}"><div class="small">${who(i)} <span class="mute">${when(i)}</span>${i.minutes != null ? ` · <b>${i.minutes} min</b>` : ""}${mine(i) ? ` · <button class="linkbtn" data-deli="${i.id}">slett</button>` : ""}</div>${i.title ? `<b>${esc(i.title)}</b>` : ""}${i.body ? `<div>${esc(i.body)}</div>` : ""}${thread("item_id", i.id)}</div>`;
  const kamp = items.filter(i => i.kind === "kamp");
  const matchCard = s => { const es = kamp.filter(i => i.session_id === s.id).reverse(); const vs = vids.filter(v => v.session_id === s.id);
    return `<div class="card"><div class="row between"><div><b>${esc(s.title)}</b><div class="small mute" style="text-transform:capitalize">${dayLong(s.date)}</div></div>${vs.length ? `<span class="pill">▶ ${vs.length}</span>` : ""}</div>
      ${es.map(entry).join("")}
      ${write ? `<details class="thread"><summary>${coach ? "+ Spilletid og vurdering" : "+ Min refleksjon"}</summary><div><form class="iform" data-kind="kamp" data-s="${s.id}">
        ${coach ? `<label>Spilletid (min)</label><input name="minutes" type="number" min="0" max="120" inputmode="numeric"><label>Vurdering</label><textarea name="body" placeholder="Hva gjorde han bra? Hva jobber vi videre med?"></textarea>`
          : `<label>Hva gikk bra, og hva vil du bli bedre på?</label><textarea name="body" required placeholder="Tenk på målene dine og vårt fotballspråk."></textarea>`}
        <button class="btn small" style="margin-top:8px">Lagre</button></form></div></details>` : ""}</div>`; };
  const orphan = kamp.filter(i => !i.session_id || !matches.some(s => s.id === i.session_id));
  const notes = items.filter(i => i.kind === "notat");
  main.innerHTML = `${coach ? `<a href="#/spiller/${pid}">‹ ${esc(p.name)}</a>` : `<a href="#/meg">‹ Min side</a>`}
  <p class="kicker" style="margin-top:10px">Individuell oppfølging</p><h1>${coach ? esc(p.name) : self ? "Min utvikling" : "Utviklingen til " + esc(p.name)}</h1>
  <p class="small mute">Bare ${self ? "du, foreldrene dine" : coach ? "spilleren, foreldrene" : "spilleren, dere"} og trenerne ser denne siden.${me.role === "forelder" ? " Som forelder kan du lese, men ikke skrive." : ""}</p>
  <div class="tabs" id="dtabs"><a href="#mal">Mål</a><a href="#video">Video</a><a href="#kamper">Kamper</a><a href="#notater">Notater</a></div>
  <div id="mal"></div>${goalSec("Langsiktige mål", "lang", "Hvor vil du være om et år eller to? Hva slags spiller vil du bli?")}
  ${goalSec("Kortsiktige mål", "kort", "Hva jobber du med i denne perioden? Små, konkrete mål du kan øve på hver uke.")}
  ${write ? `<details><summary>+ Nytt mål</summary><div><form id="gf"><label>Mål</label><input name="text" required placeholder="F.eks. scanne før jeg får ballen"><label>Slik gjør jeg det</label><textarea name="how" placeholder="Hva skal du gjøre, og hvor ofte?"></textarea>
    <label>Tidsperspektiv</label><select name="horizon"><option value="kort">Kortsiktig (denne perioden)</option><option value="lang">Langsiktig (1–2 år)</option></select><div id="gm"></div><button class="btn full">LAGRE MÅL</button></form></div></details>` : ""}
  <h2 id="video">Videoklipp</h2><p class="small mute" style="margin-top:-6px">Klipp fra kampene dine, med kommentar fra trenerne.</p>
  ${coach ? `<details><summary>+ Legg til videoklipp</summary><div><form class="iform" data-kind="video"><label>Tittel</label><input name="title" required placeholder="F.eks. God scanning før vending"><label>Lenke</label><input name="url" type="url" required placeholder="https://"><div class="hint">Lenke til YouTube (unotert), Veo eller lignende. Ikke last opp filer her.</div>
    <label>Kamp</label><select name="session_id"><option value="">Ingen bestemt kamp</option>${matches.map(s => `<option value="${s.id}">${esc(dShort(s.date) + " · " + s.title)}</option>`).join("")}</select><label>Kommentar</label><textarea name="body" placeholder="Hva skal han se etter?"></textarea><button class="btn full">LEGG TIL</button></form></div></details>` : ""}
  <div class="vgrid">${vids.map(vidCard).join("")}</div>${vids.length ? "" : `<div class="card"><p class="mute" style="margin:0">Ingen videoklipp ennå.</p></div>`}
  <h2 id="kamper">Kampene våre</h2><p class="small mute" style="margin-top:-6px">Spilletid, vurdering fra trenerne og din egen refleksjon.</p>
  ${matches.map(matchCard).join("") || `<div class="card"><p class="mute" style="margin:0">Ingen kamper spilt ennå.</p></div>`}
  ${orphan.length ? `<h3>Andre kamper</h3><div class="card">${orphan.map(entry).join("")}</div>` : ""}
  <h2 id="notater">Notater</h2><p class="small mute" style="margin-top:-6px">${self ? "Skriv ned tanker, spørsmål eller ting du vil huske. Trenerne kan svare." : "Spillerens egne notater og trenernes."}</p>
  ${write ? `<details><summary>+ Nytt notat</summary><div><form class="iform" data-kind="notat"><label>Overskrift</label><input name="title" placeholder="Valgfritt"><label>Notat</label><textarea name="body" required></textarea><button class="btn full">LAGRE</button></form></div></details>` : ""}
  ${notes.map(i => `<div class="card">${entry(i)}</div>`).join("") || `<div class="card"><p class="mute" style="margin:0">Ingen notater ennå.</p></div>`}`;

  const reload = async () => { const y = scrollY; const open = $$("details[open][data-open]", main).map(d => d.dataset.open); await pageDev(main, arg); open.forEach(k => { const d = $(`details[data-open="${k}"]`, main); if (d) d.open = true; }); scrollTo(0, y); };
  const guard = fn => async e => { e.preventDefault?.(); try { await fn(e); await reload(); } catch (err) { alert(err.message); } };
  $$("#dtabs a").forEach(a => a.onclick = e => { e.preventDefault(); $(a.getAttribute("href"), main)?.scrollIntoView({ behavior: "smooth" }); });
  $$("[data-goal]", main).forEach(b => b.onclick = guard(() => api.updateGoal(b.dataset.goal, { status: b.dataset.st })));
  $$("[data-cc]", main).forEach(inp => inp.onchange = async () => { try { await api.updateGoal(inp.dataset.cc, { coach_comment: inp.value }); inp.style.borderColor = "var(--green)"; } catch (err) { alert(err.message); } });
  $$("[data-delg]", main).forEach(b => b.onclick = guard(async () => { if (!ask("Slette målet?")) return; await api.deleteGoal(b.dataset.delg); }));
  $$("[data-deli]", main).forEach(b => b.onclick = guard(async () => { if (!ask("Slette dette?")) return; await api.deleteFollowup(b.dataset.deli); }));
  $$("[data-delc]", main).forEach(b => b.onclick = guard(async () => { if (!ask("Slette kommentaren?")) return; await api.deleteComment(b.dataset.delc); }));
  $$(".cform", main).forEach(f => f.onsubmit = guard(() => { const body = f.body.value.trim(); if (!body) throw new Error("Skriv noe først."); return api.addComment({ [f.dataset.k]: f.dataset.id, body }); }));
  $$(".iform", main).forEach(f => f.onsubmit = guard(() => { const v = Object.fromEntries(new FormData(f)); const row = { player_id: pid, kind: f.dataset.kind, session_id: f.dataset.s || v.session_id || null, title: v.title?.trim() || null, body: v.body?.trim() || null };
    if (v.url) row.url = v.url.trim(); if (v.minutes !== undefined && v.minutes !== "") row.minutes = Number(v.minutes); return api.addFollowup(row); }));
  if ($("#gf", main)) $("#gf", main).onsubmit = guard(async e => { const v = Object.fromEntries(new FormData(e.target)); const per = (await api.periods()).find(x => today() >= x.start_date && today() <= x.end_date); await api.addGoal({ ...v, player_id: pid, period_id: per?.id || null }); });
}

/* ---------- ruter ---------- */
let routeGen = 0; // den nyeste visningen vinner, eldre avbrytes stille
async function route(force) {
  const gen = ++routeGen;
  try {
    me = await api.me();
    if (gen !== routeGen) return;
    const [path, arg] = location.hash.replace(/^#\/?/, "").split("/");
    if (!me) { authPage(path === "forste-gang" ? "first" : path === "glemt" ? "forgot" : "login"); return; }
    const r = ["login", "forste-gang", "glemt", ""].includes(path) ? "hjem" : path;
    if (r !== path) history.replaceState(null, "", "#/" + r);
    const coachOnly = ["trener", "spiller"];
    if (coachOnly.includes(r) && !isCoach()) { location.hash = "#/hjem"; return; }
    if (!DEMO && !me.last_seen && r !== "velkommen") { let d = null; try { d = localStorage.getItem("introDone"); } catch (e) {} if (!d) { location.hash = "#/velkommen"; return; } }
    const pages = { velkommen: m => pageIntro(m, arg), begreper: pageConcepts, begrep: m => pageConcept(m, arg), opptreden: pageConduct, "slik-trener-vi": pageMethod, hjem: pageHome, uke: pageWeek, kalender: pageCalendar, mer: pageMore, spillmodell: pageModel, puls: pagePuls, egentrening: pageTraining, foreldre: pageParents, meg: pageMe, logg: m => pageLog(m, arg), trener: pageCoach, spiller: m => pagePlayer(m, arg), utvikling: m => pageDev(m, arg) };
    const tab = { velkommen: "mer", kalender: "uke", begreper: "spillmodell", begrep: "spillmodell", opptreden: "mer", "slik-trener-vi": "mer", spillmodell: "spillmodell", puls: "mer", egentrening: "mer", foreldre: "mer", logg: "meg", spiller: "trener", utvikling: isCoach() ? "trener" : "meg" }[r] || r;
    const main = shell(tab, `<p class="loading">Laster …</p>`);
    await (pages[r] || pageHome)(main);
    if (gen === routeGen) window.scrollTo(0, 0);
  } catch (err) {
    if (gen !== routeGen) return;
    console.error(err); app.innerHTML = `<div class="auth"><div class="msg err">Noe gikk galt: ${esc(err.message)}</div><a href="#/hjem" class="btn">Prøv igjen</a></div>`;
  }
}

api = DEMO ? demoApi() : supaApi();
/* Automatisk oppdatering: laster appen på nytt når en ny versjon er lagt ut. */
const APP_V = "20261230a";
async function checkUpdate() {
  try {
    const t = await fetch("index.html?x=" + Date.now(), { cache: "no-store" }).then(r => r.text());
    const v = (t.match(/app\.js\?v=([\w-]+)/) || [])[1];
    if (v && v !== APP_V && sessionStorage.getItem("upd") !== v) { sessionStorage.setItem("upd", v); location.replace(location.pathname + "?v=" + v + location.hash); }
  } catch (e) { /* offline – prøv igjen senere */ }
}
if (!DEMO) { checkUpdate(); document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); }); }
if (DEMO) api.setRole("trener");
window.addEventListener("hashchange", () => route(true));
route(true);
})();
