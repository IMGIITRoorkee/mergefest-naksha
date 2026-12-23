import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { buildFixture, noChromium, removeFixture } from './build-fixture.ts';

const repo=process.cwd();
const base='/';
let dir: string;
before(() => { dir = buildFixture({ images: false }); });
after(() => removeFixture(dir));
function build(dir:string,env:Record<string,string>={}) {
  const mapBase=existsSync(join(dir,'public/map/fonts/OFL.txt'))?'/map/':'https://imgiitroorkee.github.io/mergefest-naksha/map/';
  return spawnSync(process.execPath,['scripts/build-place-pages.ts'],{cwd:dir,env:{...process.env,PLACE_BASE:base,SITE_ORIGIN:'https://example.test',VITE_MAP_BASE:mapBase,PLACE_IMAGE_CACHE:join(repo,'.place-image-cache'),...env},encoding:'utf8',timeout:90000});
}

test('one failed image is logged and isolated while all other pages and images are emitted',{skip:noChromium},()=>{
  {
    const fullPlaces=JSON.parse(readFileSync(join(dir,'data/places.geojson'),'utf8')) as {type:string,features:{properties:{id:string,name:string}}[]};
    const subset={...fullPlaces,features:fullPlaces.features.slice(0,3)};
    const subsetFile=join(dir,'places-subset.geojson');
    const retiredFile=join(dir,'retired-subset.json');
    writeFileSync(subsetFile,JSON.stringify(subset));
    writeFileSync(retiredFile,'{}');
    const placeCount=subset.features.length;
    const failed=subset.features[0]!.properties;
    const child=build(dir,{PLACE_DATA_FILE:subsetFile,RETIRED_PLACE_IDS_FILE:retiredFile,PLACE_IMAGE_FAIL_ID:failed.id,PLACE_IMAGE_FAIL_REASON:'deterministic renderer fault'});
    assert.equal(child.status,0,child.stderr);assert.ok(child.stdout.includes(`Generated ${placeCount} place pages and sitemap`));
    const html=readFileSync(join(dir,'dist/place',failed.id,'index.html'),'utf8');
    assert.doesNotMatch(html,/property="og:image"|name="twitter:image"/);
    assert.ok(existsSync(join(dir,'dist/place',failed.id,'index.html')));
    assert.match(child.stderr, new RegExp(`${failed.id} \\(${failed.name}\\): deterministic renderer fault`));
    for(const place of subset.features.slice(1)) {
      const image=readFileSync(join(dir,'dist/place',place.properties.id,'preview.png'));
      assert.equal(image.readUInt32BE(16),1200);assert.equal(image.readUInt32BE(20),630);
    }
    assert.equal(readdirSync(join(dir,'dist/place')).length,placeCount);
  }
});

test('temporary renamed and removed ids generate redirect/removal pages without polluting sitemap',()=>{
  {
    const places=JSON.parse(readFileSync(join(dir,'data/places.geojson'),'utf8')) as {features:{properties:{id:string}}[]};
    const target=places.features[0]!.properties.id;
    const retiredFile=join(dir,'retired-fixture.json');
    const retired={'old-library':target,'closed-cafe':{reason:'Permanently closed'}};
    writeFileSync(retiredFile,JSON.stringify(retired));
    const result=build(dir,{RETIRED_PLACE_IDS_FILE:retiredFile,PLACE_SKIP_IMAGES:'1'});
    assert.equal(result.status,0,result.stderr);
    const renamed=readFileSync(join(dir,'dist/place/old-library/index.html'),'utf8');
    assert.match(renamed,new RegExp(`/place/${target}/`));
    assert.match(renamed,/<meta name="robots" content="noindex,follow">/);
    const removed=readFileSync(join(dir,'dist/place/closed-cafe/index.html'),'utf8');
    assert.match(removed,/Permanently closed/);assert.match(removed,/<meta name="robots" content="noindex,follow">/);assert.ok(removed.includes(`href="${base}"`));
    assert.doesNotMatch(readFileSync(join(dir,'dist/sitemap.xml'),'utf8'),/old-library|closed-cafe/);
    assert.ok(existsSync(join(dir,'dist/place',target,'index.html')));
  }
});

test('invalid retirement targets fail the page build before publishing a broken redirect',()=>{
  {
    const retiredFile=join(dir,'invalid-retired-fixture.json');
    writeFileSync(retiredFile,JSON.stringify({'old-library':'missing-place'}));
    const result=build(dir,{RETIRED_PLACE_IDS_FILE:retiredFile,PLACE_SKIP_IMAGES:'1'});
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/points to missing place id "missing-place"/);
    assert.ok(existsSync(join(dir,'dist/place/central-library/index.html')));
  }
});

test('preview cache keeps images after unrelated src edits, invalidates on landmark model edits, and prunes unused entries', { skip: noChromium }, () => {
  const fullPlaces = JSON.parse(readFileSync(join(dir, 'data/places.geojson'), 'utf8')) as {
    type: string;
    features: { properties: { id: string } }[];
  };
  const subset = { ...fullPlaces, features: fullPlaces.features.slice(0, 1) };
  const subsetFile = join(dir, 'places-cache-test.geojson');
  const retiredFile = join(dir, 'retired-cache-test.json');
  const cacheDir = join(dir, 'isolated-image-cache');
  const osmFile = join(dir, 'src/osm.ts');
  const originalOsm = readFileSync(osmFile, 'utf8');
  const modelsFile = join(dir, 'data/landmark-models.json');
  const originalModels = readFileSync(modelsFile, 'utf8');
  const placeId = subset.features[0]!.properties.id;
  writeFileSync(subsetFile, JSON.stringify(subset));
  writeFileSync(retiredFile, '{}');
  try {
    const env = {
      PLACE_DATA_FILE: subsetFile,
      RETIRED_PLACE_IDS_FILE: retiredFile,
      PLACE_IMAGE_CACHE: cacheDir,
      PLACE_PRUNE_IMAGE_CACHE: '1',
    };
    const first = build(dir, env);
    assert.equal(first.status, 0, first.stderr);
    const firstFiles = readdirSync(cacheDir).filter((name) => name.endsWith('.png'));
    assert.equal(firstFiles.length, 1);

    const staleFile = join(cacheDir, 'stale-unused-preview.png');
    writeFileSync(staleFile, 'stale');
    writeFileSync(osmFile, `${originalOsm}\n// unrelated comment\n`);

    const second = build(dir, env);
    assert.equal(second.status, 0, second.stderr);
    assert.ok(!existsSync(staleFile), 'unused cached image should be pruned');
    assert.deepEqual(
      readdirSync(cacheDir).filter((name) => name.endsWith('.png')),
      firstFiles,
    );

    writeFileSync(modelsFile, `${originalModels}\n`);
    const third = build(dir, env);
    assert.equal(third.status, 0, third.stderr);
    const thirdFiles = readdirSync(cacheDir).filter((name) => name.endsWith('.png'));
    assert.equal(thirdFiles.length, 1);
    assert.notEqual(thirdFiles[0], firstFiles[0], 'landmark model edit should invalidate cached preview PNG');
    assert.ok(!existsSync(join(cacheDir, firstFiles[0]!)), 'old cached preview PNG should be pruned');
    const preview = readFileSync(join(dir, 'dist/place', placeId, 'preview.png'));
    assert.equal(preview.readUInt32BE(16), 1200);
    assert.equal(preview.readUInt32BE(20), 630);
  } finally {
    writeFileSync(osmFile, originalOsm);
    writeFileSync(modelsFile, originalModels);
    rmSync(cacheDir, { recursive: true, force: true });
    rmSync(subsetFile, { force: true });
    rmSync(retiredFile, { force: true });
  }
});
