// Gibt's bei dir? – Server ohne Abhängigkeiten (Node 18+). Start: node server.js
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const DB=path.join(process.env.DATA_DIR||__dirname,'data.json'),PORT=process.env.PORT||3000;
let db={users:[],items:[],msgs:[],sess:{},reports:[]};
try{db={...db,...JSON.parse(fs.readFileSync(DB,'utf8'))}}catch(e){}
let sv;const save=()=>{clearTimeout(sv);sv=setTimeout(()=>fs.writeFile(DB,JSON.stringify(db),()=>{}),200)};
const cl=new Set(),bump=()=>cl.forEach(r=>r.write('data: 1\n\n'));
const hs=(p,s)=>crypto.scryptSync(p,s,32).toString('hex');
const TYPES=['Verleihen','Verschenken','Tauschen'],CATS=['Werkzeug','Haushalt','Kinder','Garten','Sport & Freizeit','Bücher','Sonstiges'];
const pub=u=>({id:u.id,name:u.name,av:u.av||'',langs:u.langs||[],priv:u.priv});
const own=u=>({...pub(u),email:u.email});
const str=(v,n)=>String(v==null?'':v).slice(0,n);
const send=(res,c,o)=>{res.writeHead(c,{'Content-Type':'application/json'});res.end(JSON.stringify(o))};
const bad=(res,e,c=400)=>send(res,c,{e});
async function geo(plz,city){
  const get=async p=>{p.set('format','jsonv2');p.set('limit','1');p.set('addressdetails','1');p.set('accept-language','de');
    const r=await fetch('https://nominatim.openstreetmap.org/search?'+p,{headers:{'User-Agent':'GibtsBeiDir/1.0 (kontakt: siehe Impressum)'}});return r.json()};
  let p=new URLSearchParams();if(plz)p.set('postalcode',plz);if(city)p.set('city',city);
  let j=await get(p);
  if(!j[0]){j=await get(new URLSearchParams({q:(plz+' '+city).trim()}))}
  if(!j[0])return null;const a=j[0].address||{};
  return{lat:Math.round(j[0].lat*100)/100,lon:Math.round(j[0].lon*100)/100,place:((plz?plz+' ':'')+(a.city||a.town||a.village||a.municipality||city||'')).trim()};
}
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'};
http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://x'),tok=(req.headers.authorization||'').replace('Bearer ',''),meId=db.sess[tok],me=db.users.find(x=>x.id===meId);
  try{
    if(u.pathname==='/api/events'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache',Connection:'keep-alive'});res.write('retry: 3000\n\n');cl.add(res);req.on('close',()=>cl.delete(res));return}
    if(u.pathname==='/api/rev'){const la=+u.searchParams.get('lat'),lo=+u.searchParams.get('lon');if(!(Math.abs(la)<=90&&Math.abs(lo)<=180))return bad(res,'Ungültig');const j=await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&accept-language=de&lat=${la}&lon=${lo}`,{headers:{'User-Agent':'GibtsBeiDir/1.0 (kontakt: siehe Impressum)'}})).json().catch(()=>({}));const a=j.address||{},city=a.city||a.town||a.village||a.municipality||'',plz=a.postcode||'';return send(res,200,{plz,city,place:((plz?plz+' ':'')+city).trim()||'Mein Standort'})}
    if(u.pathname==='/api/geo'){const g=await geo(str(u.searchParams.get('plz'),10).trim(),str(u.searchParams.get('city'),60).trim()).catch(()=>null);return g?send(res,200,g):bad(res,'Ort nicht gefunden',404)}
    if(u.pathname==='/api/data'){
      const items=db.items.map(i=>{const o=db.users.find(x=>x.id===i.owner),show=me&&(me.id===i.owner||!o||!o.priv||o.priv.contact!==false);const c={...i};if(!show){delete c.email;delete c.phone}return c});
      const msgs=me?db.msgs.filter(m=>m.b===me.id||(db.items.find(i=>i.id===m.i)||{}).owner===me.id):[];
      return send(res,200,{items,msgs,users:db.users.map(x=>me&&x.id===me.id?own(x):pub(x)),me:me?me.id:null});
    }
    if(req.method==='POST'&&u.pathname.startsWith('/api/')){
      let raw='';for await(const c of req){raw+=c;if(raw.length>8e6)return bad(res,'Zu groß',413)}
      const b=JSON.parse(raw||'{}'),a=u.pathname.slice(5);
      if(a==='register'){
        const em=str(b.email,100).trim().toLowerCase(),nm=str(b.name,40).trim();
        if(!/^\S+@\S+\.\S+$/.test(em))return bad(res,'Bitte gib eine gültige E-Mail-Adresse ein.');
        if(str(b.pw,200).length<6)return bad(res,'Das Passwort braucht mindestens 6 Zeichen.');
        if(nm.length<2)return bad(res,'Bitte gib deinen Namen an.');
        if(db.users.some(x=>x.email===em))return bad(res,'Mit dieser E-Mail gibt es schon ein Konto.');
        const salt=crypto.randomBytes(16).toString('hex'),us={id:'u'+Date.now().toString(36)+crypto.randomBytes(3).toString('hex'),name:nm,email:em,salt,h:hs(b.pw,salt),av:'',langs:(Array.isArray(b.langs)?b.langs:[]).slice(0,10).map(x=>str(x,3)),priv:{name:true,contact:true}};
        db.users.push(us);const t=crypto.randomBytes(24).toString('hex');db.sess[t]=us.id;save();bump();return send(res,200,{token:t,user:own(us)});
      }
      if(a==='login'){
        const us=db.users.find(x=>x.email===str(b.email,100).trim().toLowerCase());
        if(!us||!crypto.timingSafeEqual(Buffer.from(hs(str(b.pw,200),us.salt)),Buffer.from(us.h)))return bad(res,'E-Mail oder Passwort stimmt nicht.',401);
        const t=crypto.randomBytes(24).toString('hex');db.sess[t]=us.id;save();return send(res,200,{token:t,user:own(us)});
      }
      if(!me)return bad(res,'Bitte melde dich an.',401);
      if(a==='me'){
        if(b.name!=null&&str(b.name,40).trim().length>=2)me.name=str(b.name,40).trim();
        if(typeof b.av==='string'&&(b.av===''||(b.av.startsWith('data:image/')&&b.av.length<300000)))me.av=b.av;
        if(Array.isArray(b.langs))me.langs=b.langs.slice(0,10).map(x=>str(x,3));
        if(b.priv)me.priv={name:b.priv.name!==false,contact:b.priv.contact!==false};
        save();bump();return send(res,200,{ok:1});
      }
      if(a==='me/del'){db.items=db.items.filter(i=>i.owner!==me.id);db.msgs=db.msgs.filter(m=>m.b!==me.id&&db.items.some(i=>i.id===m.i));db.users=db.users.filter(x=>x.id!==me.id);for(const k in db.sess)if(db.sess[k]===me.id)delete db.sess[k];save();bump();return send(res,200,{ok:1})}
      if(a==='item'){
        const x=b.item||{};if(!/^i[a-z0-9]{3,24}$/.test(str(x.id,30)))return bad(res,'Ungültig');
        const old=db.items.find(i=>i.id===x.id);if(old&&old.owner!==me.id)return bad(res,'Nicht erlaubt',403);
        const lat=+x.lat,lon=+x.lon;if(!(lat>=-90&&lat<=90&&lon>=-180&&lon<=180)||x.lat==null)return bad(res,'Bitte wähle einen Ort.');
        if(str(x.title,60).trim().length<3)return bad(res,'Titel zu kurz.');
        const it={id:x.id,owner:me.id,ts:old?old.ts:Date.now(),title:str(x.title,60).trim(),type:TYPES.includes(x.type)?x.type:TYPES[0],cat:CATS.includes(x.cat)?x.cat:CATS[0],desc:str(x.desc,1000),plz:str(x.plz,10),city:str(x.city,60),place:str(x.place,80),lat,lon,email:str(x.email,100),phone:str(x.phone,30),gone:!!x.gone,imgs:(Array.isArray(x.imgs)?x.imgs:[]).filter(s=>typeof s==='string'&&s.startsWith('data:image/')&&s.length<400000).slice(0,4)};
        if(old)Object.assign(old,it);else db.items.unshift(it);save();bump();return send(res,200,{ok:1});
      }
      if(a==='item/del'){db.items=db.items.filter(i=>!(i.id===b.id&&i.owner===me.id));db.msgs=db.msgs.filter(m=>db.items.some(i=>i.id===m.i));save();bump();return send(res,200,{ok:1})}
      if(a==='msg'){
        const it=db.items.find(i=>i.id===b.i),t=str(b.t,500).trim();if(!it||!t)return bad(res,'Ungültig');
        if(!(b.b===me.id||it.owner===me.id)||!db.users.some(x=>x.id===b.b))return bad(res,'Nicht erlaubt',403);
        db.msgs.push({i:it.id,b:b.b,f:me.id,t,ts:Date.now()});save();bump();return send(res,200,{ok:1});
      }
      if(a==='report'){db.reports.push({id:str(b.id,30),by:me.id,ts:Date.now()});save();return send(res,200,{ok:1})}
      return bad(res,'Unbekannt',404);
    }
    const f=path.join(__dirname,u.pathname==='/'?'index.html':path.normalize(u.pathname).replace(/^(\.\.[\/\\])+/,''));
    if(!f.startsWith(__dirname)||!fs.existsSync(f)||fs.statSync(f).isDirectory()||/data\.json|server\.js/.test(f)){res.writeHead(404);return res.end('Nicht gefunden')}
    res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);
  }catch(e){console.error(e);bad(res,'Serverfehler',500)}
}).listen(PORT,()=>console.log('Läuft auf http://localhost:'+PORT));
