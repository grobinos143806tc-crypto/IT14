// Intersect two sorted lists of transaction ids
function intersect(a, b) {
  const result = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] < b[j]) i++;
    else if (a[i] > b[j]) j++;
    else { result.push(a[i]); i++; j++; }
  }
  return result;
}

// baskets: list of baskets (each a list of product numbers); N: number of invoices
// minSup, minConf: 0-1; minLift: number; maxLen: biggest itemset size
function apriori(baskets, N, nItems, minSup, minConf, minLift, maxLen = 3) {
  // 1. For each product, list the transactions that contain it
  const tidLists = Array.from({ length: nItems }, () => []);
  baskets.forEach((basket, tid) => basket.forEach((item) => tidLists[item].push(tid)));

  const minCount = Math.ceil(minSup * N - 1e-9);
  const supportOf = new Map();
  const sets = [];

  // 2. Frequent 1-item sets
  let level = [];
  for (let i = 0; i < nItems; i++) {
    if (tidLists[i].length >= minCount) level.push({ items: [i], tids: tidLists[i] });
  }

  // 3. Grow itemsets one product at a time
  for (let size = 1; size <= maxLen && level.length; size++) {
    level.forEach((x) => {
      const support = x.tids.length / N;
      supportOf.set(x.items.join(), support);
      sets.push({ items: x.items, support, n: x.tids.length });
    });
    if (size === maxLen) break;

    const next = [];
    for (let a = 0; a < level.length; a++) {
      for (let b = a + 1; b < level.length; b++) {
        const A = level[a].items, B = level[b].items;
        let canJoin = true;
        for (let q = 0; q < size - 1; q++) if (A[q] !== B[q]) { canJoin = false; break; }
        if (!canJoin) break;
        const tids = intersect(level[a].tids, level[b].tids);
        if (tids.length >= minCount) next.push({ items: [...A, B[size - 1]], tids });
      }
    }
    level = next;
  }

  // 4. Turn each itemset into rules "A -> C"
  const rules = [];
  sets.filter((s) => s.items.length > 1).forEach((s) => {
    const n = s.items.length;
    for (let mask = 1; mask < (1 << n) - 1; mask++) {
      const A = [], C = [];
      s.items.forEach((item, i) => ((mask >> i) & 1 ? A : C).push(item));
      const conf = s.support / supportOf.get(A.join());
      const lift = conf / supportOf.get(C.join());
      if (conf >= minConf - 1e-12 && lift >= minLift - 1e-12) {
        rules.push({ A, C, support: s.support, n: s.n, conf, lift });
      }
    }
  });

  return { sets, rules };
}