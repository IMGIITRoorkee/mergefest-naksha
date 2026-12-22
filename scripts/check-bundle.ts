import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

interface Budget {
  note: string;
  baselineGzipBytes: {
    initialJs: number;
    totalJs: number;
    totalCss: number;
  };
  limitGzipBytes: {
    initialJs: number;
    totalJs: number;
    totalCss: number;
  };
}

const budgetPath = new URL('../bundle-budget.json', import.meta.url);
const budget = JSON.parse(readFileSync(budgetPath, 'utf8')) as Budget;
const assetsDir = join(process.cwd(), 'dist', 'assets');
const indexPath = join(process.cwd(), 'dist', 'index.html');

if (!existsSync(assetsDir) || !existsSync(indexPath)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

const indexHtml = readFileSync(indexPath, 'utf8');
const initialScripts = new Set(
  [...indexHtml.matchAll(/<script[^>]+src=["']([^"']+\.js)["']/g)].map((m) =>
    m[1]!.split('/').pop()!,
  ),
);

function gzipSize(filePath: string): number {
  return gzipSync(readFileSync(filePath), { level: 9 }).length;
}

let initialJs = 0;
let totalJs = 0;
let totalCss = 0;

for (const name of readdirSync(assetsDir)) {
  const full = join(assetsDir, name);
  if (name.endsWith('.js') || name.endsWith('.mjs')) {
    const gz = gzipSize(full);
    totalJs += gz;
    if (initialScripts.has(name)) initialJs += gz;
  } else if (name.endsWith('.css')) {
    totalCss += gzipSize(full);
  }
}

const checks = [
  { key: 'initialJs' as const, label: 'Initial JS (gzip)', actual: initialJs },
  { key: 'totalJs' as const, label: 'Total JS (gzip)', actual: totalJs },
  { key: 'totalCss' as const, label: 'Total CSS (gzip)', actual: totalCss },
];

const kb = (bytes: number) => `${(bytes / 1024).toFixed(2)} KB`;
let failed = false;

for (const { key, label, actual } of checks) {
  const oldSize = budget.baselineGzipBytes[key];
  const limit = budget.limitGzipBytes[key];
  const ok = actual <= limit;
  const status = ok ? 'PASS' : 'FAIL';
  console.log(
    `${status} ${label}: old=${kb(oldSize)} (${oldSize} B), new=${kb(actual)} (${actual} B), limit=${kb(limit)} (${limit} B)`,
  );
  if (!ok) {
    console.error(
      `::error::${label} exceeded budget! old=${kb(oldSize)}, new=${kb(actual)}, limit=${kb(limit)}. Raise limitGzipBytes.${key} in bundle-budget.json if intentional.`,
    );
    failed = true;
  }
}

if (failed) process.exit(1);
