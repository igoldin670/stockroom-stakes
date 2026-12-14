import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { POLICIES, benchmark, initialState, orderCost, replay, settle, suggestedOrder, sum } from '../engine.mjs';

const demo = JSON.parse(readFileSync(new URL('../data/season.json', import.meta.url)));
const sample = {
  products: [{ price: 350, cost: 200, holding: 10, salvage: 70 }],
  weeks: [{ date: '2011-10-10', actual: [3] }, { date: '2011-10-17', actual: [1] }],
};

test('purchases carry forward, then unsold units are liquidated exactly once', () => {
  const start = initialState(sample.products);
  const first = settle(sample, start, [5], 1000);
  assert.deepEqual(start.stock, [0]);
  assert.deepEqual(first.stock, [2]);
  assert.equal(first.net, 30);
  const final = settle(sample, first, [0], 1000);
  assert.equal(final.ledger[1].salvage, 70);
  assert.equal(final.ledger[1].holding, 0);
  assert.equal(final.net, 450);
  assert.deepEqual(final.stock, [0]);
  assert.throws(() => settle(sample, final, [0], 1000), /already closed/);
});

test('shortages and invalid orders are handled before settlement', () => {
  const start = initialState(sample.products);
  assert.throws(() => settle(sample, start, [6], 1000), /exceeds/);
  for (const bad of [[-1], [1.5], [NaN], []]) {
    assert.throws(() => settle(sample, start, bad, 1000), /nonnegative/);
  }
  const result = settle(sample, start, [1], 1000);
  assert.equal(result.ledger[0].items[0].missed, 2);
  assert.equal(result.sold, 1);
  assert.equal(result.requested, 3);
});

test('suggestions subtract carried stock and stay within the budget', () => {
  const products = [{ cost: 200 }, { cost: 250 }];
  assert.deepEqual(suggestedOrder(products, [5, 2], [4, 4], 1000), [0, 2]);
  assert.deepEqual(suggestedOrder(products, [0, 0], [10, 10], 900), [2, 2]);
  assert.deepEqual(suggestedOrder(products, [0, 0], [10, 10], 50), [0, 0]);
});

test('the dataset and every policy produce a complete, reconstructable season', () => {
  assert.equal(demo.products.length, 8);
  assert.equal(demo.weeks.length, 8);
  assert.equal(demo.study.replay.rows, 64);
  const expectedUnits = sum(demo.weeks.map((week) => sum(week.actual)));
  for (const week of demo.weeks) {
    for (const key of ['actual', ...Object.keys(POLICIES)]) {
      assert.equal(week[key].length, demo.products.length);
      assert.ok(week[key].every((value) => Number.isInteger(value) && value >= 0));
    }
    assert.ok(week.buffer.every((value, index) => value >= week.model[index]));
  }
  for (const scenario of demo.scenarios) {
    for (const policy of Object.keys(POLICIES)) {
      const state = benchmark(demo, scenario.budget, policy);
      assert.equal(state.ledger.length, demo.weeks.length);
      assert.equal(state.requested, expectedUnits);
      assert.equal(sum(state.stock), 0);
      assert.ok(state.ledger.every((week) => orderCost(demo.products, week.orders) <= scenario.budget));
      assert.equal(state.net, sum(state.ledger.map((week) => week.net)));
      assert.deepEqual(replay(demo, scenario.budget, state.ledger.map((week) => week.orders)), state);
    }
  }
});
