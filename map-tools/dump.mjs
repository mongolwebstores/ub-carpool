// Reads every zoom-14 tile of area.pmtiles into plain GeoJSON-like JSON for the other map tools.
import fs from 'node:fs'; import {PMTiles} from 'pmtiles'; import {VectorTile} from '@mapbox/vector-tile'; import {PbfReader} from 'pbf';
const buf=fs.readFileSync(new URL('area.pmtiles',import.meta.url));
const src={getKey:()=>'a',getBytes:async(o,l)=>({data:buf.buffer.slice(buf.byteOffset+o,buf.byteOffset+o+l)})};
const p=new PMTiles(src),h=await p.getHeader();
const z=14,n=2**z,X=l=>Math.floor((l+180)/360*n),Y=a=>{const r=a*Math.PI/180;return Math.floor((1-Math.asinh(Math.tan(r))/Math.PI)/2*n)};
const out={};
for(let x=X(h.minLon);x<=X(h.maxLon);x++)for(let y=Y(h.maxLat);y<=Y(h.minLat);y++){
 const t=await p.getZxy(z,x,y);if(!t)continue;const v=new VectorTile(new PbfReader(new Uint8Array(t.data)));
 for(const k in v.layers){const L=v.layers[k];for(let i=0;i<L.length;i++){const f=L.feature(i).toGeoJSON(x,y,z);f.t=[x,y];f.oid=L.feature(i).id;(out[k]??=[]).push(f)}}}
fs.writeFileSync(new URL('dump.json',import.meta.url),JSON.stringify(out));
for(const k in out){const c={};for(const f of out[k]){const q=f.properties.kind+'/'+(f.properties.kind_detail??'');c[q]=(c[q]||0)+1}console.log(k,out[k].length,JSON.stringify(Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,28)))}
console.log(JSON.stringify(out.pois.slice(0,2)),JSON.stringify(out.places.map(f=>[f.properties.name,f.properties.kind_detail,f.geometry.coordinates.map(c=>+c.toFixed(3))]).slice(0,90)));
