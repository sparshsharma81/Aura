/**
 * Markdown table from k6 result files written by load/k6-social.js.
 *   node scripts/k6-table.js bench/results/4-k6-baseline-50.json bench/results/4-k6-50.json ...
 */
import fs from 'node:fs';

const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(1)} ms`);
console.log(
  '| Run | VUs (+ socket VUs) | HTTP requests | Req/s | Avg latency | p95 latency | p99 latency | Error rate | Socket sessions | `newMessage` events |',
);
console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const file of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const h = r.http;
  console.log(
    `| ${r.label} | ${r.vus} (+${r.socketVus}) | ${h.requests} | ${h.rps.toFixed(1)} | ${ms(h.avgMs)} | ${ms(h.p95Ms)} | ${ms(h.p99Ms)} | ${(h.errorRate * 100).toFixed(2)}% | ${r.sockets.connected} | ${r.sockets.newMessageEvents} |`,
  );
}
