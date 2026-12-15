import { POLICIES, benchmark, initialState, orderCost, replay, settle, suggestedOrder, sum } from './engine.mjs';

const $ = (id) => document.getElementById(id);
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const money = (pence) => pounds.format(pence / 100);
const date = (iso) => dates.format(new Date(iso));
const number = (units) => units.toLocaleString('en-GB');
const rate = (sold, demand) => demand ? `${(100 * sold / demand).toFixed(1)}%` : '—';
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const storageKey = 'stockroom-stakes-v1';
const tourSeenKey = 'stockroom-stakes-tour-seen';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const tourScenes = Array.from(document.querySelectorAll('.tour-scene'));
const lastTourScene = tourScenes.length - 1;

let data;
let scenario;
let state;
let draft;
let policy = 'model';
let tourAnimation;

function announce(message, show = false) {
  $('notice').textContent = message;
  $('notice').classList.toggle('visually-hidden', !show);
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      version: data.dataVersion, scenario: scenario.id, orders: state.ledger.map((week) => week.orders),
    }));
  } catch {
    announce('Browser storage is unavailable. Keep this tab open to continue your season.', true);
  }
}

function setupOrder() {
  const week = data.weeks[state.ledger.length];
  draft = week ? suggestedOrder(data.products, state.stock, week[policy], scenario.budget) : [];
}

function renderScoreboard() {
  const stats = [
    ['Season contribution', money(state.net), 'After inventory costs'],
    ['Order fill rate', rate(state.sold, state.requested), `${number(state.sold)} units sold`],
    ['Missed units', number(state.requested - state.sold), 'Sales lost to stockouts'],
    ['Units on hand', number(sum(state.stock)), 'Available for the next order'],
  ];
  $('scoreboard').innerHTML = stats.map(([label, value, note]) =>
    `<article class="metric"><p>${label}</p><strong>${value}</strong><span>${note}</span></article>`
  ).join('');
}

function renderDesk() {
  const current = state.ledger.length;
  const week = data.weeks[current];
  renderScoreboard();
  $('timeline').innerHTML = `<ol class="timeline">${data.weeks.map((entry, index) => {
    const status = index < current ? 'Closed' : index === current ? 'Buying' : 'Upcoming';
    return `<li class="${status.toLowerCase()}" ${index === current ? 'aria-current="step"' : ''}>
      <span class="timeline-dot" aria-hidden="true"></span><span>${date(entry.date)}</span><small>${status}</small></li>`;
  }).join('')}</ol>`;

  if (week) {
    $('week-label').textContent = `WEEK ${current + 1} OF ${data.weeks.length} · ${date(week.date).toUpperCase()}`;
    $('order-title').textContent = 'Purchase order';
    $('order-hint').textContent = `${data.products.length} products`;
    $('order-content').innerHTML = `
      <div class="order-tools"><label for="policy">Order suggestion</label>
        <select id="policy">${Object.entries(POLICIES).map(([id, label]) =>
          `<option value="${id}" ${id === policy ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <button type="button" class="secondary" id="prefill">Apply suggestion</button></div>
      <div class="scroll-table order-table" tabindex="0" role="region" aria-label="Purchase order products">
        <table><thead><tr><th scope="col">Product</th><th scope="col">On hand</th><th scope="col">Forecast</th>
          <th scope="col" class="unit-cost">Buy cost</th><th scope="col">Buy units</th></tr></thead>
        <tbody>${data.products.map((item, i) => `<tr>
          <th scope="row">${escape(item.name)}<span class="sku">${escape(item.id)} · ${money(item.price)} retail</span>
            <span class="mobile-cost">${money(item.cost)} buy cost</span></th>
          <td>${number(state.stock[i])}</td><td>${number(week[policy][i])}</td>
          <td class="unit-cost">${money(item.cost)}</td><td><input class="quantity" data-index="${i}" type="number" min="0" step="1"
            value="${draft[i]}" inputmode="numeric" aria-label="Units to buy for ${escape(item.name)}"></td>
        </tr>`).join('')}</tbody></table>
      </div>`;
    $('order-controls').innerHTML = `<div class="order-actions">
        <div class="spend-line"><p id="order-spend"></p><span>of ${money(scenario.budget)}</span></div>
        <progress id="budget-meter" max="${scenario.budget}" aria-label="Budget used"></progress>
        <p class="small" id="order-message" aria-live="polite"></p>
        <button class="primary" type="button" id="commit">Lock order &amp; reveal sales <span aria-hidden="true">→</span></button>
      </div>`;
    updateSpend();
  } else {
    $('order-controls').replaceChildren();
    $('week-label').textContent = 'FINAL RESULTS';
    $('order-title').textContent = 'Season closed';
    $('order-hint').textContent = 'Remaining inventory liquidated';
    $('order-content').innerHTML = `<div class="closed-results"><p>Your contribution was <strong>${money(state.net)}</strong> with a <strong>${rate(state.sold, state.requested)}</strong> fill rate.</p>
      <h3>Same season, same budget</h3>${strategyTable(true)}
      <button class="secondary" type="button" id="export">Download season ledger</button></div>`;
  }
  renderLedger();
}

function updateSpend() {
  const valid = draft.every((quantity) => Number.isSafeInteger(quantity) && quantity >= 0);
  const cost = valid ? orderCost(data.products, draft) : 0;
  $('order-spend').textContent = valid ? money(cost) : 'Invalid order';
  $('budget-meter').value = cost;
  $('commit').disabled = !valid || cost > scenario.budget;
  $('order-controls').classList.toggle('invalid-order', $('commit').disabled);
  $('order-message').textContent = !valid ? 'Use whole, nonnegative quantities.'
    : cost > scenario.budget ? `${money(cost - scenario.budget)} over budget`
    : `${money(scenario.budget - cost)} left to spend`;
}

function renderLedger() {
  const last = state.ledger.at(-1);
  $('journal').hidden = !last;
  if (!last) {
    $('dispatch').innerHTML = '<p class="empty">Lock your first order to see sales and stockouts here.</p>';
    return;
  }
  const missed = last.items.map((item, index) => ({ ...item, index })).sort((a, b) => b.missed - a.missed)[0];
  $('dispatch').innerHTML = `<div class="recap"><p>Week of ${date(last.date)}</p>
    <strong>${money(last.net)}</strong><span>Weekly contribution</span>
    <p>${missed.missed ? `${escape(data.products[missed.index].name)} had the largest shortfall at ${number(missed.missed)} units.`
      : 'You met all recorded sales this week.'}</p></div>`;
  $('journal').innerHTML = `<header class="section-head"><h2>Season ledger</h2></header>
    <div class="journal-body">${[...state.ledger].reverse().map((entry) => `<details ${entry === last ? 'open' : ''}>
      <summary><span>Week of ${date(entry.date)}</span><span>${money(entry.net)} contribution</span></summary>
      <p class="small">Sales ${money(entry.revenue)} · Purchases ${money(entry.purchase)} · Holding ${money(entry.holding)} · Liquidation ${money(entry.salvage)}</p>
      <div class="scroll-table" tabindex="0" role="region" aria-label="Sales for ${date(entry.date)}">
        <table><thead><tr><th scope="col">Product</th><th scope="col">Bought</th><th scope="col">Recorded</th><th scope="col">Sold</th><th scope="col">Missed</th><th scope="col">Left over</th></tr></thead>
        <tbody>${entry.items.map((item, i) => `<tr><th scope="row">${escape(data.products[i].name)}</th>
          <td>${number(entry.orders[i])}</td><td>${number(item.demand)}</td><td>${number(item.sold)}</td>
          <td>${number(item.missed)}</td><td>${number(item.remaining)}</td></tr>`).join('')}</tbody></table></div>
    </details>`).join('')}</div>`;
}

function strategyTable(includePlayer) {
  const strategies = Object.entries(POLICIES).map(([policyId, label]) => [label, benchmark(data, scenario.budget, policyId)]);
  if (includePlayer) strategies.push(['Your buying desk', state]);
  strategies.sort((a, b) => b[1].net - a[1].net);
  return `<div class="scroll-table" tabindex="0" role="region" aria-label="Strategy comparison">
    <table><thead><tr><th scope="col">Strategy</th><th scope="col">Contribution</th><th scope="col">Fill rate</th><th scope="col">Missed units</th></tr></thead>
    <tbody>${strategies.map(([label, result]) => `<tr><th scope="row">${label}</th><td>${money(result.net)}</td>
      <td>${rate(result.sold, result.requested)}</td><td>${number(result.requested - result.sold)}</td></tr>`).join('')}</tbody></table></div>`;
}

function renderHistory() {
  const product = Number($('history-product').value);
  const observations = data.history.slice(-26);
  const maximum = Math.max(1, ...observations.map((week) => week.units[product]));
  $('history-chart').innerHTML = `<div class="chart-scale" aria-hidden="true">${number(maximum)} units</div>
    <div class="bars" aria-hidden="true">${observations.map((week) =>
    `<span title="${date(week.date)}: ${number(week.units[product])} units" style="--height:${100 * week.units[product] / maximum}%"></span>`).join('')}</div>
    <div class="chart-labels"><span>${date(observations[0].date)} 2011</span><span>${date(observations.at(-1).date)} 2011</span></div>
    <details><summary>View weekly values</summary><ul class="history-values">${observations.map((week) =>
      `<li>${date(week.date)}: ${number(week.units[product])} units</li>`).join('')}</ul></details>`;
}

function renderResearch() {
  const { validation, replay: heldOut } = data.study;
  const methods = ['recent', 'seasonal', 'model'];
  const improvement = (1 - heldOut.mae.model / heldOut.mae.recent) * 100;
  $('analysis').innerHTML = `
    <div class="research-grid">
      <section class="panel"><header class="section-head"><div><p class="eyebrow">HISTORICAL SALES</p><h2>Demand before the holiday buy</h2></div></header>
        <div class="research-body"><label for="history-product">Product</label>
          <select id="history-product">${data.products.map((product, i) => `<option value="${i}">${escape(product.name)}</option>`).join('')}</select>
          <div id="history-chart"></div></div></section>
      <section class="panel"><header class="section-head"><div><p class="eyebrow">FORECAST ACCURACY</p><h2>How close were the forecasts?</h2></div></header>
        <div class="research-body">
          <div class="finding"><strong>${improvement.toFixed(1)}%</strong><p>Lower holiday forecast error with the median model compared with the four-week average.</p></div>
          <p>Mean absolute error in units per product-week.</p>
          <div class="scroll-table" tabindex="0" role="region" aria-label="Forecast accuracy">
          <table><thead><tr><th scope="col">Method</th><th scope="col">Validation</th><th scope="col">Holiday replay</th></tr></thead>
          <tbody>${methods.map((id) => `<tr><th scope="row">${POLICIES[id]}</th><td>${validation.mae[id]}</td><td>${heldOut.mae[id]}</td></tr>`).join('')}</tbody></table></div>
          <p>The buffer covered ${(100 * heldOut.bufferCoverage).toFixed(1)}% of recorded product-weeks before applying order budgets.</p>
          <details><summary>Holiday error by product</summary><div class="scroll-table" tabindex="0" role="region" aria-label="Forecast error by product">
          <table><thead><tr><th scope="col">Product</th><th scope="col">Recent</th><th scope="col">Seasonal</th><th scope="col">Model</th></tr></thead><tbody>
            ${data.products.map((p) => `<tr><th scope="row">${escape(p.name)}</th>${methods.map((id) => `<td>${heldOut.byProduct[p.id][id]}</td>`).join('')}</tr>`).join('')}
          </tbody></table></div></details></div></section>
    </div>
    <section class="panel research-results"><header class="section-head"><div><p class="eyebrow">SIMULATED ECONOMICS</p><h2>Which buying policy paid off?</h2></div></header>
      <div class="research-body"><p>${escape(scenario.name)} · ${money(scenario.budget)} per week. All strategies face the same prices, costs, and recorded sales.</p>
      ${strategyTable(state.ledger.length === data.weeks.length)}
      <p>Historical sales stand in for demand. Wholesale costs, storage costs, and liquidation values are scenario assumptions.</p></div></section>`;
  renderHistory();
  $('history-product').addEventListener('change', renderHistory);
}

const viewCopy = {
  welcome: ['Run the holiday shop', 'You have eight weeks to stock a gift shop. How much should you buy before you know what will sell?'],
  desk: ['The holiday buy', 'Order stock before each sales reveal and see how your decisions affect cash, fill rate, and leftover inventory.'],
  analysis: ['Inside the forecast', 'Explore past sales, compare forecast accuracy, and see how four buying strategies handled the same holiday season.'],
};

function updateTourControls() {
  const paused = tourAnimation?.playState === 'paused';
  $('tour-visual').classList.toggle('tour-paused', paused);
  $('tour-playback').hidden = reducedMotion.matches;
  $('tour-playback').textContent = tourAnimation ? (paused ? 'Resume tour' : 'Pause tour') : 'Replay tour';
  $('start-label').textContent = tourAnimation ? 'Skip to buying desk' : (state.ledger.length ? 'Resume season' : 'Start buying');
}

function showTourScene(index, play = false) {
  if (tourAnimation) {
    tourAnimation.onfinish = null;
    tourAnimation.cancel();
    tourAnimation = undefined;
  }
  tourScenes.forEach((scene, position) => { scene.hidden = position !== index; });
  $('tour-visual').classList.toggle('tour-running', play);
  const progress = $('tour-fill');
  const end = `scaleX(${index / lastTourScene})`;
  progress.style.transform = end;
  if (play) {
    const start = `scaleX(${Math.max(0, index - 1) / lastTourScene})`;
    tourAnimation = progress.animate([{ transform: start }, { transform: end }], {
      duration: index === 0 ? 1_400 : 5_000,
    });
    tourAnimation.onfinish = () => {
      const hasNextScene = index < lastTourScene;
      showTourScene(hasNextScene ? index + 1 : index, hasNextScene);
    };
  }
  updateTourControls();
}

function chooseView(view, moveFocus = true) {
  if (view !== 'welcome' && tourAnimation) showTourScene(lastTourScene);
  if (view === 'desk' && moveFocus) {
    try {
      localStorage.setItem(tourSeenKey, '1');
    } catch {
      // Play can continue when the browser blocks persistent storage.
    }
  }
  for (const name of Object.keys(viewCopy)) {
    $(name).hidden = view !== name;
    if (view === name) $(`${name}-tab`).setAttribute('aria-current', 'page');
    else $(`${name}-tab`).removeAttribute('aria-current');
  }
  const [title, description] = viewCopy[view];
  $('view-title').textContent = title;
  $('view-description').textContent = description;
  $('view-period').textContent = view === 'analysis' ? 'FORECASTS & BUYING POLICIES' : 'UK GIFT RETAIL · OCT–NOV 2011';
  if (view === 'analysis') renderResearch();
  if (view === 'welcome') updateTourControls();
  if (moveFocus) $('view-title').focus();
}

function reset(nextScenario) {
  scenario = nextScenario;
  state = initialState(data.products);
  $('scenario').value = scenario.id;
  announce('');
  setupOrder();
  save();
  renderDesk();
  if (!$('analysis').hidden) renderResearch();
}

function downloadLedger() {
  const headings = 'Week,Revenue GBP,Purchase GBP,Holding GBP,Liquidation GBP,Contribution GBP,Units sold,Recorded units';
  const rows = state.ledger.map((entry) => [
    entry.date, ...[entry.revenue, entry.purchase, entry.holding, entry.salvage, entry.net].map((value) => (value / 100).toFixed(2)),
    sum(entry.items.map((item) => item.sold)), sum(entry.items.map((item) => item.demand)),
  ].join(','));
  const url = URL.createObjectURL(new Blob([[headings, ...rows].join('\n') + '\n'], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'stockroom-season.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

async function boot() {
  const response = await fetch('./data/season.json');
  if (!response.ok) throw new Error('Season data was unavailable.');
  data = await response.json();
  scenario = data.scenarios[0];
  state = initialState(data.products);
  let tourSeen = false;
  try {
    tourSeen = localStorage.getItem(tourSeenKey) === '1';
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.version === data.dataVersion) {
      const previous = data.scenarios.find((entry) => entry.id === saved.scenario);
      if (previous) {
        state = replay(data, previous.budget, saved.orders);
        scenario = previous;
      }
    }
  } catch {
    announce('Saved progress could not be loaded. A fresh season is ready.', true);
  }
  $('scenario').innerHTML = data.scenarios.map((entry) =>
    `<option value="${entry.id}">${escape(entry.name)} · ${money(entry.budget)}</option>`).join('');
  $('scenario').value = scenario.id;
  $('scenario').disabled = false;
  $('restart').disabled = false;
  $('scenario').addEventListener('change', () => {
    const selection = data.scenarios.find((entry) => entry.id === $('scenario').value);
    if (state.ledger.length && !window.confirm('Switch budgets and start a new season?')) {
      $('scenario').value = scenario.id;
      return;
    }
    reset(selection);
  });
  $('restart').addEventListener('click', () => {
    if (!state.ledger.length || window.confirm('Restart and clear the current season?')) reset(scenario);
  });
  for (const view of Object.keys(viewCopy)) {
    $(`${view}-tab`).addEventListener('click', () => chooseView(view));
  }
  $('start-season').disabled = false;
  $('start-season').addEventListener('click', () => chooseView('desk'));
  $('tour-playback').addEventListener('click', () => {
    if (!tourAnimation) showTourScene(0, true);
    else {
      if (tourAnimation.playState === 'paused') tourAnimation.play();
      else tourAnimation.pause();
      updateTourControls();
    }
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) showTourScene(lastTourScene);
    else updateTourControls();
  });
  $('order-content').addEventListener('change', (event) => {
    if (event.target.id !== 'policy') return;
    policy = event.target.value;
    renderDesk();
    $('policy').focus();
  });
  $('order-content').addEventListener('input', (event) => {
    if (!event.target.matches('.quantity')) return;
    draft[Number(event.target.dataset.index)] = event.target.value === '' ? NaN : Number(event.target.value);
    updateSpend();
  });
  $('desk').addEventListener('click', (event) => {
    const action = event.target.closest('button')?.id;
    if (action === 'prefill') {
      setupOrder();
      renderDesk();
      $('prefill').focus();
    }
    if (action === 'commit') {
      state = settle(data, state, draft, scenario.budget);
      announce(`Sales revealed for the week of ${date(state.ledger.at(-1).date)}.`);
      setupOrder();
      save();
      renderDesk();
      $('order-title').focus();
    }
    if (action === 'export') downloadLedger();
  });
  setupOrder();
  renderDesk();
  const returning = tourSeen || state.ledger.length > 0;
  const autoplay = !returning && !reducedMotion.matches;
  showTourScene(autoplay ? 0 : lastTourScene, autoplay);
  chooseView(returning ? 'desk' : 'welcome', false);
}

boot().catch((error) => {
  console.error(error);
  announce('Season data could not load. Open the app through the local server in the README.', true);
});
