/* GTA6 Hub – Videos, Upload-Status, Board, Statistik */
(() => {
  const SUPABASE_URL = "https://wahmjzuzvwxrabthftlm.supabase.co";
  const SUPABASE_KEY = "sb_publishable_AVrqc464y7dsdx6Y6ZaVNw_vlgjisqM";
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const BUCKET = "hub-files";
  const PLAT = { shorts: "YouTube Shorts", tiktok: "TikTok" };
  const COLORS = ["yellow", "pink", "teal", "violet", "orange", "white"];

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = (d) => d ? new Date(d).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const fmtNum = (n) => (n ?? 0).toLocaleString("de-DE");
  const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");

  const state = { user: null, me: null, members: {}, videos: [], uploads: [], board: [], filter: "all", q: "", openId: null, signed: {} };

  function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("show"), 1800); }
  function confirmBox(text, okLabel = "Löschen") {
    return new Promise((res) => {
      const w = document.createElement("div"); w.className = "confirm";
      w.innerHTML = `<div><p>${esc(text)}</p><div class="btns"><button class="btn ghost" data-a="0">Abbrechen</button><button class="btn danger" data-a="1">${esc(okLabel)}</button></div></div>`;
      w.addEventListener("click", (e) => { const a = e.target.dataset.a; if (a !== undefined) { w.remove(); res(a === "1"); } });
      document.body.appendChild(w);
    });
  }
  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); toast(`${label} kopiert ✓`); }
    catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); toast(`${label} kopiert ✓`); }
  }
  const show = (id) => { $$(".screen").forEach((s) => s.classList.add("hidden")); $(id).classList.remove("hidden"); };

  /* ---------- Bilder (Repo-Datei oder Storage) ---------- */
  async function imgUrl(ref) {
    if (!ref) return "";
    if (!ref.startsWith("storage:")) return ref;
    const path = ref.slice(8);
    const c = state.signed[path];
    if (c && c.exp > Date.now()) return c.url;
    const { data } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
    if (!data) return "";
    state.signed[path] = { url: data.signedUrl, exp: Date.now() + 3500e3 };
    return data.signedUrl;
  }
  async function uploadFile(file, folder) {
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${folder}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type });
    if (error) { toast("Upload fehlgeschlagen: " + error.message); return null; }
    return "storage:" + path;
  }
  async function downloadImg(ref, name) {
    const url = await imgUrl(ref); if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { window.open(url, "_blank"); }
  }

  /* ---------- Auth ---------- */
  let signUpMode = false;
  $("#authToggle").onclick = () => {
    signUpMode = !signUpMode;
    $("#authSubmit").textContent = signUpMode ? "Registrieren" : "Einloggen";
    $("#authToggle").textContent = signUpMode ? "Schon einen Account? Einloggen" : "Noch keinen Account? Registrieren";
    $("#authMsg").textContent = "";
  };
  $("#authForm").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#authEmail").value.trim(), password = $("#authPass").value;
    $("#authMsg").textContent = "…";
    const { data, error } = signUpMode ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split("#")[0] } }) : await sb.auth.signInWithPassword({ email, password });
    if (error) { $("#authMsg").textContent = error.message === "Invalid login credentials" ? "E-Mail oder Passwort falsch." : error.message; return; }
    if (signUpMode && !data.session) { $("#authMsg").textContent = "Fast fertig: Bestätige den Link in deiner E-Mail und logge dich dann ein."; return; }
    $("#authMsg").textContent = "";
  };
  $("#logout").onclick = $("#joinLogout").onclick = () => sb.auth.signOut();
  $("#joinForm").onsubmit = async (e) => {
    e.preventDefault();
    const { data, error } = await sb.rpc("hub_join", { code: $("#joinCode").value.trim(), name: $("#joinName").value.trim() });
    if (error || !data) { $("#joinMsg").textContent = "Code stimmt nicht."; return; }
    boot();
  };

  sb.auth.onAuthStateChange((_ev, session) => {
    const uid = session?.user?.id || null;
    if (uid === state.user?.id) return;
    state.user = session?.user || null;
    boot();
  });

  async function boot() {
    if (!state.user) { show("#auth"); return; }
    const { data } = await sb.from("hub_members").select("user_id,display_name").eq("user_id", state.user.id).maybeSingle();
    if (!data) { show("#join"); return; }
    state.me = data;
    $("#meName").textContent = data.display_name;
    show("#main");
    await loadAll();
    subscribe();
    route();
  }

  /* ---------- Daten ---------- */
  async function loadAll() {
    const [m, v, u, b] = await Promise.all([
      sb.from("hub_members").select("user_id,display_name"),
      sb.from("hub_videos").select("*").order("nr", { ascending: false, nullsFirst: true }).order("created_at", { ascending: false }),
      sb.from("hub_uploads").select("*"),
      sb.from("hub_board").select("*"),
    ]);
    state.members = Object.fromEntries((m.data || []).map((x) => [x.user_id, x.display_name]));
    state.videos = v.data || []; state.uploads = u.data || []; state.board = b.data || [];
    renderGrid(); renderStats(); renderBoard();
    if (state.openId) openVideo(state.openId, true);
  }
  let subbed = false, reloadT;
  function subscribe() {
    if (subbed) return; subbed = true;
    const later = () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 400); };
    sb.channel("hub").on("postgres_changes", { event: "*", schema: "public", table: "hub_videos" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "hub_uploads" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "hub_board" }, (p) => {
        if (dragging) return;
        const row = p.new && p.new.id ? p.new : null;
        if (p.eventType === "DELETE") state.board = state.board.filter((x) => x.id !== p.old.id);
        else if (row) { const i = state.board.findIndex((x) => x.id === row.id); if (i >= 0) state.board[i] = row; else state.board.push(row); }
        renderBoard();
      }).subscribe();
  }
  const upOf = (vid, p) => state.uploads.find((u) => u.video_id === vid && u.platform === p);
  const who = (id) => state.members[id] || "Jemand";

  /* ---------- Tabs ---------- */
  $("#tabs").onclick = (e) => { const t = e.target.dataset.tab; if (t) location.hash = t; };
  function route() {
    const t = ["videos", "board", "stats"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "videos";
    $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    $$(".tab").forEach((el) => el.classList.toggle("hidden", el.id !== "tab-" + t));
  }
  window.addEventListener("hashchange", route);

  /* ---------- Video-Raster ---------- */
  $("#filters").onclick = (e) => { const f = e.target.dataset.f; if (!f) return; state.filter = f; $$("#filters button").forEach((b) => b.classList.toggle("on", b.dataset.f === f)); renderGrid(); };
  $("#search").oninput = (e) => { state.q = e.target.value.toLowerCase(); renderGrid(); };

  function renderGrid() {
    const all = state.videos;
    const list = all.filter((v) => {
      const s = !!upOf(v.id, "shorts"), t = !!upOf(v.id, "tiktok");
      if (state.filter === "open" && s && t) return false;
      if (state.filter === "shorts" && s) return false;
      if (state.filter === "tiktok" && t) return false;
      if (state.filter === "done" && !(s && t)) return false;
      if (state.q && !(`${v.nr} ${v.title} ${v.description} ${v.hashtags}`.toLowerCase().includes(state.q))) return false;
      return true;
    });
    const done = all.filter((v) => upOf(v.id, "shorts") && upOf(v.id, "tiktok")).length;
    $("#counts").textContent = `${all.length} Videos · ${done} überall hochgeladen · ${all.length - done} offen`;
    const grid = $("#grid");
    if (!list.length) { grid.innerHTML = `<div class="empty">Keine Videos in diesem Filter.</div>`; return; }
    grid.innerHTML = list.map((v) => {
      const pill = (p, lab) => { const u = upOf(v.id, p); return `<span class="pill ${u ? "done" : ""}">${u ? "✓" : "○"} ${lab}${u ? " · " + esc(who(u.uploaded_by)) : ""}</span>`; };
      return `<article class="card" data-id="${esc(v.id)}"><div class="thumb" data-img="${esc(v.thumb_url || "")}">${v.thumb_url ? "" : "Kein Thumbnail"}${v.nr != null ? `<span class="nr">#${esc(String(v.nr).padStart(2, "0"))}</span>` : ""}</div><div class="body"><h4>${esc(v.title || "Ohne Titel")}</h4><div class="pills">${pill("shorts", "Shorts")}${pill("tiktok", "TikTok")}</div></div></article>`;
    }).join("");
    $$(".thumb[data-img]", grid).forEach(async (el) => { const u = await imgUrl(el.dataset.img); if (u) el.style.backgroundImage = `url("${u}")`; });
  }
  $("#grid").onclick = (e) => { const c = e.target.closest(".card"); if (c) openVideo(c.dataset.id); };

  /* ---------- Video-Detail ---------- */
  const modal = $("#modal"), mc = $("#modalCard");
  function closeModal() { modal.classList.add("hidden"); state.openId = null; }
  modal.onclick = (e) => { if (e.target === modal) closeModal(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal(); });

  async function openVideo(id, refresh) {
    const v = state.videos.find((x) => x.id === id); if (!v) { closeModal(); return; }
    if (refresh && mc.querySelector(".editing, :focus")) return;
    state.openId = id;
    const full = [v.description, v.hashtags].filter(Boolean).join("\n\n");
    const tik = [v.title, v.description, v.hashtags].filter(Boolean).join("\n\n");
    const plat = (p) => {
      const u = upOf(v.id, p);
      return `<div class="plat ${u ? "done" : ""}" data-p="${p}"><h4>${u ? "✅" : "⏳"} ${PLAT[p]}</h4>
        ${u ? `<div class="who">Hochgeladen von ${esc(who(u.uploaded_by))} · ${esc(fmtDate(u.uploaded_at))}</div>
        <label>Link zum Post<input data-k="url" value="${esc(u.url || "")}" placeholder="https://…"></label>
        <div class="row"><label>Views<input data-k="views" type="number" min="0" value="${u.views ?? ""}"></label><label>Likes<input data-k="likes" type="number" min="0" value="${u.likes ?? ""}"></label></div>
        <div class="row"><button class="btn sm yel" data-a="saveUp">Speichern</button><button class="btn sm ghost" data-a="undoUp">Rückgängig</button></div>`
        : `<p class="muted small">Noch nicht hochgeladen.</p><button class="btn ok wide" data-a="markUp">Als hochgeladen markieren</button>`}</div>`;
    };
    mc.innerHTML = `
      <div class="mhead"><span class="nr" style="position:static">#${esc(String(v.nr ?? "–").padStart(2, "0"))}</span><h2>Video</h2><button class="btn ghost sm" data-a="edit">Bearbeiten</button><button class="btn sm" data-a="close">Schließen ✕</button></div>
      <div class="detail">
        <div class="left">
          <div class="thumb" id="dThumb">${v.thumb_url ? "" : "Kein Thumbnail"}</div>
          <div class="actions">
            ${v.thumb_url ? `<button class="btn yel" data-a="dlThumb">⬇ Thumbnail herunterladen</button>` : ""}
            ${safeUrl(v.video_url) ? `<a class="btn primary" href="${esc(safeUrl(v.video_url))}" target="_blank" rel="noopener">▶ Video öffnen / laden</a>` : `<span class="muted small">Kein Video-Link hinterlegt.</span>`}
            ${safeUrl(v.video_url_nomusic) ? `<a class="btn" href="${esc(safeUrl(v.video_url_nomusic))}" target="_blank" rel="noopener">Version ohne Musik</a>` : ""}
          </div>
        </div>
        <div>
          <div class="copyrow">
            <button class="btn primary" data-a="cpTik">TikTok-Caption kopieren</button>
            <button class="btn" data-a="cpFull">Beschreibung + Hashtags</button>
          </div>
          <div class="field"><div class="fh"><b>Titel</b><button class="btn sm" data-a="cpTitle">Kopieren</button></div><div class="val">${esc(v.title)}</div></div>
          <div class="field"><div class="fh"><b>Beschreibung</b><button class="btn sm" data-a="cpDesc">Kopieren</button></div><div class="val">${esc(v.description)}</div></div>
          <div class="field"><div class="fh"><b>Hashtags</b><button class="btn sm" data-a="cpTags">Kopieren</button></div><div class="val">${esc(v.hashtags)}</div></div>
          ${v.notes ? `<div class="field"><div class="fh"><b>Notizen</b></div><div class="val">${esc(v.notes)}</div></div>` : ""}
          <div class="sect">Upload-Status</div>
          <div class="platforms">${plat("shorts")}${plat("tiktok")}</div>
        </div>
      </div>`;
    modal.classList.remove("hidden");
    const u = await imgUrl(v.thumb_url); if (u) $("#dThumb").style.backgroundImage = `url("${u}")`;
    mc.onclick = async (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
      const p = e.target.closest(".plat")?.dataset.p;
      if (a === "close") closeModal();
      if (a === "cpTitle") copy(v.title, "Titel");
      if (a === "cpDesc") copy(v.description, "Beschreibung");
      if (a === "cpTags") copy(v.hashtags, "Hashtags");
      if (a === "cpFull") copy(full, "Beschreibung + Hashtags");
      if (a === "cpTik") copy(tik, "TikTok-Caption");
      if (a === "dlThumb") downloadImg(v.thumb_url, `${String(v.nr ?? "video").padStart(2, "0")}_Thumbnail.jpg`);
      if (a === "edit") editVideo(v);
      if (a === "markUp") {
        const { error } = await sb.from("hub_uploads").insert({ video_id: v.id, platform: p, uploaded_by: state.user.id });
        if (error) toast(error.code === "23505" ? "Wurde gerade schon markiert" : error.message); else toast(`${PLAT[p]} ✓`);
        await loadAll();
      }
      if (a === "undoUp") {
        if (!(await confirmBox(`Markierung für ${PLAT[p]} entfernen?`, "Entfernen"))) return;
        await sb.from("hub_uploads").delete().eq("video_id", v.id).eq("platform", p); await loadAll();
      }
      if (a === "saveUp") {
        const box = e.target.closest(".plat"); const val = (k) => $(`[data-k=${k}]`, box).value.trim();
        const num = (k) => (val(k) === "" ? null : Math.max(0, parseInt(val(k), 10) || 0));
        const { error } = await sb.from("hub_uploads").update({ url: val("url") || null, views: num("views"), likes: num("likes"), views_updated_at: new Date().toISOString() }).eq("video_id", v.id).eq("platform", p);
        toast(error ? error.message : "Gespeichert ✓"); await loadAll();
      }
    };
  }

  function editVideo(v) {
    const isNew = !v;
    v = v || { nr: (Math.max(0, ...state.videos.map((x) => x.nr || 0)) + 1), title: "", description: "", hashtags: "#gta6 #gtavi #gta6tipps #gta6deutsch #gaming #fyp", video_url: "", video_url_nomusic: "", notes: "", thumb_url: null };
    let thumbRef = v.thumb_url;
    mc.innerHTML = `
      <div class="mhead editing"><h2>${isNew ? "Neues Video" : "Video bearbeiten"}</h2><button class="btn sm" data-a="cancel">Abbrechen</button></div>
      <form id="vf">
        <div class="detail">
          <div class="left"><div class="thumb" id="eThumb">${thumbRef ? "" : "Kein Thumbnail"}</div>
            <label class="btn wide" style="margin-top:10px">Thumbnail wählen<input id="eFile" type="file" accept="image/*" hidden></label></div>
          <div>
            <label>Nummer<input name="nr" type="number" value="${esc(v.nr ?? "")}"></label>
            <label>Titel<input name="title" required value="${esc(v.title)}"></label>
            <label>Beschreibung<textarea name="description" rows="8">${esc(v.description)}</textarea></label>
            <label>Hashtags<input name="hashtags" value="${esc(v.hashtags)}"></label>
            <label>Video-Link (Google Drive o. ä.)<input name="video_url" type="url" placeholder="https://drive.google.com/…" value="${esc(v.video_url || "")}"></label>
            <label>Link Version ohne Musik (optional)<input name="video_url_nomusic" type="url" value="${esc(v.video_url_nomusic || "")}"></label>
            <label>Notizen<textarea name="notes" rows="3">${esc(v.notes || "")}</textarea></label>
            <div class="copyrow"><button class="btn primary" type="submit">Speichern</button>${isNew ? "" : `<button class="btn danger" type="button" data-a="del">Video löschen</button>`}</div>
          </div>
        </div>
      </form>`;
    const setPrev = async () => { const u = await imgUrl(thumbRef); const el = $("#eThumb"); if (u) { el.style.backgroundImage = `url("${u}")`; el.textContent = ""; } };
    setPrev();
    $("#eFile").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; toast("Lade hoch…"); const r = await uploadFile(f, "thumbs"); if (r) { thumbRef = r; setPrev(); toast("Thumbnail hochgeladen ✓"); } };
    mc.onclick = async (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "cancel") isNew ? closeModal() : openVideo(v.id);
      if (a === "del" && await confirmBox("Video wirklich löschen? Upload-Status und Views gehen auch verloren.")) { await sb.from("hub_videos").delete().eq("id", v.id); closeModal(); await loadAll(); }
    };
    $("#vf").onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const row = { nr: f.nr === "" ? null : parseInt(f.nr, 10), title: f.title.trim(), description: f.description.trim(), hashtags: f.hashtags.trim(), video_url: f.video_url.trim() || null, video_url_nomusic: f.video_url_nomusic.trim() || null, notes: f.notes.trim(), thumb_url: thumbRef, updated_at: new Date().toISOString() };
      const res = isNew ? await sb.from("hub_videos").insert(row).select().single() : await sb.from("hub_videos").update(row).eq("id", v.id).select().single();
      if (res.error) { toast(res.error.message); return; }
      toast("Gespeichert ✓"); await loadAll(); openVideo(res.data.id);
    };
    modal.classList.remove("hidden");
  }
  $("#newVideo").onclick = () => editVideo(null);

  /* ---------- Board ---------- */
  const board = $("#board"), wrap = $("#boardWrap");
  let dragging = false;
  async function addItem(kind, extra = {}) {
    const x = wrap.scrollLeft + 60 + Math.random() * 120, y = wrap.scrollTop + 60 + Math.random() * 80;
    const { data, error } = await sb.from("hub_board").insert({ kind, x, y, color: "yellow", created_by: state.user.id, ...extra }).select().single();
    if (error) { toast(error.message); return; }
    state.board.push(data); renderBoard();
    setTimeout(() => $(`.item[data-id="${data.id}"] textarea`)?.focus(), 50);
  }
  $("#addNote").onclick = () => addItem("note");
  $("#addLink").onclick = () => addItem("link", { text: "", url: "", color: "teal" });
  $("#addImg").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; toast("Lade Bild hoch…"); const r = await uploadFile(f, "board"); e.target.value = ""; if (r) addItem("image", { url: r, color: "white", w: 260 }); };
  board.addEventListener("dblclick", async (e) => {
    if (e.target !== board) return;
    const r = board.getBoundingClientRect();
    const { data } = await sb.from("hub_board").insert({ kind: "note", x: e.clientX - r.left - 20, y: e.clientY - r.top - 20, color: "yellow", created_by: state.user.id }).select().single();
    if (data) { state.board.push(data); renderBoard(); setTimeout(() => $(`.item[data-id="${data.id}"] textarea`)?.focus(), 50); }
  });

  function renderBoard() {
    if (dragging) return;
    const focused = document.activeElement?.closest?.(".item")?.dataset.id;
    const keep = focused ? { id: focused, val: document.activeElement.value, sel: document.activeElement.selectionStart } : null;
    if (!state.board.length) { board.innerHTML = `<div class="empty" style="position:absolute;left:40px;top:40px;width:360px">Leeres Board. Klick auf „+ Notiz“ oder doppelklicke irgendwo.</div>`; return; }
    board.innerHTML = state.board.map((it) => {
      let inner = "";
      if (it.kind === "note") inner = `<textarea data-k="text" placeholder="Idee, To-do, Hook…">${esc(it.text)}</textarea>`;
      if (it.kind === "link") inner = `<input data-k="url" placeholder="https://… (z. B. TikTok-Referenz)" value="${esc(it.url || "")}" style="background:rgba(255,255,255,.5);color:#1a1030;margin-bottom:6px">
        ${safeUrl(it.url) ? `<a href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener">${esc(it.url.replace(/^https:\/\/(www\.)?/, "").slice(0, 60))} ↗</a>` : ""}
        <textarea data-k="text" placeholder="Notiz zum Link…">${esc(it.text)}</textarea>`;
      if (it.kind === "image") inner = `<img data-img="${esc(it.url || "")}" alt=""><textarea data-k="text" placeholder="Beschriftung…" style="min-height:30px;margin-top:6px">${esc(it.text)}</textarea>`;
      const by = it.created_by ? `<span style="font-size:11px;opacity:.6">${esc(who(it.created_by))}</span>` : "";
      return `<div class="item c-${COLORS.includes(it.color) ? it.color : "yellow"}" data-id="${esc(it.id)}" style="left:${+it.x || 0}px;top:${+it.y || 0}px;width:${+it.w || 220}px">
        <div class="bar"><div class="grip" title="Ziehen"></div>${by}<button class="dot c-${esc(nextColor(it.color))}" data-a="color" title="Farbe"></button><button class="x" data-a="del" title="Löschen">✕</button></div>${inner}</div>`;
    }).join("");
    $$("img[data-img]", board).forEach(async (im) => { const u = await imgUrl(im.dataset.img); if (u) im.src = u; });
    if (keep) { const t = $(`.item[data-id="${keep.id}"] textarea`); if (t) { t.value = keep.val; t.focus(); try { t.setSelectionRange(keep.sel, keep.sel); } catch {} } }
  }
  const nextColor = (c) => COLORS[(COLORS.indexOf(c) + 1) % COLORS.length];
  const saveT = {};
  board.addEventListener("input", (e) => {
    const el = e.target, id = el.closest(".item")?.dataset.id, k = el.dataset.k; if (!id || !k) return;
    const it = state.board.find((x) => x.id === id); if (it) it[k] = el.value;
    clearTimeout(saveT[id + k]); saveT[id + k] = setTimeout(() => sb.from("hub_board").update({ [k]: el.value, updated_at: new Date().toISOString() }).eq("id", id), 500);
  });
  board.addEventListener("change", (e) => { if (e.target.dataset.k === "url") renderBoard(); });
  board.addEventListener("click", async (e) => {
    const a = e.target.dataset.a, id = e.target.closest(".item")?.dataset.id; if (!a || !id) return;
    const it = state.board.find((x) => x.id === id);
    if (a === "color") { it.color = nextColor(it.color); renderBoard(); await sb.from("hub_board").update({ color: it.color }).eq("id", id); }
    if (a === "del" && await confirmBox("Karte löschen?")) {
      state.board = state.board.filter((x) => x.id !== id); renderBoard();
      await sb.from("hub_board").delete().eq("id", id);
      if (it.kind === "image" && it.url?.startsWith("storage:")) sb.storage.from(BUCKET).remove([it.url.slice(8)]);
    }
  });
  board.addEventListener("pointerdown", (e) => {
    const bar = e.target.closest(".bar"); if (!bar || e.target.closest("button")) return;
    const el = bar.closest(".item"), id = el.dataset.id, it = state.board.find((x) => x.id === id);
    const sx = e.clientX, sy = e.clientY, ox = +it.x, oy = +it.y; dragging = true; el.style.zIndex = 10; bar.setPointerCapture(e.pointerId);
    const move = (ev) => { it.x = Math.max(0, ox + ev.clientX - sx); it.y = Math.max(0, oy + ev.clientY - sy); el.style.left = it.x + "px"; el.style.top = it.y + "px"; };
    const up = async () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); dragging = false; el.style.zIndex = ""; await sb.from("hub_board").update({ x: it.x, y: it.y }).eq("id", id); };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up);
  });

  /* ---------- Statistik ---------- */
  function renderStats() {
    const ups = state.uploads, vids = state.videos;
    const tot = (p) => ups.filter((u) => !p || u.platform === p).reduce((s, u) => s + (u.views || 0), 0);
    const byVid = vids.map((v) => ({ v, s: upOf(v.id, "shorts")?.views || 0, t: upOf(v.id, "tiktok")?.views || 0 })).map((x) => ({ ...x, sum: x.s + x.t })).sort((a, b) => b.sum - a.sum);
    const withViews = byVid.filter((x) => x.sum > 0);
    const avg = withViews.length ? Math.round(withViews.reduce((s, x) => s + x.sum, 0) / withViews.length) : 0;
    $("#kpis").innerHTML = [
      [fmtNum(tot()), "Views gesamt (eingetragen)"], [fmtNum(tot("shorts")), "Views Shorts"], [fmtNum(tot("tiktok")), "Views TikTok"],
      [fmtNum(avg), "Ø Views pro Video"], [`${ups.length}/${vids.length * 2}`, "Uploads erledigt"],
    ].map(([b, s]) => `<div class="kpi"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
    const max = withViews[0]?.sum || 1;
    $("#topList").innerHTML = withViews.length ? withViews.slice(0, 10).map((x) => `<div class="barrow"><span class="t">#${esc(String(x.v.nr ?? "").padStart(2, "0"))} ${esc(x.v.title)}</span><div class="track"><div class="fill" style="width:${(x.sum / max * 100).toFixed(1)}%"></div></div><span class="n">${esc(fmtNum(x.sum))}</span></div>`).join("")
      : `<div class="empty">Noch keine Views eingetragen. Öffne ein Video → Upload-Status → Views eintragen.</div>`;
    const rows = ups.map((u) => ({ u, v: vids.find((x) => x.id === u.video_id) })).filter((x) => x.v).sort((a, b) => new Date(b.u.uploaded_at) - new Date(a.u.uploaded_at));
    $("#statTable").innerHTML = `<thead><tr><th>Video</th><th>Plattform</th><th>Von</th><th>Hochgeladen</th><th class="num">Views</th><th class="num">Likes</th></tr></thead><tbody>${
      rows.map(({ u, v }) => `<tr><td>#${esc(String(v.nr ?? "").padStart(2, "0"))} ${esc(v.title.slice(0, 48))}</td><td>${esc(PLAT[u.platform])}</td><td>${esc(who(u.uploaded_by))}</td><td>${esc(fmtDate(u.uploaded_at))}</td><td class="num">${u.views == null ? "–" : esc(fmtNum(u.views))}</td><td class="num">${u.likes == null ? "–" : esc(fmtNum(u.likes))}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Noch keine Uploads markiert.</td></tr>`}</tbody>`;
  }
})();
