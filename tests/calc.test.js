// Run from the repo root:  node tests/calc.test.js
const assert = require("node:assert/strict");
const calc = require("../js/calc.js");

// Yield: 10,000,000 pageviews x 3 units x 80% fill x $2.50 / 1000 = $60,000
let r = calc.yieldRevenue({ pageviews: "10000000", units: "3", fill: "80", cpm: "2.50" });
assert.equal(r.ok, true);
assert.equal(Math.round(r.revenue * 100) / 100, 60000);
assert.equal(calc.yieldRevenue({ pageviews: "", units: "3", fill: "80", cpm: "2" }).ok, false);
assert.equal(calc.yieldRevenue({ pageviews: "1", units: "1", fill: "120", cpm: "1" }).ok, false);

// Floor uplift: $2.50 with 10% uplift = $2.75
r = calc.floorUplift({ cpm: "2.50", uplift: "10" });
assert.equal(Math.round(r.projected * 100) / 100, 2.75);
assert.equal(calc.floorUplift({ cpm: "", uplift: "10" }).ok, false);

// Convert: CPM $2.50 and CTR 0.10% gives CPC $2.50
r = calc.convertMetrics({ cpm: "2.50", ctr: "0.10", cpc: "" });
assert.equal(Math.round(r.cpc * 100) / 100, 2.5);
// CPC $2.50 and CTR 0.10% gives CPM $2.50
r = calc.convertMetrics({ cpm: "", ctr: "0.10", cpc: "2.50" });
assert.equal(Math.round(r.cpm * 100) / 100, 2.5);
// CPM $2.50 and CPC $2.50 gives CTR 0.10%
r = calc.convertMetrics({ cpm: "2.50", ctr: "", cpc: "2.50" });
assert.equal(Math.round(r.ctr * 1000) / 1000, 0.1);
assert.equal(calc.convertMetrics({ cpm: "2.50", ctr: "", cpc: "" }).ok, false);

// Pacing: budget 30,000 over 30 days, 12 days elapsed, 12,000 spent
// Ideal per day 1,000. Expected spend 12,000. On plan (0%). Remaining 18,000 over 18 days = 1,000/day.
r = calc.pacing({ budget: "30000", spent: "12000", daysTotal: "30", daysElapsed: "12" });
assert.equal(r.ok, true);
assert.equal(r.neededPerDay, 1000);
assert.equal(Math.round(r.variancePct), 0);
// Elapsed beyond total is rejected
assert.equal(calc.pacing({ budget: "1", spent: "0", daysTotal: "5", daysElapsed: "9" }).ok, false);

console.log("calc tests passed");
