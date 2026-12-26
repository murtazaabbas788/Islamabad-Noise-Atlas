let account=null;
const dialog=$('admin');
const collection='admin/observations';
function message(s){$('feedback').textContent=s}
async function editScreen(id,notice=''){
 try{
  const {records}=await api(collection);
  if(!dialog.open)return;
  $('editor').innerHTML='<div class="spread"><span class="pill">'+esc(account.username)+'</span><button id="logout">Sign out</button></div>'+
   '<div class="tabrow"><button id="browse">View records ('+records.length+')</button><button id="add">+ Add observation</button></div>'+
   '<div id="recordArea"></div>';
  const siteList=Object.fromEntries(all.map(f=>[f.properties.site_id,f.properties.location_name]));
  const opts=Object.entries(siteList).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('');
  function render(p){
    const adding=!p,base=p?.day==='2026-12-18';
    $('browse').classList.toggle('active',!adding);
    $('add').classList.toggle('active',adding);
    let list=records.map(r=>'<option value="'+r.observation_id+'">#'+r.observation_id+' · '+esc(r.location_name)+' · '+r.day+' · '+cap(r.time_period)+'</option>').join('');
    $('recordArea').innerHTML=(adding?'':'<label for="record">Saved observation</label><select id="record">'+list+'</select>')+
     '<form id="edit"><label for="siteSelect">Sampling site</label><select id="siteSelect">'+opts+'</select>'+
     '<div class="grid"><div><label for="day">Simulation date</label><input id="day" type="date" required></div><div><label for="slot">Period · PKT</label><select id="slot">'+Object.entries(periods).map(([k,v])=>'<option value="'+k+'">'+cap(k)+' · '+v+'</option>').join('')+'</select></div></div>'+
     '<label for="reading">Simulated noise (dB)</label><input id="reading" type="number" min="0" max="150" step="0.1" required>'+
     '<p class="note">'+(base?'Study day · Only the level can change. Deletion is disabled.':'Additional dates are saved in PostgreSQL. The public map and exports stay on 18 Dec 2026.')+'</p>'+
     '<div class="flex"><button class="action">'+(adding?'Save new observation':'Update observation')+'</button>'+
     (!adding&&!base?'<button id="delete" type="button" class="secondary">Delete</button>':'')+'</div></form>';
    $('siteSelect').value=p?.site_id||7;
    $('day').value=p?.day||'2026-12-19';
    $('slot').value=p?.time_period||'evening';
    $('reading').value=p?.noise_db??'';
    for(const el of ['siteSelect','day','slot'])$(el).disabled=base;
    if(p){
     $('record').value=p.observation_id;
     $('record').onchange=()=>{message('');render(records.find(r=>r.observation_id===Number($('record').value)))};
    }
    async function save(method){
     const payload=method==='DELETE'?{}:{site_id:Number($('siteSelect').value),day:$('day').value,time_period:$('slot').value,noise_db:Number($('reading').value)};
     if(p)payload.revision=p.revision;
     const prompt=method==='DELETE'?'Permanently delete #'+p.observation_id+' · '+p.location_name+' · '+p.day+' '+p.time_period+'?':
       'Save '+siteList[payload.site_id]+' · '+payload.day+' '+payload.time_period+' · '+payload.noise_db+' dB?';
     if(!confirm(prompt))return;
     const form=$('edit');
     form.querySelectorAll('button').forEach(b=>b.disabled=true);
     try{
      const result=await api(collection+(p?'/'+p.observation_id:''),requestBody(method,payload));
      const msg=({POST:'Created',PUT:'Updated',DELETE:'Deleted'})[method]+' observation #'+result.observation_id+'.';
      if(base)await refresh();
      await editScreen(method==='DELETE'?null:result.observation_id,msg);
     }catch(err){
      if(err.message.includes('Sign in'))loginScreen();message(err.message);
      form.querySelectorAll('button').forEach(b=>b.disabled=false);
     }
    }
    $('edit').onsubmit=e=>{e.preventDefault();save(adding?'POST':'PUT')};
    if($('delete'))$('delete').onclick=()=>save('DELETE');
  }
  $('browse').onclick=()=>editScreen();
  $('add').onclick=()=>{message('');render(null)};
  $('logout').onclick=async()=>{
   try{await api('admin/logout',requestBody('POST',{}));account=null;dialog.close();$('auth').innerHTML=icon('lock')+'Admin';notify('Signed out.')}
   catch(e){if(e.message.includes('Sign in'))loginScreen();message(e.message)}
  };
  render(records.find(r=>r.observation_id===id)||records[0]);message(notice);
 }catch(err){if(err.message.includes('Sign in'))loginScreen();message(err.message)}
}
function requestBody(method,data){
 return {method,headers:{'Content-Type':'application/json','X-CSRF-Token':account?.csrf||''},body:JSON.stringify(data)};
}
function loginScreen(){
 account=null;$('auth').innerHTML=icon('lock')+'Admin';
 $('editor').innerHTML='<p>Manage simulated observations at existing sites.</p><form id="login"><label for="username">Username</label><input id="username" autocomplete="username" required><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required><button class="action">Sign in</button></form>';
 $('login').onsubmit=async e=>{
   e.preventDefault();e.submitter.disabled=true;
   try{
     account=await api('admin/login',requestBody('POST',{username:$('username').value,password:$('password').value}));
     $('auth').innerHTML=icon('lock')+'Editor';editScreen();
   }catch(err){message(err.message);e.submitter.disabled=false}
 };
}
$('dismiss').onclick=()=>dialog.close();
$('auth').onclick=()=>{message('');account?editScreen():loginScreen();dialog.showModal()};
dialog.addEventListener('close',()=>{$('editor').replaceChildren()});
start();
