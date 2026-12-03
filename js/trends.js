/* Industry trends tab. Reads data/trends.json and draws the grid, the chart and the lists. */
(function () {
  "use strict";

  var CFG = window.ADMAX_CONFIG || {};
  var DATA = null;
  var chart = null;
  var rendered = false;

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function money(v) { return "$" + Number(v).toFixed(2); }

  function forecastFor(row) {
    if (!row.forecast) return null;
    var f = row.forecast;
    var base = row.cells[f.base_quarter];
    if (!base || base.value === undefined || base.value === null) {
      return { text: "No base figure yet", note: "Needs a verified " + f.base_quarter + " value" };
    }
    if (f.lift_pct === null || f.lift_pct === undefined) {
      return { text: "Needs a seasonal lift", note: "Base " + money(base.value) + " from " + f.base_quarter };
    }
    var value = base.value * (1 + f.lift_pct / 100);
    return { value: value, note: "Forecast: " + f.base_quarter + " × (1 + " + f.lift_pct + "%)" };
  }

  function cellContent(cell, isForecast) {
    var td = el("td", isForecast ? "forecast" : "");
    if (!cell) {
      td.appendChild(el("span", "empty", "No verified figure"));
      return td;
    }
    if (cell.value !== undefined && cell.value !== null) {
      td.appendChild(el("span", "value", money(cell.value)));
    } else if (cell.text) {
      td.appendChild(el("span", "value", cell.text));
    } else {
      td.appendChild(el("span", "empty", cell.text === "" ? "" : "No verified figure"));
    }
    if (cell.note) td.appendChild(el("span", "note", cell.note));
    return td;
  }

  function forecastCell(row) {
    var f = forecastFor(row);
    var td = el("td", "forecast");
    if (!f) {
      td.appendChild(el("span", "empty", "—"));
      return td;
    }
    if (f.value !== undefined) td.appendChild(el("span", "value", money(f.value)));
    else td.appendChild(el("span", "empty", f.text));
    td.appendChild(el("span", "note", f.note));
    return td;
  }

  function renderTable() {
    var table = $("trendTable");
    table.textContent = "";

    var thead = el("thead");
    var hr = el("tr");
    ["Channel", "Who this price is for"].concat(DATA.periods.slice(0, 3)).concat([DATA.periods[3] + " (forecast)"]).forEach(function (h) {
      hr.appendChild(el("th", null, h));
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el("tbody");
    DATA.rows.forEach(function (row) {
      var tr = el("tr");
      tr.appendChild(el("th", "channel", row.channel));
      tr.appendChild(el("td", "side", row.side));
      DATA.periods.slice(0, 3).forEach(function (p) {
        tr.appendChild(cellContent(row.cells[p], false));
      });
      tr.appendChild(forecastCell(row));
      tbody.appendChild(tr);
    });

    var rev = DATA.revenue;
    var rtr = el("tr", "revenue-row");
    rtr.appendChild(el("th", "channel", rev.company));
    rtr.appendChild(el("td", "side", "Revenue, USD millions (not a CPM)"));
    DATA.periods.slice(0, 3).forEach(function (p) {
      var c = rev.cells[p];
      rtr.appendChild(cellContent(c ? { value: c.value, note: c.note } : null, false));
    });
    var noForecast = el("td", "forecast");
    noForecast.appendChild(el("span", "empty", "—"));
    rtr.appendChild(noForecast);
    tbody.appendChild(rtr);

    table.appendChild(tbody);

    var caption = el("caption", null, "CPM in dollars per 1,000 views, by quarter. Blank means no verified figure.");
    table.insertBefore(caption, table.firstChild);
  }

  function renderChart() {
    if (!window.Chart) return;
    var canvas = $("trendChart");
    var labels = DATA.periods.slice(0, 3);
    var colours = ["#0b5cad", "#2e8b57", "#c27c0e", "#7a4fb0"];
    var datasets = DATA.rows.filter(function (r) {
      return r.unit === "cpm" && Object.keys(r.cells).length > 0;
    }).map(function (r, i) {
      return {
        label: r.channel + " · " + r.side.split(" (")[0],
        data: labels.map(function (p) {
          var c = r.cells[p];
          return c && c.value !== undefined ? c.value : null;
        }),
        borderColor: colours[i % colours.length],
        backgroundColor: colours[i % colours.length],
        spanGaps: false,
        tension: 0.2,
        pointRadius: 5
      };
    });

    if (chart) chart.destroy();
    chart = new Chart(canvas, {
      type: "line",
      data: { labels: labels, datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } },
        scales: {
          y: { beginAtZero: true, title: { display: true, text: "CPM ($)" } },
          x: { grid: { display: false } }
        }
      }
    });
  }

  function renderGaps() {
    var list = $("gapList");
    list.textContent = "";
    DATA.gaps.forEach(function (g) { list.appendChild(el("li", null, g)); });
  }

  function renderSources() {
    var list = $("trendSources");
    list.textContent = "";
    var seen = {};
    function add(name, url, published) {
      if (!name || seen[name]) return;
      seen[name] = true;
      var li = el("li");
      if (url) {
        var a = el("a", null, name);
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener";
        li.appendChild(a);
      } else {
        li.appendChild(document.createTextNode(name));
      }
      if (published) li.appendChild(document.createTextNode(" · " + published));
      list.appendChild(li);
    }
    DATA.rows.forEach(function (r) { add(r.source, r.source_url, r.published); });
    add(DATA.revenue.source, DATA.revenue.source_url, DATA.revenue.published);
    if (!list.children.length) list.appendChild(el("li", null, "No sources listed yet."));
  }

  function csvRows() {
    var out = [["channel", "side", "period", "value", "text", "note", "source", "published", "status"]];
    DATA.rows.forEach(function (r) {
      DATA.periods.forEach(function (p) {
        var c = r.cells[p];
        if (!c) return;
        out.push([r.channel, r.side, p, c.value === undefined ? "" : c.value, c.text || "", c.note || "", r.source, r.published, r.status]);
      });
    });
    DATA.periods.slice(0, 3).forEach(function (p) {
      var c = DATA.revenue.cells[p];
      if (c) out.push([DATA.revenue.company, "Revenue, USD millions", p, c.value, "", c.note || "", DATA.revenue.source, DATA.revenue.published, DATA.revenue.status]);
    });
    return out;
  }

  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }

  function renderAll() {
    renderTable();
    renderChart();
    renderGaps();
    renderSources();
    $("trendsUpdated").textContent = "Figures as of " + DATA.as_of + ". Edit data/trends.json to update.";
    rendered = true;
  }

  function init() {
    fetch(CFG.TRENDS_URL || "data/trends.json", { cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        DATA = json;
        if (!$("panel-trends").hidden) renderAll();
      })
      .catch(function (err) {
        $("trendsUpdated").textContent = "Trend data could not be loaded (" + err.message + ").";
      });

    $("dlCsv").addEventListener("click", function () {
      if (!DATA) return;
      var text = csvRows().map(function (row) {
        return row.map(function (c) {
          var s = String(c === null || c === undefined ? "" : c);
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }).join(",");
      }).join("\n");
      download("admax-trends.csv", text, "text/csv");
    });
    $("dlJson").addEventListener("click", function () {
      if (DATA) download("admax-trends.json", JSON.stringify(DATA, null, 2), "application/json");
    });

    document.addEventListener("tabchange", function (e) {
      if (e.detail !== "trends" || !DATA) return;
      renderAll();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
