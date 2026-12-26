'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const periods={morning:'08:00',afternoon:'14:00',evening:'18:00',night:'23:00'};
const places={traffic:'Traffic',residential:'Residential',hospital:'Hospital',educational:'Education',commercial:'Commercial',park:'Park'};
const colors=['#128363','#87b429','#efb422','#ee6827','#c82450'];
const bands=['< 50','50–<60','60–<70','70–<80','80+'];
const band=value=>[50,60,70,80].filter(limit=>value>=limit).length;
const color=value=>colors[band(value)];
const ink=value=>[1,2,3].includes(band(value))?'#102636':'white';
const badge=p=>'<span class="badge" style="background:'+color(p.noise_db)+';color:'+ink(p.noise_db)+'">'+icon(p.area_type,17)+'</span>';
const dot=c=>'<i class="dot" style="background:'+c+'"></i>';
const small=matchMedia('(max-width:945px)');
let period='evening',panel='dashboard',distribution='noise',all=[],now=[],boundary,baseName='Streets';
let toastTimer;
function notify(message){
 $('toast').textContent=message;$('toast').hidden=false;
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4400);
}
async function api(path,options={}){
 const response=await fetch('/api/'+path,options);
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Request failed. Check Flask.');
 return result;
}
const map=L.map('map',{zoomControl:false,zoomSnap:.1,minZoom:3,maxZoom:19,preferCanvas:true});
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>');
L.control.scale({imperial:false}).addTo(map);
const bases={
 Streets:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
 Topo:'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
 Satellite:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
 Dark:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
 Local:null
};
const satelliteCredit='<a href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer">Esri World Imagery</a> · Esri, Vantor, Earthstar Geographics and the GIS User Community';
const topoCredit='SRTM · Map style © <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA</a>)';
let tiles,local;
const groups={};
for(const [index,key] of ['landuse','roads','idw','boundary','hospitals','education','analysis','noise'].entries()){
 map.createPane(key).style.zIndex=String(360+index*24);
 groups[key]=L.layerGroup();
}
groups.boundary.addTo(map);groups.noise.addTo(map);groups.analysis.addTo(map);
function localLayer(){
 const render=L.canvas({pane:'tilePane'});
 return L.layerGroup([
 ...['blocks','green'].map((k,i)=>L.polygon(contextMap[k].map(r=>[r]),{interactive:false,renderer:render,stroke:false,fillOpacity:.65,fillColor:i?'#91c3a3':'#bfd2d8'})),
 ...['minor','major'].map((k,i)=>L.polyline(contextMap[k],{renderer:render,interactive:false,color:i?'#fff':'#95acb7',weight:i?2:.8}))
 ]);
}
function setBase(key){
 baseName=key;
 if(tiles)tiles.remove();
 if(local)local.remove();
 $('map').classList.toggle('dark',key==='Dark');
 $('map').classList.toggle('satellite',key==='Satellite');
 $('base').innerHTML=icon('map')+'<span>'+key+'</span>'+icon('down',15);
 $('base').ariaLabel='Basemap: '+key;
 $('choices').hidden=true;$('base').setAttribute('aria-expanded','false');
 $('choices').innerHTML=Object.keys(bases).map(k=>'<button data-base="'+k+'" class="'+(k===key?'active':'')+'">'+icon(k===key?'check':'map')+({Streets:'OpenStreetMap',Topo:'OpenTopoMap',Satellite:'Satellite · Esri',Dark:'Dark streets',Local:'Local layers'})[k]+'</button>').join('');
 if(key==='Local'){
   local=local||localLayer();local.addTo(map);$('status').hidden=false;$('status').textContent='Local map · study area only';
 }else{
   $('status').hidden=true;
   const layer=L.tileLayer(bases[key],{maxZoom:19,maxNativeZoom:['Satellite','Topo'].includes(key)?17:19,updateWhenIdle:true,
     keepBuffer:2,attribution:key==='Satellite'?satelliteCredit:key==='Topo'?topoCredit:''});
   let errors=0,loaded=0;
   layer.on('tileerror',()=>errors++).on('tileload',()=>loaded++).on('load',()=>{
     if(tiles!==layer||!map.hasLayer(layer))return;
     if(!loaded&&errors){setTimeout(()=>{if(tiles===layer&&map.hasLayer(layer)&&!loaded){setBase('Local');notify('Tiles unavailable. Local layers loaded. Retry from Basemap.')}},100)}
     else if(errors){notify('Some map tiles failed to load. Try Local if coverage is incomplete.');errors=0}
   });
   tiles=layer;layer.addTo(map);
 }
 groups.boundary.eachLayer(l=>l.setStyle(boundaryStyle()));
}
function boundaryStyle(){
 return {pane:'boundary',renderer:boundaryRenderer,color:['Dark','Satellite'].includes(baseName)?'#67ffe8':'#00675f',weight:2.6,fillOpacity:.045,interactive:false}
}
const boundaryRenderer=L.svg({pane:'boundary'});
$('choices').onclick=e=>{const b=e.target.closest('button');if(b)setBase(b.dataset.base)};
$('base').onclick=()=>{$('choices').hidden=!$('choices').hidden;$('base').setAttribute('aria-expanded',!$('choices').hidden)};
function reset(){
 map.closePopup();
 if(boundary)map.fitBounds(boundary.getBounds(),{paddingTopLeft:[14,58],paddingBottomRight:[26,72],animate:false});
}
$('reset').onclick=()=>{clearLocation();reset()};
$('zoomIn').onclick=()=>map.zoomIn();$('zoomOut').onclick=()=>map.zoomOut();
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{notify('Use the browser full-screen command.')}};
$('legend').innerHTML='<b>dB</b>'+bands.map((v,i)=>'<span class="legendItem">'+dot(colors[i])+v+'</span>').join('');
const markers=new Map();
function popup(p,ll){
 const metric=(k,v)=>'<div><small>'+k+'</small>'+v+'</div>';
 const points=all.filter(x=>x.properties.site_id===p.site_id).map(x=>x.properties);
 const trace=points.map(o=>'<div><b>'+o.noise_db+'</b><i style="background:'+color(o.noise_db)+';height:'+Math.max(2,o.noise_db*.33)+'px"></i>'+periods[o.time_period]+'</div>').join('');
 return '<div class="popTitle">'+badge(p)+'<div><b>'+esc(p.location_name)+'</b><small>'+places[p.area_type]+' · Site '+p.site_id+'</small></div></div>'+
 '<div class="popbody"><div class="grid">'+metric('Simulated level',dot(color(p.noise_db))+' '+p.noise_db+' dB')+metric(cap(period),periods[period]+' PKT')+
 metric('Latitude',ll.lat.toFixed(5))+metric('Longitude',ll.lng.toFixed(5))+'</div><div class="trace">'+trace+'</div></div>';
}
function draw(){
 map.closePopup();groups.noise.clearLayers();markers.clear();
 now=all.filter(f=>f.properties.time_period===period).sort((a,b)=>b.properties.noise_db-a.properties.noise_db||a.properties.site_id-b.properties.site_id);
 for(const {geometry,properties:p} of now){
   const ll=L.latLng(geometry.coordinates[1],geometry.coordinates[0]);
   const size=map.getZoom()<10?19:map.getZoom()<11?24:30;
   const marker=L.marker(ll,{pane:'noise',title:p.location_name+' · '+p.noise_db+' dB',icon:L.divIcon({
     className:'site',iconSize:[size,size],iconAnchor:[size/2,size-1],popupAnchor:[0,-size+4],
     html:'<span class="pin" style="background:'+color(p.noise_db)+';color:'+ink(p.noise_db)+'">'+icon(p.area_type,Math.max(12,size-10))+'</span>'
   })});
   marker.bindPopup(()=>popup(p,ll),{minWidth:254,maxWidth:264,autoPanPaddingTopLeft:[12,90],autoPanPaddingBottomRight:[50,94]});
   marker.addTo(groups.noise);markers.set(p.site_id,marker);
 }
 $('periods').innerHTML=Object.keys(periods).map(k=>'<button aria-pressed="'+(k===period)+'" data-period="'+k+'" class="'+(k===period?'active':'')+'">'+icon(k,16)+cap(k)+'</button>').join('');
 if(map.hasLayer(groups.idw))surface();
}
map.on('zoomend',()=>{
 const size=map.getZoom()<10?19:map.getZoom()<11?24:30;
 for(const marker of markers.values()){
  const el=marker.getElement();
  if(!el)continue;
  Object.assign(el.style,{width:size+'px',height:size+'px',marginLeft:-size/2+'px',marginTop:(1-size)+'px'});
  el.querySelector('svg').setAttribute('width',Math.max(12,size-10));
  el.querySelector('svg').setAttribute('height',Math.max(12,size-10));
 }
});
function go(id){
 if(small.matches)showPanel(null);
 groups.noise.addTo(map);const marker=markers.get(Number(id));
 if(!marker)return;
 $('find').value='';$('results').replaceChildren();
 if(analysisResult&&method==='nearest-roads'){roadFocus(Number(id));return}
 if(!groups.noise.hasLayer(marker))clearAnalysis();
 map.setView(marker.getLatLng(),14,{animate:false});marker.openPopup();
 if(panel==='layers')renderPanel();
}
function search(){
 const query=$('find').value.trim().toLowerCase();
 const hits=now.filter(f=>f.properties.location_name.toLowerCase().includes(query));
 $('results').innerHTML=!query?'':hits.map(({properties:p})=>'<button data-site="'+p.site_id+'">'+badge(p)+esc(p.location_name)+' · '+p.noise_db+' dB</button>').join('')||'<p class="note">No matching site</p>';
}
$('find').oninput=search;
$('find').onkeydown=e=>{if(e.key==='Enter')$('results').querySelector('button')?.click();if(e.key==='Escape')$('results').replaceChildren()};
document.addEventListener('keydown',e=>{if(e.key==='/'&&!e.target.matches('input,select')&&!$('admin').open){e.preventDefault();$('find').focus()}});
document.addEventListener('click',e=>{
 if(!e.target.closest('.base')){$('choices').hidden=true;$('base').setAttribute('aria-expanded','false')}
 if(!e.target.closest('.search'))$('results').replaceChildren();
 const btn=e.target.closest('[data-site]');if(btn)go(btn.dataset.site);
});
function choosePeriod(key){
 clearLocation();$('results').replaceChildren();
 period=key;clearAnalysis();draw();renderPanel();$('find').value='';
}
$('periods').onclick=e=>{const b=e.target.closest('button');if(b)choosePeriod(b.dataset.period)};
async function refresh(){
 const data=await api('observations');
 if(!data.features.length)throw Error('No simulated records found for 18 December 2026.');
 all=data.features;for(const key in surfaces)delete surfaces[key];choosePeriod(period);
 $('connection').textContent='PostGIS connected  ·  '+all.length+' simulated observations';
}
async function start(){
 try{
  const data=await api('boundary');
  boundary=L.geoJSON(data,{style:boundaryStyle,interactive:false}).addTo(groups.boundary);
  showPanel(small.matches?null:'dashboard');reset();setBase('Streets');
  await refresh();
 }catch(e){$('connection').textContent='Connection error';$('status').hidden=false;$('status').textContent=e.message+' Check /api/health.'}
}
map.on('popupopen',()=>$('map').classList.add('popup-open'));
map.on('popupclose',()=>$('map').classList.remove('popup-open'));
let resizeTimer;
window.addEventListener('resize',()=>{
 clearTimeout(resizeTimer);
 resizeTimer=setTimeout(()=>{map.invalidateSize();if(map.getZoom()<12)reset()},150);
});
small.onchange=()=>showPanel(small.matches?null:'dashboard');

// Browser-only distance ranking. Coordinates are never sent to the Flask API.
const positionLayers=L.layerGroup().addTo(map);
let locationRequest=0;
function clearLocation(){
 locationRequest++;positionLayers.clearLayers();$('near').disabled=false;
 $('near').classList.remove('located');$('results').replaceChildren();
}
function locate(){
 if(!now.length)return notify('Wait for sites to load.');
 if(!window.isSecureContext||!navigator.geolocation)return notify('Location requires HTTPS or localhost.');
 if(small.matches)showPanel(null);
 clearAnalysis();clearLocation();
 const sequence=locationRequest;
 $('near').disabled=true;$('find').value='';
 $('results').innerHTML='<p>Finding your position…</p>';
 navigator.geolocation.getCurrentPosition(({coords})=>{
   if(sequence!==locationRequest)return;
   $('near').disabled=false;$('near').classList.add('located');
   const user=L.latLng(coords.latitude,coords.longitude);
   const nearest=now.map(({properties:p})=>({p,metres:user.distanceTo(markers.get(p.site_id).getLatLng())})).sort((a,b)=>a.metres-b.metres).slice(0,5);
   const print=d=>d<1000?Math.round(d)+' m':(d/1000).toFixed(2)+' km';
   const fitted=L.latLngBounds([]);
   groups.noise.addTo(map);
   for(const {p} of nearest){
     const ll=markers.get(p.site_id).getLatLng();fitted.extend(ll);
     L.circleMarker(ll,{pane:'analysis',color:'#005b8a',fillOpacity:.13,radius:13,weight:2,interactive:false}).addTo(positionLayers);
   }
   if(nearest[0].metres<25000){
     fitted.extend(user);
     L.circleMarker(user,{pane:'analysis',radius:8,weight:3,color:'#dbeaff',fillColor:'#2164cc',fillOpacity:1}).bindTooltip('Your approximate location').addTo(positionLayers);
   }
   map.fitBounds(fitted,{padding:[45,60],maxZoom:14,animate:false});
   $('results').innerHTML='<div class="spread"><small>Nearest five · GPS ±'+print(coords.accuracy)+'</small><button id="forget">Clear</button></div>'+
     nearest.map(({p,metres})=>'<button data-site="'+p.site_id+'">'+badge(p)+'<span>'+esc(p.location_name)+'</span><b>'+print(metres)+'</b></button>').join('');
   $('forget').onclick=()=>{clearLocation();reset()};
   if(panel==='layers')renderPanel();
 },err=>{
   if(sequence!==locationRequest)return;
   clearLocation();notify(err.code===1?'Location blocked. Allow location in browser site settings or search by name.':'Location unavailable. Check device location settings or search by name.');
 },{timeout:11000,maximumAge:30000,enableHighAccuracy:true});
}
$('near').onclick=locate;
$('find').oninput=()=>{clearLocation();search()};
