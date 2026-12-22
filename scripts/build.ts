import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', ...process.argv.slice(2)], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/build-place-pages.ts'], { stdio: 'inherit' });
