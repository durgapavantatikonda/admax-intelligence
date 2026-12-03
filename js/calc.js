/*
 * Ad-tech calculators. Pure functions only, so they can be tested without a browser.
 * Every formula is written out in the UI next to its result.
 */
(function (root) {
  "use strict";

  function num(v) {
    var n = typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, ""));
    return isFinite(n) ? n : NaN;
  }

  // Revenue = pageviews x ad units x fill rate x CPM / 1000
  function yieldRevenue(o) {
    var pv = num(o.pageviews), units = num(o.units), fill = num(o.fill), cpm = num(o.cpm);
    if ([pv, units, fill, cpm].some(isNaN)) return { ok: false, error: "Enter a number in every field." };
    if (pv < 0 || units < 0 || fill < 0 || fill > 100 || cpm < 0) return { ok: false, error: "Check the ranges: fill is 0 to 100, others cannot be negative." };
    var fillRate = fill / 100;
    var revenue = pv * units * fillRate * cpm / 1000;
    return { ok: true, revenue: revenue, impressions: pv * units * fillRate };
  }

  // Floor uplift: projected CPM = CPM x (1 + uplift)
  function floorUplift(o) {
    var cpm = num(o.cpm), uplift = num(o.uplift);
    if (isNaN(cpm) || isNaN(uplift)) return { ok: false, error: "Enter a CPM and an uplift percentage." };
    if (cpm < 0) return { ok: false, error: "CPM cannot be negative." };
    return { ok: true, projected: cpm * (1 + uplift / 100) };
  }

  // Convert between CPM, CPC and CTR. CPM = CPC x CTR x 1000. CPC = CPM / (1000 x CTR).
  function convertMetrics(o) {
    var cpm = num(o.cpm), ctr = num(o.ctr), cpc = num(o.cpc);
    var filled = [cpm, ctr, cpc].filter(function (x) { return !isNaN(x); }).length;
    if (filled < 2) return { ok: false, error: "Enter any two of CPM, CTR (%) and CPC." };
    if (!isNaN(cpm) && !isNaN(ctr)) {
      return { ok: true, cpm: cpm, ctr: ctr, cpc: ctr > 0 ? cpm / (1000 * ctr / 100) : NaN };
    }
    if (!isNaN(cpc) && !isNaN(ctr)) {
      return { ok: true, cpm: cpc * (ctr / 100) * 1000, ctr: ctr, cpc: cpc };
    }
    // CPM and CPC given, derive CTR
    if (cpc <= 0) return { ok: false, error: "CPC must be greater than zero." };
    var derivedCtr = (cpm / (1000 * cpc)) * 100;
    return { ok: true, cpm: cpm, ctr: derivedCtr, cpc: cpc };
  }

  // Pacing: spend per day needed to hit budget, and how far today's pace is off
  function pacing(o) {
    var budget = num(o.budget), spent = num(o.spent), daysTotal = num(o.daysTotal), daysElapsed = num(o.daysElapsed);
    if ([budget, spent, daysTotal, daysElapsed].some(isNaN)) return { ok: false, error: "Enter a number in every field." };
    if (daysTotal <= 0 || daysElapsed < 0 || daysElapsed > daysTotal) return { ok: false, error: "Days elapsed must be between 0 and total days." };
    var daysLeft = daysTotal - daysElapsed;
    var remaining = budget - spent;
    if (daysLeft <= 0) return { ok: true, daysLeft: 0, remaining: remaining, neededPerDay: NaN, idealPerDay: budget / daysTotal, expectedSpend: budget, variancePct: NaN };
    var idealPerDay = budget / daysTotal;
    var expectedSpend = idealPerDay * daysElapsed;
    var variancePct = expectedSpend > 0 ? ((spent - expectedSpend) / expectedSpend) * 100 : NaN;
    return { ok: true, daysLeft: daysLeft, remaining: remaining, neededPerDay: remaining / daysLeft, idealPerDay: idealPerDay, expectedSpend: expectedSpend, variancePct: variancePct };
  }

  var api = { yieldRevenue: yieldRevenue, floorUplift: floorUplift, convertMetrics: convertMetrics, pacing: pacing };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AdMaxCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
