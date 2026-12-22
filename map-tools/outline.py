# Draws the city outline from OpenStreetMap built-up land in dump.json. Output: ../src/data/city.json
import json,math,os
from shapely.geometry import shape,box,mapping,Polygon
from shapely.ops import unary_union,transform
from shapely import make_valid
d=json.load(open('dump.json',encoding='utf-8'))
LA0=47.92;KX=111320*math.cos(math.radians(LA0));KY=111195
m=lambda x,y,z=None:(x*KX,y*KY); ll=lambda x,y,z=None:(round(x/KX,5),round(y/KY,5))
g=[]
for f in d['landuse']:
    if f['properties']['kind'] in('residential','industrial','commercial','hospital','school','university','college','kindergarten','railway'):
        g.append(make_valid(transform(m,shape(f['geometry']))).buffer(60))
for f in d['roads']:
    k=f['properties'].get('kind_detail')
    if k in('residential','living_street'): g.append(transform(m,shape(f['geometry'])).buffer(110))
for f in d['buildings']: g.append(make_valid(transform(m,shape(f['geometry']))).buffer(70))
# keep inside the map file, and leave out the Nalaikh side / Terelj road
lim=transform(m,box(106.688,47.842,107.052,47.994))
u=unary_union(g).intersection(lim).buffer(380).buffer(-330)
parts=sorted(u.geoms if hasattr(u,'geoms') else [u],key=lambda p:-p.area)
print('pieces km2',[round(p.area/1e6,1) for p in parts[:8]])
c=Polygon(parts[0].exterior).buffer(-650).buffer(1500).buffer(-800)
if hasattr(c,'geoms'): c=max(c.geoms,key=lambda p:p.area)
c=Polygon(c.exterior).simplify(30)
c=transform(ll,c); print('points',len(c.exterior.coords),'bounds',c.bounds)
seen={}
from shapely.geometry import Point
for f in d['places']: seen[f['properties']['name']]=c.contains(Point(f['geometry']['coordinates']))
print('inside',[k for k,v in seen.items() if v]);print('outside',[k for k,v in seen.items() if not v])
os.makedirs('../public/data',exist_ok=True)
json.dump({"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"Улаанбаатар","source":"OpenStreetMap contributors, via Protomaps 2026-12-21"},"geometry":mapping(c)}]},open('../src/data/city.json','w',encoding='utf-8'),ensure_ascii=False)
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as p
f,a=p.subplots(figsize=(13,7));a.plot(*c.exterior.xy,'r')
for r in d['roads']:
    if r['properties']['kind']=='major_road':
        s=shape(r['geometry'])
        for q in getattr(s,'geoms',[s]): a.plot(*q.xy,'k',lw=.5)
for q in d['places']: a.text(*q['geometry']['coordinates'],q['properties']['name'],fontsize=7)
a.set_aspect(1/math.cos(math.radians(LA0)));p.savefig('outline.png',dpi=70)
