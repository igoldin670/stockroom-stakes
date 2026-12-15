import { POLICIES, itemSales, benchmark, initialState, orderCost, replay, settle, suggestedOrder, sum } from './engine.mjs';
import { highlight, clearHighlight } from './tour.mjs';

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
let data;
let scenario;
let state;
let draft;
let policy = 'model';
let tourStep = 0;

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

function renderDesk(current = state.ledger.length, order = draft) {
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
            value="${order[i]}" inputmode="numeric" aria-label="Units to buy for ${escape(item.name)}"></td>
        </tr>`).join('')}</tbody></table>
      </div>`;
    $('order-controls').innerHTML = `<div class="order-actions">
        <div class="spend-line"><p id="order-spend"></p><span>of ${money(scenario.budget)}</span></div>
        <progress id="budget-meter" max="${scenario.budget}" aria-label="Budget used"></progress>
        <p class="small" id="order-message" aria-live="polite"></p>
        <button class="primary" type="button" id="commit">Lock order &amp; reveal sales</button>
      </div>`;
    updateSpend(order);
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

function updateSpend(order = draft) {
  const valid = order.every((quantity) => Number.isSafeInteger(quantity) && quantity >= 0);
  const cost = valid ? orderCost(data.products, order) : 0;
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
      <section class="panel"><header class="section-head"><div><h2>Weekly sales before the season</h2></div></header>
        <div class="research-body"><label for="history-product">Product</label>
          <select id="history-product">${data.products.map((product, i) => `<option value="${i}">${escape(product.name)}</option>`).join('')}</select>
          <div id="history-chart"></div></div></section>
      <section class="panel"><header class="section-head"><div><h2>Forecast accuracy</h2></div></header>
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
    <section class="panel research-results"><header class="section-head"><div><h2>Buying strategies</h2></div></header>
      <div class="research-body"><p>${escape(scenario.name)} · ${money(scenario.budget)} per week. All strategies face the same prices, costs, and recorded sales.</p>
      ${strategyTable(state.ledger.length === data.weeks.length)}
      <p>Historical sales stand in for demand. Wholesale costs, storage costs, and liquidation values are scenario assumptions.</p></div></section>`;
  renderHistory();
  $('history-product').addEventListener('change', renderHistory);
}

const viewCopy = {
  welcome: [],
  desk: ['Buying desk', 'Stock eight products each week. Keep your order within budget, then reveal the recorded sales.'],
  analysis: ['Research', 'Explore historical sales and compare four buying strategies over the same eight weeks.'],
};

// Illustrative quantities and prices, in pence. Each retry faces the same demand.
const practiceProduct = { cost: 160, price: 295, holding: 5 };
const practiceBudget = 25000;
const practiceDemand = 120;
const maximum = Math.floor(practiceBudget / practiceProduct.cost);
const quantity = $('practice-quantity');
const slider = $('practice-slider');

function seasonLabel() {
  if (state.ledger.length === data.weeks.length) return 'View season results';
  if (state.ledger.length) return 'Resume season';
  return $('practice-result').hidden ? 'Skip to the season' : 'Start the season';
}

function pricePracticeOrder() {
  const units = quantity.valueAsNumber;
  const valid = quantity.validity.valid && Number.isSafeInteger(units);
  const cost = units * practiceProduct.cost;
  if (valid) slider.value = units;
  slider.style.setProperty('--amount', `${100 * slider.value / maximum}%`);
  $('practice-cost').textContent = valid ? money(cost) : '—';
  $('practice-left').textContent = valid ? money(practiceBudget - cost) : '—';
  $('practice-buy').disabled = !valid;
  if (tourStep === 2) $('tour-next').disabled = !valid;
  $('fewer').disabled = valid && units === 0;
  $('more').disabled = valid && units === maximum;
  $('practice-error').hidden = valid;
  $('practice-error').textContent = valid ? '' : `Enter a whole number from 0 to ${maximum} to stay within £250.`;
  quantity.setAttribute('aria-invalid', String(!valid));
  return valid;
}

function adjustPracticeOrder(change) {
  const current = quantity.validity.valid ? quantity.valueAsNumber : Number(slider.value);
  quantity.value = Math.max(0, Math.min(maximum, current + change));
  pricePracticeOrder();
}

function revealPractice(event) {
  event.preventDefault();
  if (tourStep && tourStep !== 4) return;
  if (!pricePracticeOrder()) return;
  const units = quantity.valueAsNumber;
  const sale = itemSales(practiceProduct, units, practiceDemand);
  const cost = units * practiceProduct.cost;
  let headline = 'A perfect order.';
  let explanation = 'You stocked exactly what shoppers wanted. Every candle holder sold.';
  if (sale.missed) {
    headline = `${sale.missed} missed ${sale.missed === 1 ? 'sale' : 'sales'}.`;
    explanation = `Shoppers wanted ${sale.demand}. You had ${units} to sell. Try ordering more to serve the remaining shoppers.`;
  } else if (sale.remaining) {
    headline = `${sale.remaining} left on the shelf.`;
    explanation = `Shoppers bought ${sale.sold}. Storing the extras costs ${money(sale.holding)} this week. Try a smaller order.`;
  }
  $('outcome').textContent = headline;
  $('outcome-explanation').textContent = explanation;
  const totals = [
    ['Units sold', `${sale.sold} of ${units} bought`],
    ['Sales at £2.95 each', money(sale.revenue)],
    ['Purchase and storage', money(cost + sale.holding)],
    ['After costs', money(sale.revenue - cost - sale.holding)],
  ];
  $('practice-receipt').innerHTML = totals.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  if (tourStep) return showTourStep(5);
  showReceipt(true);
  $('outcome').focus();
}

function showReceipt(visible) {
  $('practice-intro').hidden = visible;
  $('practice-form').hidden = visible;
  $('practice-result').hidden = !visible;
  $('start-season').textContent = seasonLabel();
}

function setupPractice() {
  quantity.max = slider.max = maximum;
  $('practice-max').textContent = `${maximum} units`;
  quantity.disabled = slider.disabled = false;
  quantity.addEventListener('input', pricePracticeOrder);
  slider.addEventListener('input', () => {
    quantity.value = slider.value;
    pricePracticeOrder();
  });
  $('fewer').addEventListener('click', () => adjustPracticeOrder(-10));
  $('more').addEventListener('click', () => adjustPracticeOrder(10));
  $('practice-form').addEventListener('submit', revealPractice);
  $('retry').addEventListener('click', () => {
    showReceipt(false);
    quantity.focus();
    quantity.select();
  });
  pricePracticeOrder();
}

function chooseView(view, moveFocus = true) {
  for (const name of Object.keys(viewCopy)) {
    $(name).hidden = view !== name;
    if (view === name) $(`${name}-tab`).setAttribute('aria-current', 'page');
    else $(`${name}-tab`).removeAttribute('aria-current');
  }
  const practice = view === 'welcome';
  document.querySelector('.intro').hidden = practice;
  if (practice) {
    $('start-season').textContent = seasonLabel();
  } else {
    const [title, description] = viewCopy[view];
    $('view-title').textContent = title;
    $('view-description').textContent = description;
  }
  if (view === 'analysis') renderResearch();
  const practiceHeading = $('practice-result').hidden ? 'welcome-title' : 'outcome';
  if (moveFocus) $(practice ? practiceHeading : 'view-title').focus();
}

function startTour() {
  $('rules').close();
  try {
    localStorage.setItem(tourSeenKey, '1');
  } catch {
    // Play can continue when the browser blocks persistent storage.
  }
  quantity.value = 100;
  pricePracticeOrder();
  if (!data.weeks[state.ledger.length]) {
    // Show a read-only example after liquidation without replacing the saved season.
    renderDesk(0, suggestedOrder(data.products, state.stock, data.weeks[0][policy], scenario.budget));
  }
  $('commit').disabled = true;
  showTourStep(1);
}

function finishTour() {
  clearHighlight();
  tourStep = 0;
  if (!data.weeks[state.ledger.length]) renderDesk();
  else updateSpend();
  chooseView('desk');
  window.scrollTo(0, 0);
}

function showTourStep(step) {
  tourStep = step;
  chooseView(step < 6 ? 'welcome' : 'desk', false);
  showReceipt(step >= 5);
  const index = data.products.findIndex(item => item.id === '85123A');
  const row = document.querySelector(`.order-table [data-index="${index}"]`).closest('tr');
  const closed = !data.weeks[state.ledger.length];
  const week = data.weeks[closed ? 0 : state.ledger.length];
  const suggested = suggestedOrder(data.products, state.stock, week[policy], scenario.budget);
  const steps = [
    [document.querySelector('.product-photo'), 'Welcome to Stockroom Stakes',
      'You run a gift shop. Earn as much as you can without overstocking. Try one order with £250 in practice money.'],
    [$('practice-picker'), 'How many would you buy?',
      'Drag the slider or type a quantity. Each candle holder costs £1.60. You can also start with 100.'],
    [$('practice-totals'), 'Check your budget',
      `Your order costs ${$('practice-cost').textContent}. That leaves ${$('practice-left').textContent} of your £250. Go back to change the quantity.`],
    [$('practice-buy'), 'Make your first purchase',
      'Select “Buy & reveal sales” to see how many candle holders shoppers wanted. Your practice order won’t affect your season.'],
    [$('practice-receipt'), $('outcome').textContent, $('outcome-explanation').textContent],
    [row, 'Read the forecast',
      `${closed ? 'Week one preview. ' : ''}${policy === 'model' ? 'The model' : 'This strategy'} predicts ${number(week[policy][index])} candle holder sales. You have ${number(state.stock[index])} on hand. The suggested order is ${number(suggested[index])} after accounting for stock and budget. You decide how many to buy.`],
    [$('order-controls'), 'You’re in charge',
      `Stay within ${money(scenario.budget)} each week. Lock your order to reveal sales. Unsold stock costs money to store. After eight weeks, compare your earnings with four strategies.`],
  ];
  const [target, title, copy] = steps[step - 1];
  $('tour-count').textContent = `Step ${step} of ${steps.length}`;
  $('tour-dots').innerHTML = steps.map((_, i) => `<i class="${i < step ? 'filled' : ''}"></i>`).join('');
  $('tour-title').textContent = title;
  $('tour-title').setAttribute('aria-describedby', step === 5 ? 'tour-count tour-copy practice-receipt' : 'tour-count tour-copy');
  $('tour-copy').textContent = copy;
  $('tour-back').hidden = step === 1;
  $('tour-retry').hidden = step !== 5;
  $('tour-next').hidden = step === 4;
  $('tour-next').disabled = step === 2 && !quantity.validity.valid;
  $('tour-next').textContent = step === 7 ? (closed ? 'Back to results' : 'I’m ready to play') : 'Next';
  highlight(target, step === 2 || step === 4);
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
  setupPractice();
  $('replay-tour').disabled = false;
  $('replay-tour').addEventListener('click', startTour);
  $('tour-back').addEventListener('click', () => showTourStep(tourStep - 1));
  $('tour-retry').addEventListener('click', () => showTourStep(2));
  $('tour-next').addEventListener('click', () => tourStep === 7 ? finishTour() : showTourStep(tourStep + 1));
  $('tour-skip').addEventListener('click', finishTour);
  document.addEventListener('keydown', event => {
    if (tourStep && event.key === 'Escape') finishTour();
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
    if (tourStep) return;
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
  if (returning) chooseView('desk', false);
  else startTour();
}

$('rules-open').addEventListener('click', () => $('rules').showModal());

boot().catch((error) => {
  console.error(error);
  announce('Season data could not load. Open the app through the local server in the README.', true);
});
