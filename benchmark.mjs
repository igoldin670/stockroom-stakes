import { readFileSync } from 'node:fs';
import { POLICIES, benchmark } from './engine.mjs';

const data = JSON.parse(readFileSync(new URL('./data/season.json', import.meta.url)));
console.log('Validation MAE', data.study.validation.mae);
console.log('Replay MAE', data.study.replay.mae);
for (const { name, budget } of data.scenarios) {
  console.log(`${name} (£${(budget / 100).toFixed(2)} per week)`);
  console.table(Object.entries(POLICIES).map(([policy, strategy]) => {
    const result = benchmark(data, budget, policy);
    return {
      strategy,
      contributionGBP: (result.net / 100).toFixed(2),
      fillRate: `${(100 * result.sold / result.requested).toFixed(1)}%`,
      missedUnits: result.requested - result.sold,
    };
  }));
}
