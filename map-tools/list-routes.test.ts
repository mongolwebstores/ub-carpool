// Run: npx vitest run map-tools/list-routes.test.ts   Lists which pickup points each start passes, for checking new points.
import fs from 'node:fs';import {it} from 'vitest';import {drive,metres,stops,stopsOnTheWay,useRoads} from '../src/lib/geo';import {company} from '../src/company';
it('writes routes.txt',()=>{useRoads(JSON.parse(fs.readFileSync('public/data/roads.json','utf8')));const o:any={};let s='';
for(const a of stops){const p=drive(a.at,company.site.at);let l=0;for(let i=1;i<p.length;i++)l+=metres(p[i-1],p[i]);o[a.id]=p;s+=`${a.id} ${(l/1000).toFixed(1)}/${(metres(a.at,company.site.at)/1000).toFixed(1)} : ${stopsOnTheWay(a.id).map(x=>x.id).join(' ')}\n`}
fs.writeFileSync('map-tools/routes.json',JSON.stringify(o));fs.writeFileSync('map-tools/routes.txt',s)});
