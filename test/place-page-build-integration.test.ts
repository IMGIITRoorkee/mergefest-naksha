import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const repo=process.cwd();
const base=readFileSync(join(repo,'dist/index.html'),'utf8').match(/(?:src|href)="([^"]+\/assets\/[^"/]+)/)?.[1]?.replace(/assets\/[^/]+$/,'')??'/';
function fixture():string {
  const dir=mkdtempSync(join(tmpdir(),'naksha-place-pages-'));
  for(const name of ['dist','scripts','src','data','index.html','vite.config.ts']) cpSync(join(repo,name),join(dir,name),{recursive:true});
  if(existsSync(join(repo,'public/map'))) cpSync(join(repo,'public/map'),join(dir,'public/map'),{recursive:true});
  if(existsSync(join(repo,'.place-image-cache'))) cpSync(join(repo,'.place-image-cache'),join(dir,'.place-image-cache'),{recursive:true});
  symlinkSync(join(repo,'node_modules'),join(dir,'node_modules'),'dir');
  return dir;
}
function build(dir:string,env:Record<string,string>={}) {
  return spawnSync(process.execPath,['scripts/build-place-pages.ts'],{cwd:dir,env:{...process.env,PLACE_BASE:base,SITE_ORIGIN:'https://example.test',...env},encoding:'utf8',timeout:90000});
}

test('one failed image is logged and isolated while all other pages and images are emitted',()=>{
  const dir=fixture();
  try {
    const places=JSON.parse(readFileSync(join(dir,'data/places.geojson'),'utf8')) as {features:{properties:{id:string,name:string}}[]};
    const placeCount=places.features.length;
    const failed=places.features[0]!.properties;
    const child=build(dir,{PLACE_IMAGE_FAIL_ID:failed.id,PLACE_IMAGE_FAIL_REASON:'deterministic renderer fault'});
    assert.equal(child.status,0,child.stderr);assert.ok(child.stdout.includes(`Generated ${placeCount} place pages and sitemap`));
    const html=readFileSync(join(dir,'dist/place',failed.id,'index.html'),'utf8');
    assert.doesNotMatch(html,/property="og:image"|name="twitter:image"/);
    assert.ok(existsSync(join(dir,'dist/place',failed.id,'index.html')));
    assert.match(child.stderr, new RegExp(`${failed.id} \\(${failed.name}\\): deterministic renderer fault`));
    for(const place of places.features.slice(1)) {
      const image=readFileSync(join(dir,'dist/place',place.properties.id,'preview.png'));
      assert.equal(image.readUInt32BE(16),1200);assert.equal(image.readUInt32BE(20),630);
    }
    assert.equal(readdirSync(join(dir,'dist/place')).length,placeCount);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('temporary renamed and removed ids generate redirect/removal pages without polluting sitemap',()=>{
  const dir=fixture();
  try {
    const places=JSON.parse(readFileSync(join(dir,'data/places.geojson'),'utf8')) as {features:{properties:{id:string}}[]};
    const target=places.features[0]!.properties.id;
    const retiredFile=join(dir,'retired-fixture.json');
    const retired={'old-library':target,'closed-cafe':{reason:'Permanently closed'}};
    writeFileSync(retiredFile,JSON.stringify(retired));
    const result=build(dir,{RETIRED_PLACE_IDS_FILE:retiredFile});
    assert.equal(result.status,0,result.stderr);
    const renamed=readFileSync(join(dir,'dist/place/old-library/index.html'),'utf8');
    assert.match(renamed,new RegExp(`/place/${target}/`));
    assert.match(renamed,/<meta name="robots" content="noindex,follow">/);
    const removed=readFileSync(join(dir,'dist/place/closed-cafe/index.html'),'utf8');
    assert.match(removed,/Permanently closed/);assert.match(removed,/<meta name="robots" content="noindex,follow">/);assert.ok(removed.includes(`href="${base}"`));
    assert.doesNotMatch(readFileSync(join(dir,'dist/sitemap.xml'),'utf8'),/old-library|closed-cafe/);
    assert.ok(existsSync(join(dir,'dist/place',target,'index.html')));
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('invalid retirement targets fail the page build before publishing a broken redirect',()=>{
  const dir=fixture();
  try {
    const retiredFile=join(dir,'invalid-retired-fixture.json');
    writeFileSync(retiredFile,JSON.stringify({'old-library':'missing-place'}));
    const result=build(dir,{RETIRED_PLACE_IDS_FILE:retiredFile});
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/points to missing place id "missing-place"/);
    assert.ok(existsSync(join(dir,'dist/place/central-library/index.html')));
  } finally {rmSync(dir,{recursive:true,force:true});}
});
