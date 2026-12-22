import json,math,matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as p
r=json.load(open('map-tools/routes.json'));n=json.load(open('public/data/roads.json'));c=json.load(open('src/data/city.json',encoding='utf-8'))
f,a=p.subplots(figsize=(15,9.5));x=c['features'][0]['geometry']['coordinates'][0];a.plot(*zip(*x),'r',lw=1)
for q in n['e']:
    m=[n['n'][q[0]]]+[q[5][i:i+2] for i in range(0,len(q[5]),2)]+[n['n'][q[1]]];a.plot(*zip(*m),color='#bbb',lw=.7)
for i,(k,v) in enumerate(r.items()):a.plot(*zip(*v),lw=1.6);a.text(*v[0],k,fontsize=8)
a.set_aspect(1/math.cos(math.radians(47.92)));p.tight_layout();p.savefig('map-tools/routes.png',dpi=75)
