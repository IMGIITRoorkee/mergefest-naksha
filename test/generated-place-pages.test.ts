import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { escapeHtml } from '../scripts/place-page-html.ts';

const root='dist/place';
test('built static pages cover every current place with escaped metadata, canonical URLs and valid previews', () => {
  assert.ok(existsSync(root),'run npm run build before generated-page tests');
  const places=JSON.parse(readFileSync('data/places.geojson','utf8')) as {features:{properties:{id:string,name:string,category:string}}[]};
  const retired=JSON.parse(readFileSync('data/retired-place-ids.json','utf8')) as Record<string,unknown>;
  const categoryLabels:Record<string,string>={academic:'Academic',bhawan:'Bhawan','student-life':'Student life',sports:'Sports',health:'Health',services:'Services',landmark:'Landmark'};
  const sitemap=readFileSync('dist/sitemap.xml','utf8');
  const ids=new Set<string>();
  for(const place of places.features){
    const {id,name}=place.properties;ids.add(id);
    const html=readFileSync(join(root,id,'index.html'),'utf8');
    const label=categoryLabels[place.properties.category]!;
    const description=`Find ${name} (${label}) at IIT Roorkee on Naksha's campus map.`;
    assert.ok(html.includes(`<h1>${name}</h1>`),`${id} static no-script name/category missing`);
    assert.ok(html.includes(`>${label}</p>`),`${id} static category missing`);
    assert.ok(html.includes(`<p>${escapeHtml(description)}</p>`),`${id} static description missing without JavaScript`);
    assert.equal(html.match(/<title>(.*?)<\/title>/)?.[1],`${escapeHtml(name)} · ${escapeHtml(label)} | Naksha`);
    assert.ok(html.includes(`name="description" content="${escapeHtml(description)}"`));
    assert.match(html,/class="place-page-map-link"[^>]*>Back to the map<\/a>/);
    const canonical=html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    assert.ok(canonical?.startsWith('https://'),`${id} canonical URL must be absolute`);
    assert.equal(html.match(/<meta property="og:url" content="([^"]+)"/)?.[1],canonical);
    assert.equal(html.match(/<meta property="og:title" content="([^"]+)"/)?.[1],`${escapeHtml(name)} · ${escapeHtml(label)} | Naksha`);
    assert.equal(html.match(/<meta property="og:description" content="([^"]+)"/)?.[1],escapeHtml(description));
    assert.equal(html.match(/<meta property="og:image" content="([^"]+)"/)?.[1],new URL('preview.png',canonical).href);
    assert.match(html,/<meta property="og:image:type" content="image\/png">/);
    assert.match(html,/<meta property="og:image:width" content="1200">/);
    assert.match(html,/<meta property="og:image:height" content="630">/);
    assert.match(html,/<meta name="twitter:image" content="https:\/\//);
    assert.match(html,/<meta name="twitter:card" content="summary_large_image">/);
    assert.ok(sitemap.includes(`<loc>${canonical}</loc>`),`${id} missing from sitemap`);
    const image=readFileSync(join(root,id,'preview.png'));
    assert.equal(image.readUInt32BE(16),1200);assert.equal(image.readUInt32BE(20),630);
  }
  const entries=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
  assert.equal(entries.length,ids.size);assert.equal(new Set(entries).size,entries.length);
  for(const id of Object.keys(retired)) assert.ok(existsSync(join(root,id,'index.html')),`${id} retired page missing`);
  assert.equal(readdirSync(root).length,places.features.length+Object.keys(retired).length);
});
