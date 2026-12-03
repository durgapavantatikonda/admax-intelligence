/* AdMax Intelligence: front-end logic. No framework, no build step. */
(function () {
  "use strict";

  var CFG = window.ADMAX_CONFIG || {};
  var calc = window.AdMaxCalc;
  var NEWS = null;
  var TRENDS = null;
  var charts = {};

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
  var TABS = ["news", "trends", "tools", "ria"];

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
    if (name === "trends") renderCharts();
  }

  function initTabs() {
    var fromQuery = new URLSearchParams(window.location.search).get("tab");
    var fromHash = window.location.hash.replace("#", "");
    setTab(fromQuery || fromHash || "news", false);
    document.querySelectorAll("[role=tab]").forEach(function (btn, i, all) {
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

  /* ---------- Industry trends ---------- */
  var PERIOD_START = {
    "Q1 2026": "2026-01", "April 2026": "2026-04", "June 2026": "2026-06", "Q2 2026": "2026-04",
    "Q3 2026": "2026-07", "Q4 2026": "2026-10"
  };

  function sortedPeriods(keys) {
    return keys.slice().sort(function (a, b) {
      var pa = PERIOD_START[a] || "9999", pb = PERIOD_START[b] || "9999";
      if (pa !== pb) return pa < pb ? -1 : 1;
      return a < b ? -1 : 1;
    });
  }

  function periodsFor(seriesList) {
    var set = {};
    seriesList.forEach(function (s) { Object.keys(s.points).forEach(function (k) { set[k] = true; }); });
    return sortedPeriods(Object.keys(set));
  }

  function statusText(s) {
    if (s.status === "verified") return "Verified";
    if (s.status === "needs_check") return "Needs a check against the original report";
    return "Status unknown";
  }

  function makeChart(id, config) {
    if (charts[id]) charts[id].destroy();
    var canvas = $(id);
    if (!window.Chart || !canvas) return;
    charts[id] = new Chart(canvas, config);
  }

  function renderCharts() {
    if (!TRENDS || !window.Chart) return;

    var ctv = TRENDS.cpm_series.filter(function (s) { return s.id === "ctv_buyer"; })[0];
    var pubSeries = TRENDS.cpm_series.filter(function (s) { return s.id !== "ctv_buyer"; });

    // CTV buyer side: line, gaps stay gaps
    var ctvLabels = periodsFor([ctv]);
    makeChart("ctvChart", {
      type: "line",
      data: {
        labels: ctvLabels,
        datasets: [{
          label: "CTV buyer side (CPM)",
          data: ctvLabels.map(function (p) { return ctv.points[p] === undefined ? null : ctv.points[p]; }),
          borderColor: "#0b5cad", backgroundColor: "#0b5cad", spanGaps: false, tension: 0.2, pointRadius: 5
        }]
      },
      options: chartOptions("CPM ($)", true)
    });
    $("ctvNote").textContent = "Q1 and Q4 have no verified figure yet.";
    $("ctvSource").textContent = "Source: " + ctv.source + " · Published " + ctv.published + " · " + statusText(ctv);

    // Publisher side: bars per period, one dataset per series
    var pubLabels = periodsFor(pubSeries);
    var colours = ["#2e8b57", "#c27c0e", "#7a4fb0"];
    makeChart("pubChart", {
      type: "bar",
      data: {
        labels: pubLabels,
        datasets: pubSeries.map(function (s, i) {
          return {
            label: s.channel + " (publisher side)",
            data: pubLabels.map(function (p) { return s.points[p] === undefined ? null : s.points[p]; }),
            backgroundColor: colours[i % colours.length]
          };
        })
      },
      options: chartOptions("CPM ($)", true)
    });
    $("pubNote").textContent = "Only one month has a verified figure for each channel. Each bar is a single published value.";
    $("pubSource").textContent = "Sources: " + pubSeries.map(function (s) { return s.source + " (" + statusText(s) + ")"; }).join("; ");

    // TTD revenue
    var ttd = TRENDS.revenue_series[0];
    var ttdLabels = periodsFor([ttd]);
    makeChart("ttdChart", {
      type: "bar",
      data: {
        labels: ttdLabels,
        datasets: [{
          label: "Revenue (USD millions)",
          data: ttdLabels.map(function (p) { return ttd.points[p] === undefined ? null : ttd.points[p]; }),
          backgroundColor: "#0b5cad"
        }]
      },
      options: chartOptions("USD millions", false)
    });
    $("ttdSource").textContent = "Source: " + ttd.source + " · " + statusText(ttd);

    // Display change: text, no level
    var box = $("changeBox");
    box.textContent = "";
    TRENDS.change_only.forEach(function (c) {
      box.appendChild(el("p", { "class": "result" }, (c.change_pct > 0 ? "+" : "") + c.change_pct.toFixed(1) + "% CPM change"));
      box.appendChild(el("p", { "class": "chart-note" }, c.period + ", compared with the same period in 2025."));
    });
    $("changeSource").textContent = "Source: " + TRENDS.change_only.map(function (c) { return c.source; }).join("; ");

    renderGaps();
  }

  function chartOptions(axisTitle, beginAtZero) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom" } },
      scales: {
        y: { beginAtZero: beginAtZero, title: { display: true, text: axisTitle } },
        x: { grid: { display: false } }
      }
    };
  }

  function renderGaps() {
    var gaps = $("gapList");
    gaps.textContent = "";
    TRENDS.gaps.forEach(function (g) { gaps.appendChild(el("li", null, g)); });
  }

  function renderTrendSources() {
    var list = $("trendSources");
    list.textContent = "";
    var seen = {};
    function add(name, url, date) {
      if (!name || seen[name]) return;
      seen[name] = true;
      var li = el("li");
      if (url) li.appendChild(el("a", { href: url, target: "_blank", rel: "noopener" }, name));
      else li.appendChild(document.createTextNode(name));
      if (date) li.appendChild(document.createTextNode(" · " + date));
      list.appendChild(li);
    }
    TRENDS.cpm_series.forEach(function (s) { add(s.source, s.source_url, s.published); });
    TRENDS.revenue_series.forEach(function (s) { add(s.source, s.source_url, ""); });
    TRENDS.change_only.forEach(function (s) { add(s.source, s.source_url, s.period); });
    if (!list.children.length) list.appendChild(el("li", null, "No sources listed yet."));
  }

  function trendRows() {
    var rows = [["series", "channel", "side", "period", "value", "unit", "source", "published", "status"]];
    TRENDS.cpm_series.forEach(function (s) {
      Object.keys(s.points).forEach(function (p) {
        if (s.points[p] === null) return;
        rows.push([s.id, s.channel, s.side, p, s.points[p], "CPM ($)", s.source, s.published, s.status]);
      });
    });
    TRENDS.revenue_series.forEach(function (s) {
      Object.keys(s.points).forEach(function (p) {
        if (s.points[p] === null) return;
        rows.push([s.id, s.company, "Revenue", p, s.points[p], s.unit, s.source, "", s.status]);
      });
    });
    TRENDS.change_only.forEach(function (c) {
      rows.push([c.id, c.channel, "CPM change", c.period, c.change_pct, "% change vs 2025", c.source, "", c.status]);
    });
    return rows;
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }

  function initTrendButtons() {
    $("dlCsv").addEventListener("click", function () {
      var csv = trendRows().map(function (r) {
        return r.map(function (c) {
          var s = String(c === null || c === undefined ? "" : c);
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }).join(",");
      }).join("\n");
      download("admax-trends.csv", csv, "text/csv");
    });
    $("dlJson").addEventListener("click", function () {
      download("admax-trends.json", JSON.stringify(TRENDS, null, 2), "application/json");
    });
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
          showResult(out, true, money.format(r.projected) + " projected CPM", "Formula: CPM × (1 + uplift). Check that the uplift does not reduce fill.");
        } else if (tool === "convert") {
          r = calc.convertMetrics(v);
          if (!r.ok) return showResult(out, false, r.error);
          showResult(out, true, "CPM " + money.format(r.cpm) + " · CTR " + (isFinite(r.ctr) ? r.ctr.toFixed(3) + "%" : "n/a") + " · CPC " + (isFinite(r.cpc) ? money.format(r.cpc) : "n/a"), "CPM = CPC × CTR × 1,000.");
        } else if (tool === "pacing") {
          r = calc.pacing(v);
          if (!r.ok) return showResult(out, false, r.error);
          var pace = isNaN(r.variancePct) ? "Pacing is not yet measurable (no spend expected yet)." : (r.variancePct >= 0 ? "Ahead of plan by " : "Behind plan by ") + Math.abs(r.variancePct).toFixed(1) + "%.";
          showResult(out, true, r.daysLeft > 0 ? money.format(r.neededPerDay) + " per day needed" : "Flight is over", "Ideal per day: " + money.format(r.idealPerDay) + ". " + pace);
        }
      });
    });
  }

  /* ---------- Ask Ria ---------- */
  var history_ = [];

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
    history_.push({ role: "user", text: question });
    var pending = el("div", { "class": "msg ria" }, "Ria is thinking…");
    $("riaLog").appendChild(pending);

    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 90000);

    fetch(CFG.CHAT_ENDPOINT.replace(/\/$/, "") + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: question, history: history_.slice(-6, -1) }),
      signal: controller.signal
    }).then(function (r) {
      return r.json().then(function (body) { return { ok: r.ok, body: body }; });
    }).then(function (res) {
      clearTimeout(timer);
      pending.remove();
      if (!res.ok || !res.body.answer) {
        var msg = (res.body && res.body.error) || "Ria could not answer right now. Try again in a minute.";
        addMsg("ria", msg, true);
        return;
      }
      addMsg("ria", res.body.answer);
      history_.push({ role: "assistant", text: res.body.answer });
    }).catch(function (err) {
      clearTimeout(timer);
      pending.remove();
      var text = err && err.name === "AbortError"
        ? "Ria took too long to respond. The service may be waking up. Try again in a minute."
        : "Ria is unreachable right now. Check your connection and try again.";
      addMsg("ria", text, true);
    });
  }

  function initRia() {
    setRiaStatus();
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

  /* ---------- Boot ---------- */
  function initReader() {
    var dlg = $("reader");
    $("readerClose").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  }

  function boot() {
    initTabs();
    initReader();
    initTools();
    initRia();
    initTrendButtons();

    Promise.all([getJson(CFG.NEWS_URL), getJson(CFG.TRENDS_URL)]).then(function (res) {
      NEWS = res[0];
      TRENDS = res[1];
      var gen = NEWS.generated_at ? "News updated " + fmtDate(NEWS.generated_at) : "News not yet fetched";
      $("updatedLine").textContent = gen + " · Trends as of " + fmtDate(TRENDS.as_of);
      initNews();
      renderTrendSources();
      if (!$("panel-trends").hidden) renderCharts();
    }).catch(function (err) {
      $("updatedLine").textContent = "Data could not be loaded.";
      $("newsStatus").className = "status-line warn";
      $("newsStatus").textContent = "The data files could not be loaded (" + err.message + "). Refresh the page.";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
