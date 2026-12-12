// ============================================================
// app.js - RetailIQ
// Needs data.js (BASE), apriori.js (apriori) and Chart.js (Chart)
// ============================================================

// ---------- 1. Helpers ----------
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString("en-US");
const pct = (x, digits = 1) => (x * 100).toFixed(digits) + "%";

// "WHITE HANGING HEART" -> "White Hanging Heart"
const titleCase = (s) =>
  s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\s+/g, " ").trim();

// product numbers -> readable text
const names = (list) => list.map((i) => titleCase(BASE.items[i])).join(" + ");

// ---------- 2. Settings and the Apriori run ----------
const DEFAULTS = { support: 2, confidence: 50, lift: 1.2, theme: "light" }; // support and confidence in %
let settings = { ...DEFAULTS };
let result = null;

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

  const kpis = [
    ["Transactions", fmt(BASE.N)],
    ["Products", fmt(s.products)],
    ["Avg basket size", s.avgbasket + " items"],
    ["Valid records", fmt(s.valid)],
  ];
  const kpiHtml = kpis
    .map(([label, value]) => `<div class="kpi"><b>${value}</b><span>${label}</span></div>`)
    .join("");
  $("kpis").innerHTML = kpiHtml;  // Apriori page
  $("dkpis").innerHTML = kpiHtml; // Dashboard page

  // [label, count]  (negative numbers are removed rows)
    // [label, count, why]  (negative numbers are removed rows)
  const rows = [
    ["Raw records", s.raw, "Every product line in the file."],
    ["Missing invoice, stock code or description", -s.missing, "A line with no product name cannot join a basket."],
    ["Cancelled invoices (prefix C)", -s.cancel, "Returns are not purchases."],
    ["Zero or negative quantity or price", -s.badqp, "Corrections and write-offs, not sales."],
    ["Non-product codes (postage, fees)", -s.nonprod, "Stock codes that do not start with a digit are service lines."],
    ["Valid records", s.valid, "Lines kept for the analysis."],
    ["Transaction baskets (invoices)", BASE.N, "One basket = all distinct products on one invoice."],
    ["Unique products", s.products, ""],
    ["Products analysed", BASE.items.length, "The most frequently bought products."],
  ];
  $("prep").innerHTML =
    "<tr><th>Step<th class='num'>Count<th>Why</tr>" +
    rows
      .map(([label, n, why]) => `<tr><td>${label}<td class="num">${n < 0 ? "−" + fmt(-n) : fmt(n)}<td>${why}</tr>`)
      .join("");

  // Dataset facts table (the "Dataset" card)
  const info = [
    ["Source", BASE.source ? "Uploaded file: " + BASE.source : "Chen, D. (2015). Online Retail [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5BW33"],
    ["Records", fmt(s.raw) + " rows. One row = one product line on one invoice."],
    ["Used by the model", "InvoiceNo (the basket) and Description (the product)."],
    ["Used for cleaning only", "StockCode, Quantity, UnitPrice."],
    ["Set aside, not used", "InvoiceDate, CustomerID, Country. Apriori is unsupervised, so there is no outcome label to predict." +
       (BASE.source ? "" : " CustomerID is blank on 135,080 of 541,909 rows (24.9%), so invoices, not customers, define the baskets.")],
    ...(BASE.source ? [] : [["Coverage", "1 Dec 2010 to 9 Dec 2011, 25,900 invoices, 4,372 customers, 38 countries (raw file)."]]),
    ["Encoding", "Each invoice becomes a yes/no list over the " + BASE.items.length + " most frequent products."],
    ["Scaling", "None. Apriori checks whether a product is present, not how many were bought."],
  ];
  $("dsinfo").innerHTML = info.map(([k, v]) => `<tr><td><b>${k}</b><td>${v}</tr>`).join("");
}

// ---------- 4. Dashboard: strongest associations table ----------
function renderDashboard() {
    const top = pickBundles(5); // strongest one-to-one pairs, each pair listed once

  $("dtop").innerHTML =
    "<tr><th>Rule<th class='num'>Confidence<th class='num'>Lift</tr>" +
    top
      .map(
        (r) => `<tr>
          <td>${names(r.A)} → ${names(r.C)}</td>
          <td class="num">${pct(r.conf, 0)}</td>
          <td class="num">${r.lift.toFixed(2)}</td>
        </tr>`
      )
      .join("");
}

// ---------- 5. Transactions page ----------
function renderTransactions() {
  // number of products in each basket, e.g. [1, 4, 0, 9, ...]
  const sizes = BASE.baskets.map((b) => b.length);

  const multi = sizes.filter((n) => n > 1).length;    // baskets with 2+ products
  const single = sizes.filter((n) => n === 1).length; // baskets with exactly 1 product
  const empty = sizes.filter((n) => n === 0).length; // invoices with none of the analysed products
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
    "<tr><th>Basket<th class='num'>Products<th>Items</tr>" +
    sample
      .map(([n, basket]) => {
        const first4 = basket.slice(0, 4).map((i) => titleCase(BASE.items[i])).join(", ");
        const more = basket.length > 4 ? ", +" + (basket.length - 4) + " more" : "";
        return `<tr><td>#${n}</td><td class="num">${basket.length}</td><td>${first4}${more}</td></tr>`;
      })
      .join("");

  $("tnote").textContent =
    "Counts include only the " + BASE.items.length + " most frequent products. " +
        (empty ? fmt(empty) + " invoices (" + pct(empty / BASE.N) + ") contain none of them, so the first two percentages do not add up to 100%, and those invoices count as 0 in the average. " : "") +
    "Basket numbers show the position in the cleaned data, not the invoice number.";
}

// ---------- 6. Products page ----------
function renderProducts() {
  const query = $("psearch").value.trim().toLowerCase();

  // one object per product: its name, rank and number of invoices
  const rows = BASE.items
    .map((name, i) => ({ name, rank: i + 1, invoices: BASE.counts[i] }))
    .filter((p) => p.name.toLowerCase().includes(query)) // keep matches only
    .slice(0, 50);                                        // show at most 50 rows

  $("ptable").innerHTML =
    "<tr><th>#<th>Product<th class='num'>Invoices<th class='num'>Support</tr>" +
    (rows.length
      ? rows
          .map(
            (p) => `<tr>
              <td>${p.rank}</td>
              <td>${titleCase(p.name)}</td>
              <td class="num">${fmt(p.invoices)}</td>
              <td class="num">${pct(p.invoices / BASE.N, 2)}</td>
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
  $("rsel").innerHTML = ids
    .map((i) => `<option value="${i}">${titleCase(BASE.items[i])}</option>`)
    .join("");

  showRec();
}

function showRec() {
  const rules = (recMap.get(+$("rsel").value) || [])
    .slice()
    .sort((a, b) => b.conf - a.conf) // highest confidence first
    .slice(0, 10);

  $("rout").innerHTML =
    "<tr><th>Customers also buy<th class='num'>Confidence<th class='num'>Lift<th class='num'>Support</tr>" +
    rules
      .map(
        (r) => `<tr>
          <td>${names(r.C)}</td>
          <td class="num">${pct(r.conf, 0)}</td>
          <td class="num">${r.lift.toFixed(2)}</td>
          <td class="num">${pct(r.support, 2)}</td>
        </tr>`
      )
      .join("");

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
    <h2>RetailIQ Apriori Report</h2>
       <p class="sub">${BASE.source ? "Uploaded file: " + BASE.source : "Online Retail dataset"}. Generated ${new Date().toLocaleDateString("en-US", { dateStyle: "long" })}.</p>

    <h3>1. Data preparation</h3>
    <ul class="act">
      ${li(fmt(s.raw) + " raw records were reviewed.")}
      ${li("Removed: " + fmt(s.missing) + " with missing fields, " + fmt(s.cancel) + " cancelled, " +
           fmt(s.badqp) + " with zero or negative quantity or price, " + fmt(s.nonprod) + " non-product codes.")}
      ${li(fmt(s.valid) + " valid records were grouped into " + fmt(BASE.N) +
           " invoice baskets covering " + fmt(s.products) + " products.")}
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
      ${top[1] ? li("Promote " + names(top[1].C) + " to customers buying " + names(top[1].A) + ".") : ""}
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

  if (!(support > 0 && support <= 100) || !(confidence > 0 && confidence <= 100) || !(lift >= 0)) {
    $("sstatus").textContent = "Enter a support and confidence between 0 and 100, and a lift of 0 or more.";
    return;
  }
  settings = { ...settings, support, confidence, lift };
  saveSettings();
  runApriori();
  $("sstatus").textContent = "Saved. Found " + fmt(result.rules.length) + " rules.";
};

$("sreset").onclick = () => {
  settings = { ...DEFAULTS };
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
};

$("print").onclick = () => window.print();

// ---------- 10. Dashboard: most purchased products chart ----------
let chart = null;

function drawChart() {
  const canvas = $("ch");
  if (canvas.offsetParent === null) return; // page is hidden: a hidden canvas has no size

  if (chart) chart.destroy(); // remove the old chart before drawing again
  chart = new Chart(canvas, {
    type: "bar",
    data: {
           labels: BASE.items.slice(0, 10).map((n) => { const t = titleCase(n); return t.length > 28 ? t.slice(0, 27) + "…" : t; }),
      datasets: [
        { label: "Invoices", data: BASE.counts.slice(0, 10), backgroundColor: "#128a55", borderRadius: 4 },
      ],
    },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
    },
  });
}

// ---------- Fit the Model card ----------
let lastRun = null; // { ms, when }

function renderRunSummary() {
  const rows = [
    ["Model", "Apriori (association rule mining)"],
    ["Settings", "Min support " + settings.support + "%, confidence " + settings.confidence + "%, lift " + settings.lift + ", itemsets up to 3 products"],
    ["Records used", fmt(BASE.N) + " baskets (invoices), " + fmt(BASE.items.length) + " products"],
    ["Output", fmt(result.sets.length) + " frequent itemsets, " + fmt(result.rules.length) + " association rules"],
    ["Run time", lastRun.ms.toFixed(0) + " ms, finished " + lastRun.when.toLocaleTimeString()],
  ];
  $("runsum").innerHTML = rows.map(([k, v]) => `<tr><td><b>${k}</b><td>${v}</tr>`).join("");

  // one-line caption on the Dashboard: ties the dashboard to this run
  $("dcap").textContent =
    "Apriori run: " + fmt(BASE.N) + " baskets, min support " + settings.support + "%, confidence " +
    settings.confidence + "%, lift " + settings.lift + " → " + fmt(result.rules.length) + " rules.";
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
  settings = { ...settings, support, confidence, lift };
  saveSettings();
  fillSettingsForm(); // keeps this card and the Settings page in step
  runApriori();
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
    "<b>Minimum support (now " + cur + "%)</b> is the smallest share of invoices that must contain a product or " +
    "product combination for it to be considered. At " + cur + "% a combination must appear in at least " +
    fmt(Math.ceil(BASE.N * cur / 100 - 1e-9)) + " of " + fmt(BASE.N) + " invoices. " +
    "A low value finds more rules but includes rare pairs that may be coincidence; a high value keeps only " +
    "popular combinations and can miss useful niche ones. " +
    (BASE.source ? "" : "The default of 2% was chosen because it leaves a manageable list of rules, each backed by hundreds of invoices, while 5% leaves none.");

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
    "The invoices were split into a first half and a second half (file order). Apriori was run on each half with " +
    "the current settings. A rule that appears in both halves is a pattern, not a quirk of one period. " +
    "First half: " + fmt(ra.rules.length) + " rules. Second half: " + fmt(rb.rules.length) + " rules. " +
    "Found in both: " + fmt(held) + (ra.rules.length ? " (" + pct(heldPct, 0) + " of the first-half rules)." : ".");

  const top = pickBundles(5);
  const liftIn = (m, r) => (m.has(ruleKey(r)) ? m.get(ruleKey(r)).lift.toFixed(2) : "below threshold");
  $("chk-top").innerHTML =
    "<tr><th>Top rules<th class='num'>Invoices<th class='num'>Lift, all<th class='num'>Lift, 1st half<th class='num'>Lift, 2nd half</tr>" +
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
    "and the data is one retailer's invoices (many buyers are wholesalers), so test any bundle or promotion on real " +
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
  if (sweepChart) sweepChart.destroy();
  sweepChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: sweep.map((x) => x.s * 100 + "%"),
      datasets: [{ label: "Rules found", data: sweep.map((x) => x.rules), backgroundColor: "#128a55", borderRadius: 4 }],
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
  dashboard: "Dashboard",
  transactions: "Transactions",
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
  $("crumb").textContent = PAGE_TITLES[page];
  drawChart();
  drawSweepChart();
}

// ---------- Load or select data ----------
const ORIGINAL = { ...BASE, source: null }; // backup of the built-in dataset
const REQUIRED = ["InvoiceNo", "Description"];
const TOP_PRODUCTS = 200;
const MIN_INVOICES = 50;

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
  if (rows.length === 0) throw new Error("The file is empty. Choose a CSV file with a header row and transaction rows.");

  if (rows[0].length === 1 && /[;\t]/.test(rows[0][0]))
    throw new Error("The columns are not separated by commas. Save the file as \"CSV (comma delimited)\" and upload it again.");

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((c) => !header.includes(c.toLowerCase()));
  if (missing.length)
    throw new Error("Missing column: " + missing.join(", ") + ". Your file has: " + rows[0].map((h) => h.trim()).join(", ") +
      ". Add the missing column to the header row, spelled exactly " + missing.join(" and ") + ", then upload again.");

  const iInv = header.indexOf("invoiceno"), iDesc = header.indexOf("description");
  const iQty = header.indexOf("quantity"), iPrice = header.indexOf("unitprice");
  const iStock = header.indexOf("stockcode");
  const data = rows.slice(1);
  if (data.length === 0) throw new Error("The file has a header but no transaction rows. Add your data below the header row.");

  const st = { raw: data.length, missing: 0, cancel: 0, badqp: 0, nonprod: 0, valid: 0, customers: 0 };
  const invoices = new Map(); // invoice -> set of product names
  data.forEach((r) => {
    const inv = (r[iInv] || "").trim();
    const desc = (r[iDesc] || "").trim().toUpperCase();
    if (!inv || !desc) { st.missing++; return; }
    if (/^c/i.test(inv)) { st.cancel++; return; }
    if ((iQty >= 0 && !(+r[iQty] > 0)) || (iPrice >= 0 && !(+r[iPrice] > 0))) { st.badqp++; return; }
    if (iStock >= 0 && !/^\d/.test((r[iStock] || "").trim())) { st.nonprod++; return; } // postage, fees, etc.
    st.valid++;
    if (!invoices.has(inv)) invoices.set(inv, new Set());
    invoices.get(inv).add(desc);
  });

  const N = invoices.size;
  if (N < MIN_INVOICES)
    throw new Error("Only " + N + " valid invoices were found after cleaning (" + st.valid + " valid rows of " + st.raw +
      "). At least " + MIN_INVOICES + " are needed. Check that InvoiceNo and Description are filled in, and that Quantity and UnitPrice are above 0.");

  // keep the most frequent products
  const freq = new Map();
  invoices.forEach((set) => set.forEach((d) => freq.set(d, (freq.get(d) || 0) + 1)));
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_PRODUCTS);
  const index = new Map(top.map(([name], i) => [name, i]));

  const baskets = [...invoices.values()].map((set) =>
    [...set].filter((d) => index.has(d)).map((d) => index.get(d)).sort((x, y) => x - y));

  st.N = N;
  st.products = freq.size;
  st.avgbasket = +([...invoices.values()].reduce((t, s) => t + s.size, 0) / N).toFixed(1);

  return { st, items: top.map((t) => t[0]), counts: top.map((t) => t[1]), baskets, N, val: {}, source: fileName };
}

// swap the data in and redraw every page that uses it
function useDataset(d) {
  Object.assign(BASE, d);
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
  $("dfile").hidden = $("dsel").value !== "upload";
  $("dmsg").textContent = "";
};

$("dload").onclick = () => {
  if ($("dsel").value === "builtin") {
    useDataset(ORIGINAL);
    showDataMsg("Built-in sample loaded: " + fmt(BASE.N) + " invoices.", true);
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
        showDataMsg("Loaded " + file.name + ": " + fmt(BASE.N) + " invoices, " + fmt(BASE.items.length) + " products. Apriori was re-run.", true);
      } catch (e) {
        showDataMsg(e.message, false); // the previous data stays loaded
      }
    }, 50);
  };
  reader.readAsText(file);
};


// ---------- 12. Start ----------
window.addEventListener("hashchange", showPage);
$("psearch").oninput = renderProducts; // re-run on every keystroke
$("rsel").onchange = showRec;          // re-run when the dropdown changes

renderSummary();
renderTransactions();
renderProducts();
loadSettings();
runApriori(); // also draws the Dashboard table, Recommendations and Report
showPage();