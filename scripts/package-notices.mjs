import {readFileSync,writeFileSync,readdirSync,mkdirSync,copyFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
const output='dist/licenses';mkdirSync(`${output}/third-party`,{recursive:true});
const files=[];const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const copy=(from,to)=>{mkdirSync(path.dirname(to),{recursive:true});copyFileSync(from,to);files.push({source:from,path:to,sha256:hash(to)});};
for(const name of readdirSync('third-party/licenses'))copy(`third-party/licenses/${name}`,`${output}/third-party/${name}`);
for(const name of ['DATA-ATTRIBUTION.md','SOURCE-LICENCE-SCOPE.md','ODbL-1.0.txt','dependency-inventory.json','release-approval.json']){
  if(!existsSync(`licensing/${name}`))throw new Error(`Missing required attribution/licence asset: ${name}`);
  copy(`licensing/${name}`,`${output}/${name}`);
}
if(existsSync('LICENSE'))copy('LICENSE',`${output}/ORIGINAL-SOURCE-LICENSE.txt`);
const notices=readFileSync('THIRD_PARTY_NOTICES.md','utf8').replaceAll('(third-party/licenses/','(licenses/third-party/').replaceAll('(licensing/','(licenses/').replaceAll('(frontend/src/data/','(data/').replaceAll('(LICENSE)','(licenses/ORIGINAL-SOURCE-LICENSE.txt)');
writeFileSync('dist/THIRD_PARTY_NOTICES.md',notices);files.push({source:'THIRD_PARTY_NOTICES.md (links adapted for static package)',path:'dist/THIRD_PARTY_NOTICES.md',sha256:hash('dist/THIRD_PARTY_NOTICES.md')});
for(const name of ['roads-osm.geojson.json','buildings-osm.geojson.json'])copy(`frontend/src/data/${name}`,`dist/data/${name}`);
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Licences and data attribution</title><body><h1>Licences and attribution</h1><p>Original ParcelLab source: MIT licence. Copyright (c) 2026 Pasupuleti Charan Kumar. Third-party dependencies and OpenStreetMap data retain their separate licences.</p><p>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="licenses/ODbL-1.0.txt">ODbL 1.0</a>. <a href="licenses/DATA-ATTRIBUTION.md">Data provenance and conditions</a>. No authoritative zoning or containment verification.</p><p><a href="THIRD_PARTY_NOTICES.md">All dependency notices and licence links</a> · <a href="licenses/dependency-inventory.json">Complete inventory</a> · <a href="licenses/ORIGINAL-SOURCE-LICENSE.txt">Original-source MIT licence</a> · <a href="licenses/SOURCE-LICENCE-SCOPE.md">Licence scope and release limitations</a></p><p>Distributed OSM extracts: <a href="data/roads-osm.geojson.json">roads</a> and <a href="data/buildings-osm.geojson.json">buildings</a>. No raster tile archive included.</p><p><a href="index.html">Return to synthetic scenario</a></p></body></html>';
writeFileSync('dist/attribution.html',html);writeFileSync('dist/licenses/package-manifest.json',JSON.stringify({timestamp:new Date().toISOString(),files},null,2));console.log(`Packaged ${files.length} licence/notice/data assets.`);
