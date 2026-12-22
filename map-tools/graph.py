# Turns the main roads inside the city into a small network the website uses to draw routes.
# Output: ../public/data/roads.json  {n:[[lon,lat]...], e:[[a,b,metres,class,oneway]...]}
import json,math,collections
import networkx as nx
from shapely.geometry import shape,box,Point,LineString
from shapely.ops import unary_union,transform
d=json.load(open('dump.json',encoding='utf-8'));city=shape(json.load(open('../src/data/city.json',encoding='utf-8'))['features'][0]['geometry'])
KX=111320*math.cos(math.radians(47.92));KY=111195
CL={'trunk':1,'primary':1,'secondary':2,'tertiary':3,'motorway':1,'unclassified':4}
def tb(t,z=14):
    n=2**z;la=lambda y:math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n))));return box(t[0]/n*360-180,la(t[1]+1),(t[0]+1)/n*360-180,la(t[1]))
P=1.5
snap=lambda p:(round(p[0]*KX/P),round(p[1]*KY/P))
groups=collections.defaultdict(list)
for f in d['roads']:
    k=f['properties'].get('kind_detail','').replace('_link','')
    if k not in CL: continue
    g=shape(f['geometry']).intersection(tb(f['t'])).intersection(city)
    for s in getattr(g,'geoms',[g]):
        if s.geom_type=='LineString' and len(s.coords)>1:
            groups[(CL[k],0)].append(s)
# One-way rules are ignored on purpose: the lines only show the planned road, they are not directions.
# split at shared vertices only: real junctions share a vertex, bridges do not
G=nx.DiGraph();
for (c,o),ls in groups.items():
    for s in ls:
        q=[snap(p) for p in s.coords]
        for a,b in zip(q,q[1:]):
            if a==b: continue
            w=math.dist(a,b)*P
            for x,y in ([(a,b)] if o else [(a,b),(b,a)]):
                if not G.has_edge(x,y) or G[x][y]['c']>c: G.add_edge(x,y,w=w,c=c)
# stitch line ends that miss each other by a few metres at tile edges
from scipy.spatial import cKDTree
import numpy as np
N=list(G);T=cKDTree(np.array(N))
for i,j in T.query_pairs(6/P):
    if not G.has_edge(N[i],N[j]) and (G.degree(N[i])<=2 or G.degree(N[j])<=2):
        w=math.dist(N[i],N[j])*P+.1;G.add_edge(N[i],N[j],w=w,c=4);G.add_edge(N[j],N[i],w=w,c=4)
G=G.subgraph(max(nx.strongly_connected_components(G),key=len)).copy()
# merge chains into edges with their shape
keep=set()
for n in G:
    nb=set(G.pred[n])|set(G.succ[n])
    two=all(G.has_edge(n,x) and G.has_edge(x,n) for x in nb)
    simple=len(nb)==2 and (two or (G.in_degree(n)==1 and G.out_degree(n)==1))
    if not simple: keep.add(n)
E=[]
for a in keep:
    for b in list(G.succ[a]):
        path=[a,b];w=G[a][b]['w'];c=G[a][b]['c'];ok=True
        while path[-1] not in keep:
            nx_=[x for x in G.succ[path[-1]] if x!=path[-2]]
            if len(nx_)!=1: ok=False;break
            c=max(c,G[path[-1]][nx_[0]]['c']) if False else min(c,G[path[-1]][nx_[0]]['c']);w+=G[path[-1]][nx_[0]]['w'];path.append(nx_[0])
        if ok and path[0]!=path[-1]: E.append((path,w,c))
best={}
for p,w,c in E:
    k=(p[0],p[-1])
    if k not in best or best[k][1]>w: best[k]=(p,w,c)
idx={};nodes=[]
ll=lambda p:[round(p[0]*P/KX,5),round(p[1]*P/KY,5)]
def ix(p):
    if p not in idx: idx[p]=len(nodes);nodes.append(ll(p))
    return idx[p]
out=[];done=set()
for (a,b),(p,w,c) in best.items():
    if (a,b) in done: continue
    r=best.get((b,a));two=1 if r and abs(r[1]-w)<1 else 0
    done.add((a,b)); 
    if two: done.add((b,a))
    s=LineString([(x*P,y*P) for x,y in p]).simplify(4)
    mid=[[round(x/KX,5),round(y/KY,5)] for x,y in list(s.coords)[1:-1]]
    out.append([ix(a),ix(b),round(w),c,two,[v for m in mid for v in m]])
json.dump({"n":nodes,"e":out},open('../public/data/roads.json','w'),separators=(',',':'))
import os;print(len(nodes),len(out),os.path.getsize('../public/data/roads.json'))
