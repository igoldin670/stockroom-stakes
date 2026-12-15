// Money is represented in integer pence through the entire replay.
export const sum = (values) => values.reduce((total, value) => total + value, 0);

export const POLICIES = {
  recent: 'Recent average',
  seasonal: 'Same week last year',
  model: 'Median forecast',
  buffer: 'Forecast with buffer',
};

export function initialState(products) {
  return { stock: products.map(() => 0), ledger: [], net: 0, sold: 0, requested: 0 };
}

export function orderCost(products, orders) {
  return sum(products.map((product, index) => product.cost * orders[index]));
}

export function suggestedOrder(products, stock, target, budget) {
  const needed = target.map((units, index) => Math.max(0, units - stock[index]));
  const total = orderCost(products, needed);
  if (total <= budget) return needed;

  const share = budget / total;
  const scaled = needed.map((units) => Math.floor(units * share));
  let left = budget - orderCost(products, scaled);
  const priority = products.map((product, index) => ({
    index,
    remainder: needed[index] * share - scaled[index],
  })).sort((a, b) => b.remainder - a.remainder);

  for (const { index } of priority) {
    if (scaled[index] < needed[index] && products[index].cost <= left) {
      scaled[index]++;
      left -= products[index].cost;
    }
  }
  return scaled;
}

export function itemSales(product, available, demand, finalWeek = false) {
  const sold = Math.min(available, demand);
  const remaining = available - sold;
  return {
    demand, sold, remaining, missed: demand - sold,
    revenue: sold * product.price,
    holding: finalWeek ? 0 : remaining * product.holding,
    salvage: finalWeek ? remaining * product.salvage : 0,
  };
}

export function settle(data, state, orders, budget) {
  const { products, weeks } = data;
  const week = weeks[state.ledger.length];
  if (!week) throw new RangeError('The season is already closed.');
  if (orders.length !== products.length || orders.some((units) => !Number.isSafeInteger(units) || units < 0)) {
    throw new RangeError('Enter a whole, nonnegative quantity for every item.');
  }
  const purchase = orderCost(products, orders);
  if (purchase > budget) throw new RangeError('This order exceeds the weekly budget.');

  const finalWeek = state.ledger.length === weeks.length - 1;
  const items = products.map((product, index) => {
    const available = state.stock[index] + orders[index];
    const demand = week.actual[index];
    return itemSales(product, available, demand, finalWeek);
  });
  const revenue = sum(items.map((item) => item.revenue));
  const holding = sum(items.map((item) => item.holding));
  const salvage = sum(items.map((item) => item.salvage));
  const net = revenue - purchase - holding + salvage;
  return {
    stock: items.map((item) => finalWeek ? 0 : item.remaining),
    net: state.net + net,
    sold: state.sold + sum(items.map((item) => item.sold)),
    requested: state.requested + sum(week.actual),
    ledger: [...state.ledger, {
      date: week.date, items, orders: [...orders], revenue, purchase, holding, salvage, net,
    }],
  };
}

export function replay(data, budget, history) {
  return history.reduce(
    (state, orders) => settle(data, state, orders, budget),
    initialState(data.products),
  );
}

export function benchmark(data, budget, policy) {
  return data.weeks.reduce((state, week) => {
    const orders = suggestedOrder(data.products, state.stock, week[policy], budget);
    return settle(data, state, orders, budget);
  }, initialState(data.products));
}
