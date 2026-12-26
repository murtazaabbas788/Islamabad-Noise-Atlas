const tabs={dashboard:'Dashboard',layers:'Layers',analysis:'Spatial analysis',export:'Download data',sources:'Sources'};
const layerLabels={noise:'Noise sites',boundary:'Islamabad boundary',roads:'Major roads',landuse:'Land use',hospitals:'Hospitals',education:'Education',idw:'IDW estimate'};
const loaded={},busy=new Set();
let analysisResult=null,runId=0,method='nearby',radius=100;
$('rail').innerHTML=Object.keys(tabs).map(k=>'<button data-tab="'+k+'" title="'+tabs[k]+'">'+icon(k,21)+cap(k)+'</button>').join('');
$('rail').onclick=e=>{const b=e.target.closest('button');if(b)showPanel(panel===b.dataset.tab?null:b.dataset.tab)};
$('close').onclick=()=>showPanel(null);
function showPanel(key){
 panel=key;$('sidebar').hidden=!key;
 for(const b of $('rail').children)b.classList.toggle('active',b.dataset.tab===panel);
 renderPanel();map.invalidateSize({animate:false});
 if(!small.matches&&boundary){if(map.getZoom()<12)reset()}
}
function renderPanel(){
 if(!panel)return;
 $('title').textContent=tabs[panel];
 if(!now.length){$('panel').textContent='Loading observations…';return}
 $('panel').innerHTML='<div class="date">18 Dec 2026 · '+periods[period]+' PKT · Simulated</div>'+({dashboard:overview,layers:layersPanel,analysis:analysisPanel,export:exportPanel,sources:sourcePanel})[panel]();
 $('panel').scrollTop=0;
}
function ranking(p,i){
 return '<button class="rank" data-site="'+p.site_id+'" title="'+esc(p.location_name)+'"><small>0'+(i+1)+'</small>'+badge(p)+'<b>'+esc(p.location_name)+'</b>'+p.noise_db.toFixed(1)+'</button>';
}
function overview(){
 const mean=now.reduce((sum,f)=>sum+f.properties.noise_db,0)/now.length;
 const metric=(name,val,unit)=>'<div class="metric"><small>'+name+'</small><strong>'+val+'<small>'+unit+'</small></strong></div>';
 const db=distribution==='noise';
 const lines=(db?bands:Object.keys(places)).map((v,i)=>{
   const n=now.filter(({properties:p})=>db?band(p.noise_db)===i:p.area_type===v).length;
   return '<div class="line">'+(db?dot(colors[i]):icon(v,15))+'<span>'+(db?v:places[v])+'</span><div class="track"><div style="width:'+100*n/now.length+'%;background:'+(db?colors[i]:'#0e9286')+'"></div></div><b>'+n+'</b></div>';
 }).join('');
 return '<div class="grid">'+metric('Mean level',mean.toFixed(2),'dB')+metric('Peak level',now[0].properties.noise_db,'dB')+'</div>'+
 '<section><div class="spread"><h2 style="margin:0">Distribution</h2><span class="pill">'+now.length+' sites</span></div><div class="tabrow"><button data-dist="noise" class="'+(db?'active':'')+'">Noise level</button><button data-dist="site" class="'+(!db?'active':'')+'">Site category</button></div>'+lines+
 '<p style="margin-top:8px">'+now.length+' observations shown · '+all.length+' across all periods</p></section>'+
 '<section><h2 class="spread">Top 5 locations <small>dB</small></h2>'+now.slice(0,5).map((f,i)=>ranking(f.properties,i)).join('')+'</section>'+
 '<p class="note">Select a location to compare all four periods. Colour shows the simulated level, not NEQS compliance.</p>';
}
function layersPanel(){
 return '<h2>Map overlays</h2>'+Object.entries(layerLabels).map(([k,v])=>
 '<label class="toggle">'+icon(({noise:'noise',idw:'analysis',hospitals:'hospital',education:'educational',landuse:'layers'})[k]||k)+v+'<input data-layer="'+k+'" type="checkbox" '+(map.hasLayer(groups[k])?'checked ':'')+(busy.has(k)?'disabled':'')+'></label>').join('')+
 '<details open><summary>Site symbols</summary><div class="grid">'+Object.entries(places).map(([k,v])=>'<div class="flex">'+icon(k)+' '+v+'</div>').join('')+'</div></details>'+
 '<p class="note">IDW estimates a surface from all 50 simulated values. Blank areas have insufficient local support. Change the basemap at the top right.</p>';
}
async function toggleLayer(key,on){
 if(!on){groups[key].remove();return}
 if(key==='idw'){surface();groups.idw.addTo(map);return}
 if(!['noise','boundary'].includes(key)&&!loaded[key]){
   busy.add(key);renderPanel();
   try{
    const data=await api('layers/'+key);
    const renderer=L.canvas({pane:key});
    const colorsByType={commercial:'#db6994',park:'#288652',industrial:'#8757ac',grass:'#95b84d',forest:'#328759',retail:'#d77828',residential:'#637fb1'};
    L.geoJSON(data,{renderer,pane:key,
      pointToLayer:(f,ll)=>L.circleMarker(ll,{renderer,radius:4,weight:1.4,color:'#fff',fillColor:key==='hospitals'?'#cc3278':'#4553cb',fillOpacity:1}),
      style:f=>({renderer,color:key==='roads'?'#ba6029':colorsByType[f.properties.kind]||'#3e9e91',weight:key==='roads'?2:1,fillOpacity:.35}),
      onEachFeature:(f,l)=>l.bindTooltip(esc(f.properties.name)+' · '+esc(f.properties.kind||layerLabels[key]))
    }).addTo(groups[key]);
    loaded[key]=true;
   }catch(e){notify(e.message);return}
   finally{busy.delete(key);if(panel==='layers')renderPanel()}
 }
 groups[key].addTo(map);if(panel==='layers')renderPanel();
}
// Illustrative IDW. Calculate in local kilometres and mask to the supplied boundary.
const surfaces={};
function surface(){
 groups.idw.clearLayers();
 const bounds=boundary.getBounds();
 if(!surfaces[period]){
   const canvas=document.createElement('canvas'),w=canvas.width=320,h=canvas.height=246;
   const ctx=canvas.getContext('2d'),sw=bounds.getSouthWest(),ne=bounds.getNorthEast();
   const sx=111.32*Math.cos(bounds.getCenter().lat*Math.PI/180),sy=111.32;
   const coords=now.map(f=>[f.geometry.coordinates[0]*sx,f.geometry.coordinates[1]*sy,f.properties.noise_db]);
   const project=ll=>map.options.crs.project(ll);
   const a=project(sw),b=project(ne);
   ctx.beginPath();
   for(const poly of boundary.toGeoJSON().features[0].geometry.coordinates){
    for(const ring of poly){
     ring.forEach(([x,y],i)=>{
       const pt=project(L.latLng(y,x));
       ctx[i?'lineTo':'moveTo'](w*(pt.x-a.x)/(b.x-a.x),h*(b.y-pt.y)/(b.y-a.y));
     });ctx.closePath();
    }
   }
   ctx.clip('evenodd');
   for(let j=0;j<h;j++){
    const y=map.options.crs.unproject(L.point(a.x,b.y-(b.y-a.y)*(j+.5)/h)).lat*sy;
    for(let i=0;i<w;i++){
     const x=(sw.lng+(ne.lng-sw.lng)*(i+.5)/w)*sx;
     let weight=0,sum=0,n=0;
     for(const [px,py,value] of coords){
       const d2=(px-x)**2+(py-y)**2;
       if(d2>36)continue;
       const factor=1/Math.max(d2,.000001);
       n++;sum+=value*factor;weight+=factor;
     }
     if(n>=3){ctx.fillStyle=color(sum/weight);ctx.fillRect(i,j,1,1)}
    }
   }
   surfaces[period]=canvas.toDataURL();
 }
 L.imageOverlay(surfaces[period],bounds,{pane:'idw',opacity:.55}).addTo(groups.idw);
}
const methods={'nearby':'Near sensitive facilities','nearest-roads':'Nearest major road','landuse-stats':'Land-use comparison','top-sites':'Highest five in boundary','hospital-buffers':'Hospital buffers'};
const explanations={'nearby':'ST_DWithin · Sites near hospital or education points.','nearest-roads':'ST_Distance · Straight-line metres to the closest trunk, primary or secondary road.','landuse-stats':'ST_Intersects · Arithmetic means by polygon type. A site can intersect multiple classes.','top-sites':'ST_Within · Highest simulated values inside the boundary. This is a ranking, not a statistical cluster test.','hospital-buffers':'ST_Buffer · Screening areas around hospital points. These are not official silence zones.'};
const options=(obj,sel)=>Object.entries(obj).map(([k,v])=>'<option value="'+k+'" '+(k===sel?'selected':'')+'>'+v+'</option>').join('');
function analysisPanel(){
 return '<label for="method">Spatial query</label><select id="method">'+options(methods,method)+'</select><p class="note">'+explanations[method]+'</p>'+
 (['nearby','hospital-buffers'].includes(method)?'<label for="radius">Radius in metres (1–5000)</label><input id="radius" type="number" min="1" max="5000" step="1" value="'+radius+'">':'')+
 '<button id="run" class="action">Run analysis</button><div id="answer">'+(analysisResult?resultHTML():'')+'</div>';
}
let extra=null;
const cartography=L.canvas({pane:'analysis',padding:.25});
const landColors={commercial:'#942e68',retail:'#b85b08',residential:'#2667aa',park:'#13744c',grass:'#92af31',industrial:'#634b98',forest:'#256945',recreation_ground:'#00988d'};
function hint(txt){$('mapNote').textContent=txt;$('mapNote').hidden=!txt}
function displaySites(ids){
 for(const [id,m] of markers){
   if(!ids||ids.has(id))groups.noise.addLayer(m);
   else groups.noise.removeLayer(m);
 }
}
function clearAnalysis(){
 for(const m of markers.values())if(m.getTooltip())m.unbindTooltip();
 runId++;groups.analysis.clearLayers();analysisResult=null;extra=null;hint('');
 $('clear').hidden=true;map.closePopup();
 displaySites();
 if(panel==='analysis'||(panel==='export'&&now.length))renderPanel();
}
$('clear').onclick=()=>{clearAnalysis();reset()};
function plotGeo(data,style){
 return L.geoJSON(data,{renderer:cartography,interactive:false,pane:'analysis',style}).addTo(groups.analysis);
}
function facility(ll,label,type){
 const col=type==='hospital'?'#a32e5c':'#2856ab';
 L.circleMarker(ll,{renderer:cartography,radius:5,weight:1.5,color:'#ddf1ee',fillColor:col,fillOpacity:1})
  .bindTooltip(esc(label)).addTo(groups.analysis);
}
function llOf(f){return L.GeoJSON.coordsToLatLng(f.geometry.coordinates)}
function roadFocus(id){
 const f=analysisResult.features.find(f=>f.properties.site_id===id);
 if(!f)return;
 const p=f.properties;
 const from=llOf(f),to=L.GeoJSON.coordsToLatLng(JSON.parse(p.road_endpoint).coordinates);
 groups.analysis.clearLayers();displaySites(new Set([id]));
 const segment=extra.features.filter(r=>r.properties.id===p.road_id);
 plotGeo({type:'FeatureCollection',features:segment},{color:'#a5410e',weight:5,opacity:.8});
 if(p.distance_m>0){
   L.polyline([from,to],{renderer:cartography,weight:7,color:'#e8efeb',interactive:false}).addTo(groups.analysis);
   L.polyline([from,to],{renderer:cartography,weight:4,color:'#063e87',dashArray:'7 6',interactive:false}).addTo(groups.analysis);
   L.circleMarker(to,{renderer:cartography,radius:6,weight:2,color:'#103b62',fillColor:'#78ebd6',fillOpacity:1}).addTo(groups.analysis);
 }
 map.fitBounds([from,to],{padding:[65,88],maxZoom:17,animate:false});
 hint(p.location_name+' → '+p.road_name+' · '+p.distance_m+' m');
}
function paintAnalysis(data,method){
 groups.noise.addTo(map);reset();
 const set=new Set(data.features?.map(f=>f.properties.site_id));
 if(method==='nearby'){
   displaySites(set);
   plotGeo(extra,{weight:1,color:'#006e7c',fillOpacity:.12});
   for(const {properties:p} of extra.features)facility([p.lat,p.lon],p.name,p.kind);
   hint(radius+' m around facilities · hospital in pink, education in blue. Zoom in for detail.');
 }else if(method==='top-sites'){
   displaySites(set);
   data.features.forEach((f,i)=>{
     const m=markers.get(f.properties.site_id);
     m.bindTooltip('#'+(i+1)+'  '+f.properties.noise_db+' dB',{permanent:true,direction:i%2?'left':'right',className:'rankTag',offset:[i%2?-14:14,-10]});
   });
   const bounds=L.latLngBounds(data.features.map(llOf));
   map.fitBounds(bounds,{paddingTopLeft:[90,80],paddingBottomRight:[110,100],maxZoom:13,animate:false});
   hint('Highest five · simulated '+period+' levels');
 }else if(method==='hospital-buffers'){
   displaySites(new Set());
   plotGeo(data,{color:'#006c70',weight:1.6,fillOpacity:.2});
   for(const f of extra.features)facility(llOf(f),f.properties.name,'hospital');
   hint('Hospital centres · '+radius+' m screening areas');
 }else if(method==='landuse-stats'){
   plotGeo(extra,f=>({weight:1.3,color:landColors[f.properties.kind]||'#527276',fillOpacity:.46}));
   hint('Polygons show land use · pin colours show dB');
 }else{
   plotGeo(extra,{weight:2,color:'#a2411c',opacity:.85});
   hint('Select a site in the list to see its nearest road link');
 }
}
async function analyze(){
 if($('radius')){
   if(!$('radius').value||!$('radius').reportValidity()){notify('Enter a whole radius from 1 to 5000 m.');return}
   radius=Number($('radius').value);
 }
 clearLocation();clearAnalysis();const ticket=runId;
 $('run').disabled=true;$('run').textContent='Running…';
 if($('radius'))$('radius').disabled=true;
 try{
   const supplement={'nearby':()=>api('facility-areas?radius='+radius),
     'nearest-roads':()=>api('layers/roads'),'landuse-stats':()=>api('layers/landuse'),'hospital-buffers':()=>api('layers/hospitals')};
   const [data,more]=await Promise.all([api(method+'?period='+period+'&radius='+radius),supplement[method]?.()]);
   if(ticket!==runId)return;
   analysisResult=data;extra=more;paintAnalysis(data,method);
   $('clear').hidden=false;
 }catch(e){if(ticket===runId){clearAnalysis();notify(e.message)}}
 finally{if(ticket===runId&&panel==='analysis')renderPanel()}
}
function resultHTML(){
 const data=analysisResult;
 if(data.categories)return '<section><h2>By land use</h2><table><tr><th>Class</th><th>Sites</th><th>Mean dB</th></tr>'+data.categories.map(r=>'<tr><td>'+dot(landColors[r.land_use]||'#91a1aa')+' '+esc(r.land_use)+'</td><td>'+r.sites+'</td><td>'+r.mean_db.toFixed(2)+'</td></tr>').join('')+'</table></section>';
 const road=method==='nearest-roads';
 const list=data.features.map(f=>f.properties).sort((a,b)=>road?b.distance_m-a.distance_m:b.noise_db-a.noise_db);
 return '<section><h2>'+list.length+(method==='hospital-buffers'?' buffers · '+radius+' m':' matched sites')+'</h2>'+
 (method==='hospital-buffers'?'<p>Zoom in to see individual screening areas.</p>':list.map(p=>'<button class="rank" data-site="'+p.site_id+'"><b>'+esc(p.location_name)+(road?'<br><small>'+esc(p.road_name)+'</small>':'')+'</b>'+(road?p.distance_m+' m':p.noise_db+' dB')+'</button>').join(''))+'</section>';
}
function exportPanel(){
 const sets={period:'Selected period · '+now.length,visible:'Sites inside map view',all:'All periods · '+all.length,boundary:'Islamabad boundary',hospitals:'Hospitals',education:'Education',roads:'Major roads',landuse:'Land use'};
 if(analysisResult)sets.result='Latest analysis';
 return '<label for="dataset">Dataset</label><select id="dataset">'+options(sets,'period')+'</select><label for="format">File format</label><select id="format"><option value="csv">CSV · UTF-8</option><option value="geojson">GeoJSON · WGS 84</option></select><button id="download" class="action">'+icon('export')+'Download</button><p class="note">CSV includes coordinates for points and GeoJSON geometry text for lines and polygons. Noise data is simulated. Land-use statistics are tabular and export as CSV only.</p>';
}
async function download(){
 const key=$('dataset').value,fmt=$('format').value,stamp=period;
 let features,records;
 if(key==='result'&&analysisResult.categories){records=analysisResult.categories.map(r=>({...r,time_period:stamp,data_type:'synthetic'}))}
 else if(key==='result')features=analysisResult.features.map(f=>({...f,properties:{...f.properties,analysis:method,...(method==='hospital-buffers'?{radius_m:radius}:{time_period:stamp,data_type:'synthetic'}),...(method==='nearby'?{radius_m:radius}:{})}}));
 else if(key==='all')features=all;
 else if(key==='period')features=now;
 else if(key==='visible')features=now.filter(f=>map.getBounds().contains(markers.get(f.properties.site_id).getLatLng()));
 else features=(await api(key==='boundary'?key:'layers/'+key)).features;
 if(!(records||features).length)return notify('No records in this selection.');
 let file;
 if(fmt==='csv'){
   records=records||features.map(({properties:p,geometry:g})=>g.type==='Point'?{...p,latitude:g.coordinates[1],longitude:g.coordinates[0]}:{...p,geometry:JSON.stringify(g)});
   const cols=Object.keys(records[0]);
   function quote(v){
     let s=String(v??'');
     if(typeof v==='string'&&/^[\s]*[=+@-]/.test(s))s="'"+s;
     return '"'+s.replaceAll('"','""')+'"';
   }
   file=new Blob(['\ufeff',cols.join(',')+'\r\n',records.map(r=>cols.map(k=>quote(r[k])).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 }else file=new Blob([JSON.stringify({type:'FeatureCollection',features})],{type:'application/geo+json'});
 const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='islamabad_'+(key==='result'?method:key)+(['period','visible','result'].includes(key)?'_'+stamp:'')+'.'+fmt;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000);
}
function sourcePanel(){
 return '<h2>Islamabad, Pakistan</h2><p class="note">50 proposed sampling locations · Four periods · 18 Dec 2026. The study boundary is the project’s Islamabad district polygon (ID 55). Its original publisher is unverified.</p>'+
 '<details open><summary>Observations & methods</summary><p>200 synthetic observations generated by site category and time of day with random variation (seed 42). No field measurements or live readings. The mean is arithmetic, not a measured Leq.</p><p>IDW uses inverse squared distance, a 6 km neighbourhood and at least three sites per cell. It is an illustrative surface clipped to the study area, not an acoustic prediction.</p></details>'+
 '<details><summary>Roads, facilities & land use</summary><p>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · ODbL. OSM-derived sampling points, roads, hospitals, education and land use. Local display uses simplified linework. 22 sites lack a matching polygon and four intersect multiple classes.</p></details>'+
 '<details><summary>Noise standards</summary><p><a href="https://environment.gov.pk/SiteImage/Misc/files/Rules/SRO2010NEQSAirWaterNoise.pdf#page=6" target="_blank" rel="noopener">Pakistan EPA · S.R.O. 1064(I)/2010</a>. NEQS reference limits from July 2012. The legend is descriptive. These observations cannot establish violations.</p></details>'+
 '<details><summary>Basemaps & software</summary><p>OpenStreetMap streets. Dark uses a local colour filter on the same tiles. '+topoCredit+'. '+satelliteCredit+'. Imagery dates vary by location. Leaflet, Flask, GeoAlchemy2 and PostGIS.</p></details>';
}
$('panel').onclick=e=>{
 const target=e.target.closest('button');if(!target)return;
 if(target.dataset.dist){distribution=target.dataset.dist;renderPanel()}
 if(target.id==='run')analyze();
 if(target.id==='download')download().catch(e=>notify(e.message));
};
$('panel').onchange=e=>{
 const el=e.target;
 if(el.dataset.layer)toggleLayer(el.dataset.layer,el.checked);
 if(el.id==='method'){method=el.value;clearAnalysis()}
 if(el.id==='radius'&&analysisResult&&Number(el.value)!==radius){
   const typed=el.value;clearAnalysis();$('radius').value=typed;$('answer').textContent='Run again for the new radius.';
 }
 if(el.id==='dataset'){
  const onlyCSV=el.value==='result'&&analysisResult?.categories;
  $('format').disabled=!!onlyCSV;if(onlyCSV)$('format').value='csv';
 }
};
