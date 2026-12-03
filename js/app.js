/* AdMax Intelligence: tabs, news, tools, Ask Ria. Trends live in js/trends.js. */
(function () {
  "use strict";

  var CFG = window.ADMAX_CONFIG || {};
  var calc = window.AdMaxCalc;
  var NEWS = null;

  var money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return isNaN(d) ? "" : dateFmt.format(d);
  }

  function getJson(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
      return r.json();
    });
  }

  /* ---------- Tabs ---------- */
  var TABS = ["news", "trends", "tools"];

  function setTab(name, updateHash) {
    if (TABS.indexOf(name) === -1) name = "news";
    TABS.forEach(function (t) {
      var btn = $("tab-" + t), panel = $("panel-" + t);
      var active = t === name;
      btn.setAttribute("aria-selected", active ? "true" : "false");
      btn.tabIndex = active ? 0 : -1;
      panel.hidden = !active;
    });
    if (updateHash) history.replaceState(null, "", "#" + name);
    document.dispatchEvent(new CustomEvent("tabchange", { detail: name }));
  }

  function initTabs() {
    var fromQuery = new URLSearchParams(window.location.search).get("tab");
    var fromHash = window.location.hash.replace("#", "");
    setTab(fromQuery || fromHash || "news", false);
    var buttons = document.querySelectorAll("[role=tab]");
    buttons.forEach(function (btn, i, all) {
      btn.addEventListener("click", function () { setTab(btn.getAttribute("data-tab"), true); });
      btn.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        var idx = Array.prototype.indexOf.call(all, btn);
        var next = all[(idx + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length];
        next.focus();
        setTab(next.getAttribute("data-tab"), true);
      });
    });
  }

  /* ---------- Latest news ---------- */
  function openReader(item) {
    var dlg = $("reader");
    $("readerMeta").textContent = item.source + " · Tier " + item.tier + " source · " + fmtDate(item.published);
    $("readerTitle").textContent = item.title;
    $("readerSummary").textContent = item.summary || "No summary was provided by the source.";
    $("readerOpen").setAttribute("href", item.url);
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
  }

  function newsCard(item) {
    var art = el("article", { "class": "news-card" });
    var meta = el("div", { "class": "news-meta" });
    meta.appendChild(el("span", null, item.source));
    meta.appendChild(el("span", { "class": "tier" }, "Tier " + item.tier));
    meta.appendChild(el("span", null, fmtDate(item.published)));
    art.appendChild(meta);

    var h = el("h3");
    var titleBtn = el("button", { type: "button" }, item.title);
    titleBtn.addEventListener("click", function () { openReader(item); });
    h.appendChild(titleBtn);
    art.appendChild(h);

    if (item.summary) art.appendChild(el("p", null, item.summary));

    var actions = el("div", { "class": "news-actions" });
    var read = el("button", { type: "button", "class": "btn primary" }, "Read here");
    read.addEventListener("click", function () { openReader(item); });
    var open = el("a", { "class": "btn", href: item.url, target: "_blank", rel: "noopener" }, "Open source ↗");
    actions.appendChild(read);
    actions.appendChild(open);
    art.appendChild(actions);
    return art;
  }

  function renderNews() {
    var list = $("newsList");
    var query = $("newsSearch").value.trim().toLowerCase();
    var source = $("newsSource").value;
    list.textContent = "";

    var items = (NEWS.items || []).filter(function (it) {
      if (source && it.source !== source) return false;
      if (!query) return true;
      return (it.title + " " + it.summary + " " + it.source).toLowerCase().indexOf(query) !== -1;
    });

    if (!items.length) {
      list.appendChild(el("p", { "class": "status-line" }, NEWS.items && NEWS.items.length ? "No items match your search." : "No ad-tech news loaded yet."));
      return;
    }
    items.forEach(function (it) { list.appendChild(newsCard(it)); });
  }

  function initNews() {
    var sources = {};
    (NEWS.items || []).forEach(function (it) { sources[it.source] = true; });
    var select = $("newsSource");
    Object.keys(sources).sort().forEach(function (name) {
      select.appendChild(el("option", { value: name }, name));
    });

    var status = $("newsStatus");
    if (NEWS.status !== "ok") {
      status.className = "status-line warn";
      status.textContent = NEWS.message || "News status: " + NEWS.status;
    } else {
      status.textContent = (NEWS.items || []).length + " items from the last " + NEWS.window_days + " days.";
    }

    $("newsSearch").addEventListener("input", renderNews);
    $("newsSource").addEventListener("change", renderNews);
    renderNews();
  }

  /* ---------- Tools ---------- */
  function readForm(form) {
    var o = {};
    Array.prototype.forEach.call(form.elements, function (f) { if (f.name) o[f.name] = f.value; });
    return o;
  }

  function showResult(node, ok, main, detail) {
    node.className = "result" + (ok ? "" : " error");
    node.textContent = main;
    if (detail) node.appendChild(el("span", { "class": "detail" }, detail));
  }

  function initTools() {
    document.querySelectorAll("form[data-tool]").forEach(function (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var out = form.parentNode.querySelector(".result");
        var tool = form.getAttribute("data-tool");
        var v = readForm(form);
        var r;
        if (tool === "yield") {
          r = calc.yieldRevenue(v);
          if (!r.ok) return showResult(out, false, r.error);
          showResult(out, true, money.format(r.revenue), "Ad impressions sold: " + Math.round(r.impressions).toLocaleString("en-US") + ". Formula: pageviews × units × fill × CPM ÷ 1,000.");
        } else if (tool === "floor") {
          r = calc.floorUplift(v);
          if (!r.ok) return showResult(out, false, r.error);
          showResult(out, true, money.format(r.projected) + " projected CPM", "Formula: CPM × (1 + uplift).");
        } else if (tool === "convert") {
          r = calc.convertMetrics(v);
          if (!r.ok) return showResult(out, false, r.error);
          showResult(out, true, "CPM " + money.format(r.cpm) + " · CTR " + (isFinite(r.ctr) ? r.ctr.toFixed(3) + "%" : "n/a") + " · CPC " + (isFinite(r.cpc) ? money.format(r.cpc) : "n/a"), "CPM = CPC × CTR × 1,000.");
        } else if (tool === "pacing") {
          r = calc.pacing(v);
          if (!r.ok) return showResult(out, false, r.error);
          var pace = isNaN(r.variancePct) ? "Pacing cannot be measured yet." : (r.variancePct >= 0 ? "Ahead of plan by " : "Behind plan by ") + Math.abs(r.variancePct).toFixed(1) + "%.";
          showResult(out, true, r.daysLeft > 0 ? money.format(r.neededPerDay) + " per day needed" : "Flight is over", "Ideal per day: " + money.format(r.idealPerDay) + ". " + pace);
        }
      });
    });
  }

  /* ---------- Ask Ria ---------- */
  var conversation = [];

  function addMsg(role, text, isError) {
    var log = $("riaLog");
    var m = el("div", { "class": "msg " + role + (isError ? " error" : "") }, text);
    log.appendChild(m);
    m.scrollIntoView({ block: "nearest" });
  }

  function setRiaStatus() {
    var status = $("riaStatus");
    if (!CFG.CHAT_ENDPOINT) {
      status.className = "status-line warn";
      status.textContent = "Ria is not connected yet. Deploy the Ria proxy and set CHAT_ENDPOINT in config.js.";
      $("riaForm").querySelectorAll("input,button").forEach(function (n) { n.disabled = true; });
    } else {
      status.className = "status-line";
      status.textContent = "Ask about programmatic, CTV, identity, measurement, Prebid and pricing.";
    }
  }

  function askRia(question) {
    if (!question || !CFG.CHAT_ENDPOINT) return;
    addMsg("user", question);
    conversation.push({ role: "user", text: question });
    var pending = el("div", { "class": "msg ria" }, "Ria is thinking…");
    $("riaLog").appendChild(pending);

    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 90000);

    fetch(CFG.CHAT_ENDPOINT.replace(/\/$/, "") + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: question, history: conversation.slice(-7, -1) }),
      signal: controller.signal
    }).then(function (r) {
      return r.json().then(function (body) { return { ok: r.ok, body: body }; });
    }).then(function (res) {
      clearTimeout(timer);
      pending.remove();
      if (!res.ok || !res.body.answer) {
        addMsg("ria", (res.body && res.body.error) || "Ria could not answer right now. Try again in a minute.", true);
        return;
      }
      addMsg("ria", res.body.answer);
      conversation.push({ role: "assistant", text: res.body.answer });
    }).catch(function (err) {
      clearTimeout(timer);
      pending.remove();
      addMsg("ria", err && err.name === "AbortError"
        ? "Ria took too long to respond. The service may be waking up. Try again in a minute."
        : "Ria is unreachable right now. Check your connection and try again.", true);
    });
  }

  function setRiaOpen(open) {
    var panel = $("panel-ria");
    panel.hidden = !open;
    $("riaToggle").setAttribute("aria-expanded", open ? "true" : "false");
    $("riaToggle").hidden = open;
    if (open) $("riaInput").focus();
  }

  function initRia() {
    setRiaStatus();
    $("riaToggle").addEventListener("click", function () { setRiaOpen(true); });
    $("riaClose").addEventListener("click", function () { setRiaOpen(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("panel-ria").hidden) setRiaOpen(false);
    });
    $("riaForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = $("riaInput");
      var q = input.value.trim();
      if (!q) return;
      input.value = "";
      askRia(q);
    });
    $("riaChips").querySelectorAll(".chip").forEach(function (chip) {
      chip.addEventListener("click", function () { askRia(chip.textContent.trim()); });
    });
  }

  /* ---------- Reader ---------- */
  function initReader() {
    var dlg = $("reader");
    $("readerClose").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  }

  /* ---------- Boot ---------- */
  function boot() {
    initTabs();
    initReader();
    initTools();
    initRia();

    getJson(CFG.NEWS_URL || "data/news.json").then(function (news) {
      NEWS = news;
      $("updatedLine").textContent = NEWS.generated_at ? "News updated " + fmtDate(NEWS.generated_at) : "News not yet fetched";
      initNews();
    }).catch(function (err) {
      $("updatedLine").textContent = "Data could not be loaded.";
      $("newsStatus").className = "status-line warn";
      $("newsStatus").textContent = "The news file could not be loaded (" + err.message + "). Refresh the page.";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
