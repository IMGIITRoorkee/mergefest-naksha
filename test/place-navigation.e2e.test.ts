import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import test from 'node:test';

const inferredBase=readFileSync('dist/index.html','utf8').match(/(?:src|href)="([^"]+\/assets\/[^"/]+)/)?.[1]?.replace(/assets\/[^/]+$/,'')??'/';
const base=(process.env.TEST_BASE??inferredBase).replace(/\/?$/,'/');
const types:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.geojson':'application/geo+json','.png':'image/png','.mjs':'text/javascript','.pbf':'application/x-protobuf'};
test('static place navigation, map return, browser back/forward, refresh and hash links',async()=>{
  const root=resolve('dist');
  const server=createServer((req,res)=>{
    let pathname:string;
    try{pathname=decodeURIComponent(new URL(req.url??'/', 'http://localhost').pathname)}catch{res.statusCode=400;res.end();return;}
    if(base!=='/'&&pathname.startsWith(base)) pathname='/'+pathname.slice(base.length);
    if(pathname.endsWith('/')) pathname+='index.html';
    const file=resolve(root,`.${pathname}`);
    if(file!==root&&!file.startsWith(root+sep)){res.statusCode=404;res.end();return;}
    try{res.setHeader('Content-Type',types[extname(file)]??'application/octet-stream');res.end(readFileSync(file))}catch{res.statusCode=404;res.end();}
  });
  await new Promise<void>((resolveListen,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolveListen)});
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();const origin=`http://127.0.0.1:${address.port}`;
    const place=`${base}place/central-library/`;
    await page.goto(origin+place);await page.locator('.place h2').getByText('Mahatma Gandhi Central Library').waitFor();
    assert.equal(new URL(page.url()).pathname,place);
    await page.reload();await page.locator('.place h2').getByText('Mahatma Gandhi Central Library').waitFor();
    await page.getByRole('link',{name:'Back to the map'}).click();
    await page.waitForURL(origin+base);
    await page.goBack();await page.waitForURL(origin+place);
    await page.locator('.place h2').getByText('Mahatma Gandhi Central Library').waitFor();
    await page.goForward();await page.waitForURL(origin+base);
    await page.goto(`${origin}${base}#central-library`);
    await page.locator('.place h2').getByText('Mahatma Gandhi Central Library').waitFor();
  }finally{await browser.close();await new Promise<void>(resolveClose=>server.close(()=>resolveClose()));}
});
