/**
 * Prints a Markdown table from bench result files, so METRICS.md numbers are never hand-copied.
 *   node scripts/metrics-table.js bench/results/0-baseline.json [bench/results/1-pagination.json ...]
 */
import fs from 'node:fs';

const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
const files = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
console.log(
  '| Run | Endpoint | Avg latency | p95 latency | Req/s | Payload (raw) | Payload (gzip) | Non-2xx |',
);
console.log('|---|---|---:|---:|---:|---:|---:|---:|');
for (const file of files) {
  for (const [name, r] of Object.entries(file.results)) {
    const non2xx = r.runs.reduce((n, x) => n + x.non2xx + x.errors, 0);
    console.log(
      `| ${file.label} | ${name} | ${r.median.avgMs.toFixed(1)} ms | ${r.median.p95Ms.toFixed(1)} ms | ${r.median.rps.toFixed(1)} | ${kb(r.rawBytes)} | ${kb(r.gzipBytes)} | ${non2xx} |`,
    );
  }
}
