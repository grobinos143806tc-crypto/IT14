// ============================================================
// app.js - Party Product Itemsets
// Needs data.js (BASE), apriori.js (apriori) and Chart.js (Chart)
// ============================================================

// ---------- 1. Helpers ----------
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString("en-US");
const pct = (x, digits = 1) => (x * 100).toFixed(digits) + "%";
const escapeHTML = (value) => String(value).replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);

// "WHITE HANGING HEART" -> "White Hanging Heart"
const titleCase = (s) =>
  escapeHTML(s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\s+/g, " ").trim());

// product numbers -> readable text
const names = (list) => list.map((i) => titleCase(BASE.items[i])).join(" + ");

// ---------- 2. Settings and the Apriori run ----------
const DEFAULTS = { support: 3, confidence: 30, lift: 1.2, featureLimit: 200, theme: "light" }; // support and confidence in %
let settings = { ...DEFAULTS };
let result = null;
let fullDataset = null;

function featureLimitFor(dataset) {
  return Math.min(Math.max(1, Math.floor(Number(settings.featureLimit) || DEFAULTS.featureLimit)), dataset.items.length);
}

function datasetWithFeatureLimit(dataset) {
  const limit = featureLimitFor(dataset);
  return {
    ...dataset,
    items: dataset.items.slice(0, limit),
    counts: dataset.counts.slice(0, limit),
    baskets: dataset.baskets.map((basket) => basket.filter((item) => item < limit)),
  };
}

// Always calculate the headline values from the active dataset.  Uploaded
// files replace BASE, so these values cannot fall back to the reference sample.
function activeDatasetMetrics() {
  const baskets = Array.isArray(BASE.baskets) ? BASE.baskets : [];
  const productIds = new Set();
  let itemTotal = 0;
  baskets.forEach((basket) => {
    itemTotal += basket.length;
    basket.forEach((item) => productIds.add(item));
  });
  return {
    baskets: baskets.length,
    features: productIds.size,
    averageBasket: baskets.length ? itemTotal / baskets.length : 0
  };
}

// Run Apriori with the current settings, then redraw everything that uses the rules
function runApriori() {
  const t0 = performance.now();
  result = apriori(
    BASE.baskets, BASE.N, BASE.items.length,
    settings.support / 100, settings.confidence / 100, settings.lift
  );
  lastRun = { ms: performance.now() - t0, when: new Date() };
  renderDashboard();
  renderRecs();
  renderRunSummary();
  renderWorkbench();
  renderChecks();  // before the report: the report reads its results
  renderReport();
}


// Best product pairs: one product -> one product, each pair only once (higher confidence kept)
function pickBundles(count) {
  const seen = new Set();
  return result.rules
    .filter((r) => r.A.length === 1 && r.C.length === 1)
    .sort((a, b) => Math.round(b.lift * 100) - Math.round(a.lift * 100) || b.conf - a.conf)
    .filter((r) => {
      const key = [r.A[0], r.C[0]].sort().join(); // A->B and B->A give the same key
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, count);
}

// ---------- 3. Summary: KPI tiles and data preparation table ----------
function renderSummary() {
  const s = BASE.st;
  const metrics = activeDatasetMetrics();
  const recordType = BASE.recordType || "transactions";
  const recordLabel = recordType === "reviews" ? "Review baskets" : "Transaction baskets";
  const sourceName = BASE.source ? escapeHTML(BASE.source) : "syp_party_products_item_sets_500";
  const sourceOwner = BASE.source ? "the uploaded file" : "SYP Party Needs and Balloons";
  const averageBasket = metrics.averageBasket;
  const validRecords = Number.isFinite(s.valid) ? s.valid : s.raw;

  $("overview-source").textContent = recordType === "reviews"
    ? "Each review in " + (BASE.source || "syp_party_products_item_sets_500") + " is one distinct-product basket from " + sourceOwner + "."
    : "Each transaction in " + (BASE.source || "the built-in dataset") + " is converted into one distinct-product basket.";
  $("nav-baskets").textContent = recordType === "reviews" ? "Review Baskets" : "Transaction Baskets";
  $("transactions-title").textContent = recordLabel;
  $("transactions-subtitle").textContent = "Product baskets used for the analysis. Each active " + (recordType === "reviews" ? "review" : "transaction") + " record is one distinct-product basket.";

  $("dataset-badge").innerHTML = `<b>${BASE.source ? "Temporary CSV" : "Built-in dataset"}</b><span>${BASE.source ? sourceName : "syp_party_products_item_sets_500 — SYP Party Needs and Balloons"}</span><small>${fmt(BASE.N)} ${recordType === "reviews" ? "review" : "transaction"} baskets · ${fmt(BASE.items.length)} analysed features</small>`;

  const kpis = [
    [recordLabel, fmt(metrics.baskets), `${fmt(metrics.baskets)} ${recordType === "reviews" ? "review" : "transaction"} baskets in the active dataset`],
    ["Products", fmt(s.products ?? metrics.features), "Distinct products identified in the active dataset"],
    ["Avg basket size", averageBasket.toFixed(1) + " items", "Mean distinct products per basket"],
    ["Valid records", fmt(validRecords), "Rows retained after cleaning"],
  ];
  const kpiHtml = kpis
    .map(([label, value, description]) => `<div class="kpi"><b>${value}</b><span>${label}</span><small>${description}</small></div>`)
    .join("");
  $("kpis").innerHTML = kpiHtml;  // Apriori page
  $("dkpis").innerHTML = kpiHtml; // Dashboard page

  // [label, count]  (negative numbers are removed rows)
    // [label, count, why]  (negative numbers are removed rows)
  const rows = [
    ["Raw records", s.raw, recordType === "reviews" ? "Every SYP review record in the file." : "Every product line in the file."],
    ["Missing basket ID or product", -s.missing, "A record with no product name cannot join a basket."],
    ["Cancelled records", -s.cancel, "Returns are not purchases."],
    ["Invalid quantity or price", -s.badqp, "Corrections and write-offs, not sales."],
    ["Non-product records", -s.nonprod, "Fees and service records are not products."],
    ["Valid records", s.valid, "Lines kept for the analysis."],
    ["Product baskets", BASE.N, "One basket = the distinct products in one record."],
    ["Unique products", s.products, ""],
    ["Products analysed", BASE.items.length, "User-selected limit: the most frequent products."],
  ];
  $("prep").innerHTML =
    "<tr><th>Step<th class='num'>Count<th>Why</tr>" +
    rows
      .map(([label, n, why]) => `<tr><td>${label}<td class="num">${n < 0 ? "−" + fmt(-n) : fmt(n)}<td>${why}</tr>`)
      .join("");

  // Dataset facts table (the "Dataset" card)
  const info = [
    ["Source", BASE.source ? "Temporary uploaded file: " + escapeHTML(BASE.source) + ". The built-in SYP 500-review sample remains available from Load or Select Data." : "Built-in dataset: syp_party_products_item_sets_500_fixed_apriori-ready.csv from SYP Party Needs and Balloons."],
    ["Records", fmt(s.raw) + " raw rows. " + (BASE.recordType === "reviews" ? "One record represents one review basket and its identified products." : "One row represents one product basket.")],
    ["Analysis purpose", "Find frequently co-occurring party products for itemsets, bundles, cross-sells, and recommendations."],
    ["Used by the model", recordType === "reviews" ? "ReviewNo (the basket) and Items (the products)." : "Basket ID (the record) and Product (the item)."],
    ["Used for cleaning only", "Date, where present."],
    ["Set aside, not used", "Date. Apriori is unsupervised, so there is no outcome label to predict."],
    ["Encoding", "Each basket becomes a yes/no list over the " + BASE.items.length + " most frequent products."],
    ["Scaling", "None. Apriori checks whether a product is present, not how many were bought."],
  ];
  $("dsinfo").innerHTML = info.map(([k, v]) => `<tr><td><b>${k}</b><td>${v}</tr>`).join("");
}

// ---------- 4. Dashboard: strongest associations table ----------
function renderDashboard() {
  const filter = $("basket-filter") ? $("basket-filter").value : "all";
  const recordType = BASE.recordType === "reviews" ? "review" : "transaction";
  const filtered = BASE.baskets.filter((basket) => {
    if (filter === "small") return basket.length >= 1 && basket.length <= 5;
    if (filter === "medium") return basket.length >= 6 && basket.length <= 15;
    if (filter === "large") return basket.length >= 16;
    return true;
  });

  const counts = Array(BASE.items.length).fill(0);
  filtered.forEach((basket) => basket.forEach((item) => counts[item]++));
  const avgSize = filtered.length
    ? (filtered.reduce((sum, basket) => sum + basket.length, 0) / filtered.length).toFixed(1)
    : "0";

  const filteredResult = filtered.length ? apriori(
    filtered,
    filtered.length,
    BASE.items.length,
    settings.support / 100,
    settings.confidence / 100,
    settings.lift
  ) : { rules: [] };
  const seen = new Set();
  const top = filteredResult.rules
    .filter((r) => r.A.length === 1 && r.C.length === 1)
    .sort((a, b) => b.lift - a.lift || b.conf - a.conf)
    .filter((r) => {
      const key = [r.A[0], r.C[0]].sort().join();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);

  $("dkpis").innerHTML = [
    [fmt(filtered.length), "Selected baskets", `${recordType} baskets in the selected size range`],
    [filtered.length ? avgSize + " products" : "—", "Mean basket size", `Distinct products per selected ${recordType} basket`],
    [fmt(filteredResult.rules.length), "Apriori rules", `Rules meeting current thresholds in selected baskets`],
    [top.length ? top[0].lift.toFixed(2) + "x" : "N/A", "Peak pair lift", "Unitless; 1.0 means independent occurrence"]
  ].map(([value, label, unit]) =>
    `<div class="kpi" title="${unit}"><b>${value}</b><span>${label}</span><small>${unit}</small></div>`
  ).join("");

  const filterLabels = { all: "All baskets", small: "Small baskets (1-5 products)", medium: "Medium baskets (6-15 products)", large: "Large baskets (16+ products)" };
  $("dashboard-scope").textContent = BASE.source
    ? `Population: all cleaned ${recordType} baskets in ${BASE.source}; the segment filter uses product count, not time.`
    : "Population: 500 review baskets in syp_party_products_item_sets_500 from SYP Party Needs and Balloons.";
  $("filter-note").textContent = filtered.length
    ? filterLabels[filter] + ": " + fmt(filtered.length) + " of " + fmt(BASE.N) + " baskets affect all dashboard KPIs, charts, rules and insights."
    : "No baskets match " + filterLabels[filter] + ". KPIs show no mean, charts show an empty state, and no rules or segment findings are reported.";
  $("filter-count").textContent = fmt(filtered.length) + " / " + fmt(BASE.N) + " baskets";

  $("dtop").innerHTML =
    "<tr><th>Rule<th class='num'>Baskets with pair<th class='num'>Support<th class='num'>Confidence<th class='num'>Lift</tr>" +
    (top.length
      ? top.map((r) => `<tr><td>${names(r.A)} → ${names(r.C)}</td><td class="num">${fmt(r.n)}</td><td class="num">${pct(r.support, 1)}</td><td class="num">${pct(r.conf, 0)}</td><td class="num">${r.lift.toFixed(2)}</td></tr>`).join("")
      : `<tr><td colspan='5'>${filtered.length ? "No single-product rules match this segment and the current settings." : "No selected baskets; rule measures are unavailable."}</td></tr>`);

  const liftInsight = $("lift-insight");
  if (top.length) {
    const leadPair = top[0];
    liftInsight.innerHTML = `<h2>How to read this result</h2>
      <div class="lift-callout"><b>${names(leadPair.A)} → ${names(leadPair.C)}</b>
      <span>Highest lift: ${leadPair.lift.toFixed(2)}× across the selected review baskets.</span></div>
      <p>This pair appears together ${leadPair.lift.toFixed(2)} times as often as expected if the two products appeared independently. It occurs in ${fmt(leadPair.n)} of ${fmt(filtered.length)} selected baskets (${pct(leadPair.support, 1)} support).</p>
      <p class="lift-definition"><b>Interpret with care:</b> lift ranks unusual co-occurrence; it does not prove that showing one product causes the other to be selected. Use the pair as a bundle or add-on test candidate, then compare results with a control.</p>`;
  } else {
    liftInsight.innerHTML = `<h2>How to read this result</h2><p>No pair meets the current support, confidence, and lift settings for this segment.</p><p class="lift-definition">Lower a threshold or select a broader basket segment to explore more co-occurrence patterns. Any resulting rule should still be tested before using it for a bundle or recommendation.</p>`;
  }

  if (!filtered.length) {
    $("insights").innerHTML =
      `<div class="insight"><b>No segment findings.</b> The selected range contains 0 of ${fmt(BASE.N)} baskets, so product frequencies and association measures cannot be estimated. Action: select a populated range or restore All baskets.</div>` +
      `<div class="insight"><b>Hold bundle decisions.</b> No evidence is available for this selection. Once baskets are present, pilot any supported pair against a control before rolling out a promotion.</div>`;
  } else {
    const rankedProducts = BASE.items
      .map((name, i) => ({ name, count: counts[i] }))
      .sort((a, b) => b.count - a.count);
    const lead = rankedProducts[0];
    const runnerUp = rankedProducts[1];
    const popularityComparison = runnerUp && runnerUp.count !== lead.count
      ? ` It leads the next product, ${titleCase(runnerUp.name)}, at ${fmt(runnerUp.count)} baskets.`
      : "";
    const associationInsight = top.length
      ? `<div class="insight"><b>Test the strongest co-purchase.</b> ${names(top[0].A)} → ${names(top[0].C)} appears together in ${fmt(top[0].n)} of ${fmt(filtered.length)} selected baskets (${pct(top[0].support, 1)} support); confidence is ${pct(top[0].conf, 0)} and lift is ${top[0].lift.toFixed(2)}. Association is not proof of incremental sales. Action: pilot a cross-sell against a control and compare attach rate and basket value.</div>`
      : `<div class="insight"><b>No pair meets the current thresholds.</b> Apriori found no single-product rule in ${fmt(filtered.length)} selected baskets. Action: review the thresholds or broaden the segment before considering a bundle test.</div>`;
    const popularityInsight = `<div class="insight"><b>Use the most-present product as a reach candidate.</b> ${titleCase(lead.name)} appears in ${fmt(lead.count)} of ${fmt(filtered.length)} selected baskets (${pct(lead.count / filtered.length, 1)}).${popularityComparison} Action: make it an add-on test candidate, and measure whether the offer increases items or value per basket.</div>`;
    $("insights").innerHTML = associationInsight + popularityInsight;
  }

  drawChart(counts, filtered.length > 0);
  drawBasketChart(filtered, filter);
  drawLiftChart(top, filtered.length > 0);
}

// ---------- 5. Transactions page ----------
function renderTransactions() {
  // number of products in each basket, e.g. [1, 4, 0, 9, ...]
  const sizes = BASE.baskets.map((b) => b.length);

  const multi = sizes.filter((n) => n > 1).length;    // baskets with 2+ products
  const single = sizes.filter((n) => n === 1).length; // baskets with exactly 1 product
  const empty = sizes.filter((n) => n === 0).length; // baskets with none of the analysed products
  const largest = sizes.reduce((m, n) => Math.max(m, n), 0);
  const avg = (sizes.reduce((total, n) => total + n, 0) / sizes.length).toFixed(1);

  const kpis = [
    ["Baskets with 2+ products", pct(multi / BASE.N)],
    ["Single-product baskets", pct(single / BASE.N)],
    ["Largest basket", largest + " products"],
    ["Avg products per basket", avg],
  ];
  $("tkpis").innerHTML = kpis
    .map(([label, value]) => `<div class="kpi"><b>${value}</b><span>${label}</span></div>`)
    .join("");

  // first 15 baskets that have at least 2 products
  const sample = [];
  BASE.baskets.forEach((basket, i) => {
    if (basket.length > 1 && sample.length < 15) sample.push([i + 1, basket]);
  });

  $("txn").innerHTML =
    "<tr><th>" + (BASE.recordType === "reviews" ? "Review basket" : "Basket") + "<th class='num'>Products<th>Items</tr>" +
    sample
      .map(([n, basket]) => {
        const first4 = basket.slice(0, 4).map((i) => titleCase(BASE.items[i])).join(", ");
        const more = basket.length > 4 ? ", +" + (basket.length - 4) + " more" : "";
        return `<tr><td>#${n}</td><td class="num">${basket.length}</td><td>${first4}${more}</td></tr>`;
      })
      .join("");

  $("tnote").textContent =
    "Counts include only the " + BASE.items.length + " most frequent products. " +
        (empty ? fmt(empty) + " baskets (" + pct(empty / BASE.N) + ") contain none of them, so the first two percentages do not add up to 100%, and those baskets count as 0 in the average. " : "") +
    "Review basket numbers show the position in the cleaned data, matching ReviewNo in the built-in SYP sample.";
}

// ---------- 6. Products page ----------
function renderProducts() {
  const query = $("psearch").value.trim().toLowerCase();

  // one object per product: its name, rank and number of review baskets
  const rows = BASE.items
    .map((name, i) => ({ name, rank: i + 1, baskets: BASE.counts[i] }))
    .filter((p) => p.name.toLowerCase().includes(query)) // keep matches only
    .slice(0, 50);                                        // show at most 50 rows

  $("ptable").innerHTML =
    "<tr><th>#<th>Product<th class='num'>Review baskets<th class='num'>Support</tr>" +
    (rows.length
      ? rows
          .map(
            (p) => `<tr>
              <td>${p.rank}</td>
              <td>${titleCase(p.name)}</td>
              <td class="num">${fmt(p.baskets)}</td>
              <td class="num">${pct(p.baskets / BASE.N, 2)}</td>
            </tr>`
          )
          .join("")
      : "<tr><td colspan='4'>No products match your search.</td></tr>");
}

// ---------- 7. Recommendations page ----------
// product number -> the rules that start from that product
let recMap = new Map();

function renderRecs() {
  recMap = new Map();

  // group the one-product rules by the product they start from
  result.rules
    .filter((r) => r.A.length === 1)
    .forEach((r) => {
      if (!recMap.has(r.A[0])) recMap.set(r.A[0], []);
      recMap.get(r.A[0]).push(r);
    });

  // fill the dropdown with the products that have at least one rule
  const ids = [...recMap.keys()].sort((a, b) => a - b);
  $("rsel").innerHTML = ids.length ? ids
    .map((i) => `<option value="${i}">${titleCase(BASE.items[i])}</option>`)
    .join("") : "<option value=\"\">No recommendations at these settings</option>";

  showRec();
}

function showRec() {
  const rules = (recMap.get(+$("rsel").value) || [])
    .slice()
    .sort((a, b) => b.conf - a.conf) // highest confidence first
    .slice(0, 10);

  $("rout").innerHTML =
    "<tr><th>Also appears in review baskets<th class='num'>Confidence<th class='num'>Lift<th class='num'>Support</tr>" +
    (rules.length ? rules
      .map(
        (r) => `<tr>
          <td>${names(r.C)}</td>
          <td class="num">${pct(r.conf, 0)}</td>
          <td class="num">${r.lift.toFixed(2)}</td>
          <td class="num">${pct(r.support, 2)}</td>
        </tr>`
      )
      .join("") : "<tr><td colspan='4'>No recommendations match the current thresholds. Try lowering support, confidence, or lift.</td></tr>");

  $("rnote").textContent =
    "Based on the current settings: support " + settings.support + "%, confidence " +
    settings.confidence + "%, lift " + settings.lift + ". " +
    "Only products that appear in at least one rule are listed.";
}

// ---------- 8. Reports page ----------
function renderReport() {
  const s = BASE.st;
  const top = pickBundles(5);
  const li = (text) => `<li>${text}</li>`;

  $("rep").innerHTML = `
    <h2>RetailIQ Party Product Itemset Report</h2>
       <p class="sub">${BASE.source ? "Uploaded file: " + escapeHTML(BASE.source) : "syp_party_products_item_sets_500 — SYP Party Needs and Balloons"}. Generated ${new Date().toLocaleDateString("en-US", { dateStyle: "long" })}.</p>

    <h3>1. Data preparation</h3>
    <ul class="act">
      ${li(fmt(s.raw) + " raw records were reviewed.")}
      ${li("Removed: " + fmt(s.missing) + " with missing fields, " + fmt(s.cancel) + " cancelled, " +
           fmt(s.badqp) + " with zero or negative quantity or price, " + fmt(s.nonprod) + " non-product codes.")}
      ${li(fmt(s.valid) + " valid records were grouped into " + fmt(BASE.N) +
           " product baskets covering " + fmt(s.products) + " products.")}
    </ul>

    <h3>2. Apriori settings and results</h3>
    <ul class="act">
      ${li("Minimum support " + settings.support + "%, confidence " + settings.confidence + "%, lift " + settings.lift + ".")}
      ${li("Analysed the " + BASE.items.length + " most frequent products, itemsets up to 3 products.")}
      ${li("Found " + fmt(result.sets.length) + " frequent itemsets and " + fmt(result.rules.length) + " association rules.")}
    </ul>

    <h3>3. Strongest associations</h3>
    <ul class="act">
      ${top.length
        ? top.map((r) => li(`${names(r.A)} → ${names(r.C)}: support ${pct(r.support, 2)}, confidence ${pct(r.conf, 0)}, lift ${r.lift.toFixed(2)}.`)).join("")
        : li("No rules for these settings.")}
    </ul>

    <h3>4. Recommended actions</h3>
    <ul class="act">
      ${top[0] ? li("Bundle " + names(top[0].A) + " with " + names(top[0].C) + ".") : ""}
      ${top[1] ? li("Recommend " + names(top[1].C) + " alongside " + names(top[1].A) + ".") : ""}
      ${top[2] ? li("Show " + names(top[2].C) + " on the page of " + names(top[2].A) + ".") : ""}
    </ul>

        <h3>5. How the result was checked</h3>
    <ul class="act">
      ${li(lastCheck.hasRef
        ? (lastCheck.allMatch
            ? "The app's itemset and rule counts match MLxtend (Python) at all " + lastCheck.levels + " support levels tested."
            : "The app does not match MLxtend at some support levels. Do not rely on this result until the difference is explained.")
        : "No MLxtend reference counts exist for this dataset. Compare in Google Colab before relying on it.")}
      ${li(lastCheck.total
        ? fmt(lastCheck.held) + " of " + fmt(lastCheck.total) + " first-half rules (" + pct(lastCheck.heldPct, 0) + ") also appear in the second half."
        : "There were no first-half rules to compare.")}
      ${li("Limitation: the strongest rules are often colour or design variants of one product line, so bundling them may add little new revenue.")}
    </ul>

    <h3>6. Note</h3>
    <p>These rules show purchasing patterns, not direct causes of customer behavior. Test each action against actual sales results.</p>`;
}

// ---------- 9. Settings page ----------
function fillSettingsForm() {
  $("sms").value = settings.support;
  $("smc").value = settings.confidence;
  $("sml").value = settings.lift;
  $("sfeaturelimit").value = settings.featureLimit;
  $("sfeaturelimit").max = (fullDataset || BASE).items.length;
    $("rs").value = settings.support;
  $("rc").value = settings.confidence;
  $("rl").value = settings.lift;
  $("stheme").value = settings.theme;
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
}

function saveSettings() {
  try {
    localStorage.setItem("retailiq-settings", JSON.stringify(settings));
  } catch (e) {
    // storage can be blocked; the settings then last until the page is closed
  }
}

function loadSettings() {
  try {
    settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("retailiq-settings") || "{}") };
  } catch (e) {
    settings = { ...DEFAULTS };
  }
  fillSettingsForm();
  applyTheme(settings.theme);
}

$("sapply").onclick = () => {
  const support = +$("sms").value;
  const confidence = +$("smc").value;
  const lift = +$("sml").value;
  const featureLimit = Math.floor(+$("sfeaturelimit").value);

  if (!(support > 0 && support <= 100) || !(confidence > 0 && confidence <= 100) || !(lift >= 0) || !(featureLimit >= 1 && featureLimit <= (fullDataset || BASE).items.length)) {
    $("sstatus").textContent = "Enter support and confidence between 0 and 100, lift of 0 or more, and a product-feature limit within the available range.";
    return;
  }
  settings = { ...settings, support, confidence, lift, featureLimit };
  saveSettings();
  Object.assign(BASE, datasetWithFeatureLimit(fullDataset || BASE));
  runApriori();
  $("sstatus").textContent = "Saved. Found " + fmt(result.rules.length) + " rules.";
};

$("sreset").onclick = () => {
  settings = { ...DEFAULTS, featureLimit: Math.min(DEFAULTS.featureLimit, (fullDataset || BASE).items.length) };
  fillSettingsForm();
  applyTheme(settings.theme);
  saveSettings();
  runApriori();
  $("sstatus").textContent = "Defaults restored. Found " + fmt(result.rules.length) + " rules.";
};

$("stheme").onchange = () => {
  settings = { ...settings, theme: $("stheme").value };
  applyTheme(settings.theme);
  saveSettings();
  runApriori(); // redraw Chart.js canvases using the active theme
};

$("print").onclick = () => window.print();

// ---------- 10. Dashboard: most purchased products chart ----------
let chart = null;
let liftChart = null;
let basketChart = null;
let matrixChart = null;
let selectedRule = null;

function showChartEmpty(canvas, empty, message) {
  canvas.hidden = Boolean(message);
  empty.textContent = message || "";
  empty.hidden = !message;
}

function drawChart(filteredCounts, hasRecords = BASE.N > 0) {
  const canvas = $("ch");
  const empty = $("ch-empty");
  if (!hasRecords) {
    if (chart) chart.destroy();
    chart = null;
    showChartEmpty(canvas, empty, "No selected baskets to chart.");
    return;
  }
  showChartEmpty(canvas, empty, "");
  if (canvas.offsetParent === null) return; // page is hidden: a hidden canvas has no size

  const counts = filteredCounts || BASE.counts;
  const ranked = BASE.items
    .map((name, i) => ({ name, count: counts[i] || 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  if (!window.Chart) return;
  if (chart) chart.destroy(); // remove the old chart before drawing again
  chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: ranked.map((x) => { const t = titleCase(x.name); return t.length > 28 ? t.slice(0, 27) + "…" : t; }),
      datasets: [
        { label: "Selected baskets", data: ranked.map((x) => x.count), backgroundColor: "#efb91f", borderRadius: 4 },
      ],
    },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { x: { beginAtZero: true, title: { display: true, text: "Selected baskets containing product" } } }
    },
  });
}

function drawBasketChart(filtered, segment = "all") {
  const canvas = $("chbasket");
  const empty = $("chbasket-empty");
  if (!filtered.length) {
    if (basketChart) basketChart.destroy();
    basketChart = null;
    showChartEmpty(canvas, empty, "No selected baskets to chart.");
    return;
  }
  showChartEmpty(canvas, empty, "");
  if (canvas.offsetParent === null) return;
  if (!window.Chart) return;
  if (basketChart) basketChart.destroy();

  const ranges = {
    all: [["0 items", 0, 0], ["1 item", 1, 1], ["2 items", 2, 2], ["3 items", 3, 3], ["4 items", 4, 4], ["5+ items", 5, Infinity]],
    small: [["1 item", 1, 1], ["2 items", 2, 2], ["3 items", 3, 3], ["4 items", 4, 4], ["5 items", 5, 5]],
    medium: [["6-8 items", 6, 8], ["9-11 items", 9, 11], ["12-15 items", 12, 15]],
    large: [["16-20 items", 16, 20], ["21-30 items", 21, 30], ["31+ items", 31, Infinity]]
  };
  const buckets = (ranges[segment] || ranges.all).map(([label, min, max]) => [label, min, max, 0]);
  filtered.forEach((basket) => {
    const bucket = buckets.find(([, min, max]) => basket.length >= min && basket.length <= max);
    if (bucket) bucket[3]++;
  });

  basketChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: buckets.map((x) => x[0]),
      datasets: [{ label: "Selected baskets", data: buckets.map((x) => x[3]), backgroundColor: ["#e6a400", "#f0b90b", "#4f46e5", "#2563eb", "#3b82f6", "#16825a"], borderRadius: 4 }]
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { title: { display: true, text: "Distinct products per basket" } },
        y: { beginAtZero: true, title: { display: true, text: "Selected baskets" } }
      }
    }
  });
}

function drawLiftChart(top, hasRecords = BASE.N > 0) {
  const canvas = $("chlift");
  const empty = $("chlift-empty");
  if (!hasRecords || !top.length) {
    if (liftChart) liftChart.destroy();
    liftChart = null;
    showChartEmpty(
      canvas,
      empty,
      hasRecords ? "No single-product rules meet the current thresholds in this segment." : "No selected baskets to chart."
    );
    return;
  }
  showChartEmpty(canvas, empty, "");
  if (canvas.offsetParent === null) return;
  if (!window.Chart) return;
  if (liftChart) liftChart.destroy();

  liftChart = new Chart(canvas, {
    type: "bar",
    data: {
      // Two lines preserve the complete product names on narrower overview layouts.
      labels: top.map((r) => [names(r.A), "→ " + names(r.C)]),
      datasets: [{ label: "Lift", data: top.map((r) => r.lift), backgroundColor: "#3f71dc", borderRadius: 4 }]
    },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      layout: { padding: { left: 6, right: 14 } },
      scales: {
        x: { beginAtZero: true, title: { display: true, text: "Lift (1.0 = independent)" } },
        y: { ticks: { padding: 10, font: { size: 11 } } }
      }
    }
  });
}

// ---------- Fit the Model card ----------
let lastRun = null; // { ms, when }

function renderRunSummary() {
  const metrics = activeDatasetMetrics();
  const rows = [
    ["Model", "Apriori (association rule mining)"],
    ["Settings", "Min support " + settings.support + "%, confidence " + settings.confidence + "%, lift " + settings.lift + ", itemsets up to 3 products"],
    ["Records used", fmt(metrics.baskets) + " " + (BASE.recordType === "reviews" ? "review" : "transaction") + " baskets, " + fmt(metrics.features) + " binary product features"],
    ["Output", fmt(result.sets.length) + " frequent itemsets, " + fmt(result.rules.length) + " association rules"],
    ["Run time", lastRun.ms.toFixed(0) + " ms, finished " + lastRun.when.toLocaleTimeString()],
  ];
  $("runsum").innerHTML = rows.map(([k, v]) => `<tr><td><b>${k}</b><td>${v}</tr>`).join("");

  // one-line caption on the Dashboard: ties the dashboard to this run
  $("dcap").textContent =
    "Apriori run: " + fmt(metrics.baskets) + " baskets, min support " + settings.support + "%, confidence " +
    settings.confidence + "%, lift " + settings.lift + " → " + fmt(result.rules.length) + " rules.";
}

// ---------- Workbench explorer and interactive rule matrix ----------
function renderWorkbench() {
  const metrics = activeDatasetMetrics();
  const rules = result.rules.filter((r) => r.A.length === 1 && r.C.length === 1);
  if (!selectedRule || !rules.includes(selectedRule)) selectedRule = rules[0] || null;
  const recordUnit = BASE.recordType === "reviews" ? "review" : "transaction";
  $("wb-meta").textContent = fmt(metrics.baskets) + " " + recordUnit + " baskets · " + fmt(result.sets.length) +
    " frequent itemsets · " + fmt(result.rules.length) + " rules generated in " + lastRun.ms.toFixed(0) + " ms";
  $("wb-model").innerHTML = `<div><b>Model: Apriori association mining</b><span>${fmt(metrics.baskets)} ${recordUnit} baskets × ${fmt(metrics.features)} binary product features</span></div><div><b>Run completed</b><span>${lastRun.when.toLocaleTimeString()}</span></div><div><b>Fitted settings</b><span>Support ${settings.support}% · Confidence ${settings.confidence}% · Lift ${settings.lift}</span></div>`;
  renderRuleDetail();
  renderRuleTable();
  drawRuleMatrix(rules);
}

function renderRuleDetail() {
  const r = selectedRule;
  if (!r) {
    $("rule-detail").innerHTML = "<h2>Selected Rule Insight</h2><p class='sub'>No single-product rules match the current settings.</p>";
    return;
  }
  $("rule-detail").innerHTML = `<h2>Selected Rule Insight</h2><div class="rule-flow"><small>If a review basket includes</small><b>${names(r.A)}</b><em>→ It also often includes</em><b>${names(r.C)}</b></div><div class="rule-metrics"><span>Support<b>${pct(r.support, 2)}</b></span><span>Confidence<b>${pct(r.conf, 0)}</b></span><span>Lift<b>${r.lift.toFixed(2)}x</b></span></div><h3>Pattern interpretation</h3><p>${pct(r.conf, 0)} of review baskets containing ${names(r.A)} also include ${names(r.C)}. This is ${r.lift.toFixed(2)} times the rate expected if they appeared independently.</p><h3>Recommended retail action</h3><p>Test a paired bundle, product-page recommendation, or targeted promotion for this combination.</p>`;
}

function renderRuleTable() {
  const query = $("rule-search") ? $("rule-search").value.trim().toLowerCase() : "";
  const sort = $("rule-sort") ? $("rule-sort").value : "lift";
  const rules = result.rules.slice().filter((r) => (names(r.A) + " " + names(r.C)).toLowerCase().includes(query))
    .sort((a, b) => b[sort === "confidence" ? "conf" : sort] - a[sort === "confidence" ? "conf" : sort]).slice(0, 50);
  $("rule-table").innerHTML = "<tr><th>Antecedent (if bought)<th>Consequent (recommended)<th class='num'>Support<th class='num'>Confidence<th class='num'>Lift<th>Retail strategy</tr>" +
    (rules.length ? rules.map((r) => `<tr><td>${names(r.A)}<td>${names(r.C)}<td class='num'>${pct(r.support, 2)}<td class='num'>${pct(r.conf, 0)}<td class='num rule-lift'>${r.lift.toFixed(2)}x<td>${r.lift >= 2 ? "Product bundle" : "Targeted promotion"}</tr>`).join("") : "<tr><td colspan='6'>No rules match this search.</td></tr>");
}

function drawRuleMatrix(rules) {
  const canvas = $("rule-matrix");
  if (!window.Chart || canvas.offsetParent === null) return;
  if (matrixChart) matrixChart.destroy();
  matrixChart = new Chart(canvas, { type: "bubble", data: { datasets: [{ label: "Rules", data: rules.map((r) => ({ x: r.support * 100, y: r.conf * 100, r: Math.max(5, Math.min(15, r.lift * 2)), rule: r })), backgroundColor: "rgba(37, 99, 235, .68)", borderColor: "#1d4ed8" }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { title: { display: true, text: "Support (%)" } }, y: { title: { display: true, text: "Confidence (%)" }, min: 0, max: 100 } }, onClick: (_, elements) => { if (elements.length) { selectedRule = rules[elements[0].index]; renderRuleDetail(); } } } });
}

$("train").onclick = () => {
  const support = +$("rs").value;
  const confidence = +$("rc").value;
  const lift = +$("rl").value;

  if (!(support > 0 && support <= 100) || !(confidence > 0 && confidence <= 100) || !(lift >= 0)) {
    $("rerr").textContent = "Enter a support and confidence between 0 and 100, and a lift of 0 or more.";
    return;
  }
  $("rerr").textContent = "";
  const button = $("train");
  button.disabled = true;
  button.textContent = "Running Apriori…";
  // Yield once so the running state is visible before mining begins.
  setTimeout(() => {
    try {
      settings = { ...settings, support, confidence, lift };
      saveSettings();
      fillSettingsForm(); // keeps this card and the Settings page in step
      runApriori();
      $("rerr").style.color = "var(--grn)";
      $("rerr").textContent = "Complete — found " + fmt(result.rules.length) + " association rules.";
    } catch (error) {
      $("rerr").style.color = "var(--red)";
      $("rerr").textContent = "The model could not run: " + error.message;
    } finally {
      button.disabled = false;
      button.textContent = "Run Apriori";
    }
  }, 20);
};

// ---------- Check the Patterns card ----------
const SWEEP_LEVELS = [0.01, 0.015, 0.02, 0.03, 0.05]; // support levels validated in MLxtend
let sweep = null;      // app results at those levels (fixed confidence 50%, lift 1.2)
let sweepChart = null;
let lastCheck = null;  // summary of the latest checks, used by the Reports page and Dashboard
const ruleKey = (r) => r.A.join() + ">" + r.C.join();

// Re-run the app's own Apriori at each reference support level (done once, then cached)
function getSweep() {
  if (!sweep) {
    sweep = SWEEP_LEVELS.map((s) => {
      const r = apriori(BASE.baskets, BASE.N, BASE.items.length, s, 0.5, 1.2);
      const v = BASE.val[String(s)];
      return { s, itemsets: r.sets.length, rules: r.rules.length, v,
               match: v ? v.itemsets === r.sets.length && v.rules === r.rules.length : null };
    });
  }
  return sweep;
}

function renderChecks() {
  const sw = getSweep();
  const cur = settings.support;

  // 1. explain the setting
  $("chk-setting").innerHTML =
    "<b>Minimum support (now " + cur + "%)</b> is the smallest share of review baskets that must contain a product or " +
    "product combination for it to be considered. At " + cur + "% a combination must appear in at least " +
    fmt(Math.ceil(BASE.N * cur / 100 - 1e-9)) + " of " + fmt(BASE.N) + " review baskets. " +
    "A low value finds more rules but includes rare pairs that may be coincidence; a high value keeps only " +
    "popular combinations and can miss useful niche ones. " +
    (BASE.source ? "" : "For this 500-review sample, the default of 2% requires at least 10 review baskets and keeps the results interpretable.");

  $("chk-sweep").innerHTML =
    "<tr><th>Min support<th class='num'>Itemsets<th class='num'>Rules<th class='num'>MLxtend<th class='num'>Match</tr>" +
    sw.map((x) => `<tr${x.s * 100 === cur ? ' class="hl"' : ""}>
      <td>${x.s * 100}%</td><td class="num">${fmt(x.itemsets)}</td><td class="num">${fmt(x.rules)}</td>
      <td class="num">${x.v ? fmt(x.v.itemsets) + " / " + fmt(x.v.rules) : "n/a"}</td>
      <td class="num ${x.match === null ? "" : x.match ? "ok" : "bad"}">${x.match === null ? "n/a" : x.match ? "Yes" : "No"}</td></tr>`).join("");

  // 2. split-half stability at the CURRENT settings
  const half = Math.floor(BASE.N / 2);
  const parts = [BASE.baskets.slice(0, half), BASE.baskets.slice(half)];
  const [ra, rb] = parts.map((p) =>
    apriori(p, p.length, BASE.items.length, settings.support / 100, settings.confidence / 100, settings.lift));
  const mapB = new Map(rb.rules.map((r) => [ruleKey(r), r]));
  const mapA = new Map(ra.rules.map((r) => [ruleKey(r), r]));
  const held = ra.rules.filter((r) => mapB.has(ruleKey(r))).length;
  const heldPct = ra.rules.length ? held / ra.rules.length : 0;

  $("chk-split").textContent =
    "The review baskets were split into a first half and a second half (file order). Apriori was run on each half with " +
    "the current settings. A rule that appears in both halves is a pattern, not a quirk of one period. " +
    "First half: " + fmt(ra.rules.length) + " rules. Second half: " + fmt(rb.rules.length) + " rules. " +
    "Found in both: " + fmt(held) + (ra.rules.length ? " (" + pct(heldPct, 0) + " of the first-half rules)." : ".");

  const top = pickBundles(5);
  const liftIn = (m, r) => (m.has(ruleKey(r)) ? m.get(ruleKey(r)).lift.toFixed(2) : "below threshold");
  $("chk-top").innerHTML =
    "<tr><th>Top rules<th class='num'>Review baskets<th class='num'>Lift, all<th class='num'>Lift, 1st half<th class='num'>Lift, 2nd half</tr>" +
    (top.length
      ? top.map((r) => `<tr><td>${names(r.A)} → ${names(r.C)}</td><td class="num">${fmt(r.n)}</td>
          <td class="num">${r.lift.toFixed(2)}</td><td class="num">${liftIn(mapA, r)}</td><td class="num">${liftIn(mapB, r)}</td></tr>`).join("")
      : "<tr><td colspan='5'>No rules for these settings, so there is nothing to check. Lower the minimum support, confidence or lift.</td></tr>");

  // 3. interpretation that responds to the numbers
  const hasRef = sw.every((x) => x.v);
  const allMatch = hasRef && sw.every((x) => x.match);
  const lo = sw[0], hi = sw[sw.length - 1];
  const topHeld = top.filter((r) => mapA.has(ruleKey(r)) && mapB.has(ruleKey(r))).length;
  let stab;
  if (!ra.rules.length) stab = "There were no first-half rules to compare, so stability could not be judged for these settings.";
  else if (heldPct >= 0.7) stab = "Most rules (" + pct(heldPct, 0) + ") repeat in both halves, so the patterns are fairly stable.";
  else if (heldPct >= 0.4) stab = "About " + pct(heldPct, 0) + " of rules repeat in both halves. The strongest are likely real, but weaker rules near the thresholds can come and go.";
  else stab = "Only " + pct(heldPct, 0) + " of rules repeat in both halves, so many are unstable. Treat them as ideas to test, not facts.";

  $("chk-read").innerHTML = [
    !hasRef
      ? "No MLxtend reference counts exist for this uploaded file. Run the same settings in Google Colab (MLxtend) and compare before relying on these results."
      : allMatch
      ? "The app's itemset and rule counts equal the MLxtend (Python) counts at all " + sw.length + " support levels, so the results come from a correct Apriori run, not a coding error."
      : "The app disagrees with MLxtend at some support levels (see the table). Do not rely on these results until the difference is explained.",
    "Rules fall from " + fmt(lo.rules) + " at " + lo.s * 100 + "% support to " + fmt(hi.rules) + " at " + hi.s * 100 +
      "%. The result depends heavily on this one setting, so report the support used with every rule.",
    stab,
    top.length
      ? topHeld + " of the " + top.length + " strongest pairs above appear in both halves. Lift well above 1 means the pair is bought together far more often than chance."
      : "",
  ].filter(Boolean).map((t) => `<li>${t}</li>`).join("");

  // 4. limitation
  $("chk-limit").textContent =
    "Lift and confidence describe co-occurrence, not cause. The strongest rules here" +
    (top[0] ? " (for example " + names(top[0].A) + " → " + names(top[0].C) + ")" : "") +
    " are often colour or design variants of one product line that customers already buy as a set, so bundling " +
    "them may add little new revenue. Only the " + BASE.items.length + " most frequent products were analysed, " +
    "and the data represents 500 SYP party-product review baskets, so test any bundle or promotion against real " +
    "sales before rolling it out.";

   lastCheck = { hasRef, allMatch, levels: sw.length, held, total: ra.rules.length, heldPct };
  $("dcheck").textContent =
    "How it was checked: " +
    (hasRef ? "MLxtend match at " + sw.filter((x) => x.match).length + " of " + sw.length + " support levels. " : "no MLxtend reference for this data. ") +
    (ra.rules.length ? pct(heldPct, 0) + " of first-half rules repeat in the second half." : "no rules to compare across halves.");

  drawSweepChart();
}

function drawSweepChart() {
  const canvas = $("chk-chart");
  if (!sweep || canvas.offsetParent === null) return; // hidden page has no size
  if (!window.Chart) return;
  if (sweepChart) sweepChart.destroy();
  sweepChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: sweep.map((x) => x.s * 100 + "%"),
      datasets: [{ label: "Rules found", data: sweep.map((x) => x.rules), backgroundColor: "#efb91f", borderRadius: 4 }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, title: { display: true, text: "Rules found by minimum support" } },
      scales: { x: { title: { display: true, text: "Minimum support" } }, y: { title: { display: true, text: "Rules" } } },
    },
  });
}


// ---------- 11. Pages (sidebar navigation) ----------
const PAGE_TITLES = {
  dashboard: "Overview",
  transactions: "Review Baskets",
  products: "Products",
  apriori: "Analysis › Apriori",
  recommendations: "Recommendations",
  reports: "Reports",
  settings: "Settings",
};

function showPage() {
  let page = location.hash.slice(1); // "#products" -> "products"
  if (!PAGE_TITLES[page]) page = "dashboard"; // empty or unknown -> dashboard

  document.querySelectorAll(".page").forEach((s) => {
    s.hidden = s.id !== "page-" + page; // hide every section except this one
  });
  document.querySelectorAll("aside .nav").forEach((link) => {
    link.classList.toggle("on", link.dataset.page === page);
  });
  $("crumb").textContent = page === "transactions" && BASE.recordType === "transactions" ? "Transaction Baskets" : PAGE_TITLES[page];
  if (window.matchMedia("(max-width: 720px)").matches) {
    $("sidebar").classList.remove("open");
    $("menu-toggle").setAttribute("aria-expanded", "false");
    $("menu-toggle").setAttribute("aria-label", "Open navigation");
  }
  if (page === "dashboard" && typeof renderDashboard === "function") {
    renderDashboard();
  } else if (page === "apriori" && result) {
    renderWorkbench();
  } else {
    drawChart();
  }
  drawSweepChart();
}

// ---------- Load or select data ----------
const ORIGINAL = { ...BASE, source: null }; // backup of the built-in dataset
const REQUIRED = ["InvoiceNo", "Description"];
const REVIEW_REQUIRED = ["ReviewID", "Product"];
const SCRAPED_REQUIRED = ["BuyerUsername", "Products in the Basket"];
const ITEMSET_REQUIRED = ["TransactionNo", "Items"];
const REVIEW_ITEMSET_REQUIRED = ["ReviewNo", "Items"];
const MIN_INVOICES = 2;

// CSV text -> list of rows (handles quoted cells such as "MUG, RED")
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // remove BOM
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// rows -> a dataset shaped like BASE. Throws an Error whose message tells the user how to fix the file.
function buildDataset(rows, fileName) {
  if (rows.length === 0) throw new Error("The file is empty. Choose a CSV file with a header row and review or basket records.");

  if (rows[0].length === 1 && /[;\t]/.test(rows[0][0]))
    throw new Error("The columns are not separated by commas. Save the file as \"CSV (comma delimited)\" and upload it again.");

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasInvoiceFormat = REQUIRED.every((c) => header.includes(c.toLowerCase()));
  const hasReviewFormat = REVIEW_REQUIRED.every((c) => header.includes(c.toLowerCase()));
  const hasScrapedFormat = SCRAPED_REQUIRED.every((c) => header.includes(c.toLowerCase()));
  const hasItemsetFormat = ITEMSET_REQUIRED.every((c) => header.includes(c.toLowerCase()));
  const hasReviewItemsetFormat = REVIEW_ITEMSET_REQUIRED.every((c) => header.includes(c.toLowerCase()));
  if (!hasInvoiceFormat && !hasReviewFormat && !hasScrapedFormat && !hasItemsetFormat && !hasReviewItemsetFormat) {
    throw new Error("Could not identify a product-basket layout. Use TransactionNo + Items, ReviewNo + Items, ReviewID + Product, InvoiceNo + Description, or BuyerUsername + Products in the Basket. Your file has: " + rows[0].map((h) => h.trim()).join(", "));
  }

  const iDate = header.indexOf("date");
  const iBuyer = header.indexOf("buyerusername");
  const iInv = hasReviewFormat ? header.indexOf("reviewid") : hasInvoiceFormat ? header.indexOf("invoiceno") : hasItemsetFormat ? header.indexOf("transactionno") : hasReviewItemsetFormat ? header.indexOf("reviewno") : -1;
  const iDesc = hasReviewFormat ? header.indexOf("product") : hasInvoiceFormat ? header.indexOf("description") : (hasItemsetFormat || hasReviewItemsetFormat) ? header.indexOf("items") : header.indexOf("products in the basket");
  const iQty = header.indexOf("quantity"), iPrice = header.indexOf("unitprice");
  const iStock = header.indexOf("stockcode");
  const data = rows.slice(1);
  if (data.length === 0) throw new Error("The file has a header but no review or basket records. Add your data below the header row.");

  const st = { raw: data.length, missing: 0, cancel: 0, badqp: 0, nonprod: 0, valid: 0, customers: 0 };
  const invoices = new Map(); // invoice -> set of product names
  data.forEach((r, rowNumber) => {
    const inv = hasScrapedFormat ? ((r[iBuyer] || "").trim() + "|" + (iDate >= 0 ? (r[iDate] || "").trim() : "row-" + rowNumber)) : (r[iInv] || "").trim();
    const desc = (r[iDesc] || "").trim().toUpperCase();
    if (!inv || !desc) { st.missing++; return; }
    if (hasInvoiceFormat && /^c/i.test(inv)) { st.cancel++; return; }
    if ((iQty >= 0 && !(+r[iQty] > 0)) || (iPrice >= 0 && !(+r[iPrice] > 0))) { st.badqp++; return; }
    if (iStock >= 0 && !/^\d/.test((r[iStock] || "").trim())) { st.nonprod++; return; } // postage, fees, etc.
    st.valid++;
    if (!invoices.has(inv)) invoices.set(inv, new Set());
    // Scraped review exports may place multiple products in one quoted cell.
    const products = (hasScrapedFormat || hasItemsetFormat || hasReviewItemsetFormat) ? desc.split(/\s*[;|]\s*/).filter(Boolean) : [desc];
    products.forEach((product) => invoices.get(inv).add(product));
  });

  const N = invoices.size;
  if (N < MIN_INVOICES)
    throw new Error("Only " + N + " valid baskets were found after cleaning (" + st.valid + " valid rows of " + st.raw +
      "). At least " + MIN_INVOICES + " are needed. Check the review or basket ID and product fields.");

  // Keep all products here. The Settings page applies the user's feature limit.
  const freq = new Map();
  invoices.forEach((set) => set.forEach((d) => freq.set(d, (freq.get(d) || 0) + 1)));
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]);
  const index = new Map(top.map(([name], i) => [name, i]));

  const baskets = [...invoices.values()].map((set) =>
    [...set].filter((d) => index.has(d)).map((d) => index.get(d)).sort((x, y) => x - y));

  st.N = N;
  st.products = freq.size;
  st.avgbasket = +([...invoices.values()].reduce((t, s) => t + s.size, 0) / N).toFixed(1);

  return {
    st,
    items: top.map((t) => t[0]),
    counts: top.map((t) => t[1]),
    baskets,
    N,
    val: {},
    source: fileName,
    recordType: (hasInvoiceFormat || hasItemsetFormat) ? "transactions" : "reviews"
  };
}

// swap the data in and redraw every page that uses it
function useDataset(d) {
  fullDataset = d;
  Object.assign(BASE, datasetWithFeatureLimit(fullDataset));
  fillSettingsForm();
  sweep = null; // the validation table must be rebuilt for the new data
  renderSummary();
  renderTransactions();
  renderProducts();
  runApriori(); // redraws Dashboard, Recommendations, Report, run summary, checks
  drawChart();
}

function showDataMsg(text, ok) {
  $("dmsg").style.color = ok ? "var(--grn)" : "var(--red)";
  $("dmsg").textContent = text;
}

$("dsel").onchange = () => {
  // The native input is deliberately kept hidden: the styled button below is
  // the only file picker, avoiding duplicate "Choose file" controls.
  $("dfile").hidden = true;
  $("file-trigger").hidden = $("dsel").value !== "upload";
  $("file-name").hidden = $("dsel").value !== "upload";
  $("dload").hidden = $("dsel").value !== "builtin";
  $("dmsg").textContent = "";
};

let loadAfterFilePick = false;
$("file-trigger").onclick = () => {
  // A file selection is the upload action: load it immediately so every
  // dataset-driven card is refreshed without requiring a second click.
  loadAfterFilePick = true;
  $("dfile").click();
};
$("quick-upload").onclick = () => {
  loadAfterFilePick = true;
  $("dsel").value = "upload";
  $("dsel").onchange();
  $("dfile").click();
};
$("dfile").onchange = () => {
  const file = $("dfile").files[0];
  $("file-name").textContent = file ? file.name : "No file selected";
  if (file && loadAfterFilePick) {
    loadAfterFilePick = false;
    location.hash = "#apriori";
    $("dload").click();
  }
};

$("dload").onclick = () => {
  if ($("dsel").value === "builtin") {
    useDataset(ORIGINAL);
    showDataMsg("Built-in SYP 500-review sample restored: " + fmt(BASE.N) + " review baskets. Your uploaded file was not saved or overwritten.", true);
    return;
  }
  const file = $("dfile").files[0];
  if (!file) { showDataMsg("No file chosen. Click \"CSV file\", pick a .csv file, then click Load data.", false); return; }
  if (!/\.csv$/i.test(file.name)) { showDataMsg("\"" + file.name + "\" is not a CSV file. Save your data as .csv and try again.", false); return; }

  const reader = new FileReader();
  reader.onerror = () => showDataMsg("The file could not be read. Try saving it again and re-upload.", false);
  reader.onload = () => {
    showDataMsg("Reading and cleaning " + file.name + ". Large files can take several seconds...", true);
    setTimeout(() => { // lets the browser show the message before the heavy work starts
      try {
        useDataset(buildDataset(parseCSV(String(reader.result)), file.name));
        showDataMsg("Loaded " + file.name + " for this session: " + fmt(BASE.N) + " " + (BASE.recordType === "reviews" ? "review" : "transaction") + " baskets, " + fmt(BASE.items.length) + " analysed products. Apriori was re-run; the SYP 500-review sample remains available.", true);
      } catch (e) {
        showDataMsg(e.message, false); // the previous data stays loaded
      }
    }, 50);
  };
  reader.readAsText(file);
};


// ---------- 12. Start ----------
window.addEventListener("hashchange", showPage);
function syncNavigationControl() {
  const mobile = window.matchMedia("(max-width: 720px)").matches;
  const open = mobile ? $("sidebar").classList.contains("open") : !document.querySelector(".app").classList.contains("sidebar-closed");
  $("menu-toggle").setAttribute("aria-expanded", String(open));
  $("menu-toggle").setAttribute("aria-label", (open ? "Close" : "Open") + " navigation");
  $("menu-toggle").textContent = open ? "Close" : "Menu";
}

$("menu-toggle").onclick = () => {
  if (window.matchMedia("(max-width: 720px)").matches) {
    $("sidebar").classList.toggle("open");
  } else {
    document.querySelector(".app").classList.toggle("sidebar-closed");
  }
  syncNavigationControl();
};
window.addEventListener("resize", syncNavigationControl);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (window.matchMedia("(max-width: 720px)").matches) $("sidebar").classList.remove("open");
    else document.querySelector(".app").classList.add("sidebar-closed");
    syncNavigationControl();
  }
});
$("psearch").oninput = renderProducts; // re-run on every keystroke
$("rsel").onchange = showRec;          // re-run when the dropdown changes
$("basket-filter").onchange = renderDashboard;
document.querySelectorAll(".preset").forEach((button) => {
  button.onclick = () => {
    settings = { ...settings, support: +button.dataset.support, confidence: +button.dataset.confidence };
    saveSettings();
    fillSettingsForm();
    runApriori();
  };
});
$("rule-search").oninput = renderRuleTable;
$("rule-sort").onchange = renderRuleTable;
$("export-rules").onclick = () => {
  const quote = (value) => '"' + String(value).replace(/"/g, '""') + '"';
  const rows = result.rules.map((r) => [names(r.A), names(r.C), pct(r.support, 4), pct(r.conf, 2), r.lift.toFixed(4)]);
  const csv = ["Antecedent,Consequent,Support,Confidence,Lift", ...rows.map((row) => row.map(quote).join(","))].join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = "party-product-association-rules.csv";
  link.click();
  URL.revokeObjectURL(link.href);
};
$("dsel").onchange();
syncNavigationControl();

loadSettings();
fullDataset = ORIGINAL;
settings.featureLimit = featureLimitFor(fullDataset);
Object.assign(BASE, datasetWithFeatureLimit(fullDataset));
renderSummary();
renderTransactions();
renderProducts();
runApriori(); // also draws the Dashboard table, Recommendations and Report
showPage();
