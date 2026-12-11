"""Builds views/app.html from the single-file prototype (prototype/index.html).
Run: python3 tools/port.py   — replaces the prototype's in-page storage with the server API."""
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
s = (root / 'prototype' / 'index.html').read_text()

def rep(old, new, n=1):
    global s
    c = s.count(old)
    if c != n:
        sys.exit(f'port.py: expected {n} of {old[:90]!r}, found {c}')
    s = s.replace(old, new)

# state comes from the server
s = re.sub(r'(<script type="application/json" id="state" data-app="">).*?(</script>)', r'\1/*__STATE__*/{}\2', s, count=1, flags=re.S)
s = re.sub(r'(<style>artifact-sync,artifact-local\{display:contents\}</style>)+', '', s)
rep('<script data-app="">', '<script>window.JZ=/*__BOOT__*/{};</script>\n<script data-app="">')
rep("let S;try{S=JSON.parse(document.getElementById('state').textContent)}catch(e){S={ym:\"\",people:[],nextId:1}}",
    "let S;try{S=JSON.parse(document.getElementById('state').textContent)}catch(e){S={ym:\"\",people:[],nextId:1}}\nconst SRV_PLAN=S.plan;")

# saving goes to the server
a = s.index('async function save(){'); b = s.index('function num(v){', a)
s = s[:a] + r'''async function save(){
  status('Saving…');
  const body={version:JZ.version,data:Object.assign({},S,{plan:undefined})};
  try{
    const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json','X-CSRF':JZ.csrf},body:JSON.stringify(body),credentials:'same-origin'});
    if(r.status===401){status('Logged out — sending you to the login page');setTimeout(()=>location.href='/login',1200);return}
    if(r.status===409){status('Changed on another device — reloading…');setTimeout(()=>location.reload(),1200);return}
    const j=await r.json().catch(()=>({}));
    if(!r.ok){status(j.error||'Could not save — retrying');saveT=setTimeout(save,10000);return}
    JZ.version=j.version;status('Saved');
  }catch(e){status('Offline — will retry');saveT=setTimeout(save,10000)}
}
window.addEventListener('beforeunload',e=>{if(/Unsaved|Saving|retry/.test($('status').textContent)){e.preventDefault();e.returnValue=''}});
async function api(path,method='GET',body){
  const r=await fetch(path,{method,headers:{'Content-Type':'application/json','X-CSRF':JZ.csrf},body:body?JSON.stringify(body):undefined,credentials:'same-origin'});
  if(r.status===401){location.href='/login';throw new Error('Logged out')}
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Something went wrong');return j;
}
''' + s[b:]

# no Claude runtime: browser downloads, signed-in user from the server
a = s.index('try{if(window.claude&&claude.use){'); b = s.index('}}catch(e){}', a) + len('}}catch(e){}')
s = s[:a] + r'''dl={save:({filename,data})=>{const u=URL.createObjectURL(new Blob([data],{type:/\.ics$/.test(filename)?'text/calendar':'text/plain'}));const x=document.createElement('a');x.href=u;x.download=filename;document.body.appendChild(x);x.click();setTimeout(()=>{URL.revokeObjectURL(u);x.remove()},500);return Promise.resolve()}};
{const b=$('dlBtn');if(b)b.hidden=false}
me.uid=JZ.me.id;(JZ.members||[]).forEach(m=>{nameCache[m.id]=m.name});renderWho();
if(JZ.me.mustChange&&location.hash!=='#account'){location.hash='#account'}
status('Saved');''' + s[b:]
rep("async function resolveNames(ids){if(!userNS)return;", "async function resolveNames(ids){return;")
rep("try{localStorage.setItem('home-finance',JSON.stringify(S))}catch(e){}", "") if "try{localStorage.setItem('home-finance',JSON.stringify(S))}catch(e){}" in s else None

# plans come from the server; checkout asks the server for payment instructions
rep("function curTier(){const pl=S.plan;if(pl.tier==='trial')return today()<=pl.trialEnds?'pro':'start';return pl.tier}",
    "function curTier(){return (SRV_PLAN&&SRV_PLAN.effective)||'start'}")
rep("S.projects=S.projects||[];S.plan=S.plan||", "S.projects=S.projects||[];S.plan=SRV_PLAN||")
a = s.index('function checkoutCard(){'); b = s.index('function planAct(', a)
s = s[:a] + r'''let payInfo=null;
function checkoutCard(){const p=planOf(checkout),bill=S.plan.billing||'monthly',amt=priceOf(p,bill);
  if(JZ.me.role!=='owner')return `<div class="card" id="checkout"><div class="card-b"><div class="warn">Only the account owner can change the plan.</div></div></div>`;
  if(payInfo)return `<div class="card" id="checkout"><div class="card-h"><h2>Payment instructions · ${p.name}</h2><b class="num">${T(payInfo.amount*100)}</b></div><div class="card-b">
   <p style="margin-top:0;font-size:16px">${esc(payInfo.instructions)}</p><p class="hint">Your reference is <b>${esc(payInfo.reference)}</b>. Keep the confirmation message from your bank or mobile money.</p>
   <button type="button" class="btn" data-act="planClose">Done</button></div></div>`;
  return `<div class="card" id="checkout"><div class="card-h"><h2>Checkout · ${p.name} (${bill==='annual'?'yearly':'monthly'})</h2><b class="num">${T(amt*100)}</b></div><div class="card-b">
   <form class="fields" data-form="plan:pay"><label ${lbl}>Pay with<select class="f" name="m">${(JZ.methods||[]).map(m=>`<option>${esc(m)}</option>`).join('')}</select></label>
   <button class="btn pri" style="align-self:end">Get payment details for ${T(amt*100)}</button><button type="button" class="btn" style="align-self:end" data-act="planClose">Cancel</button></form>
   <p class="hint">You'll get the account to pay into and your reference. ${p.name} starts as soon as the payment is confirmed.</p></div></div>`;
}
''' + s[b:]
rep("if(act==='planClose'){checkout=null;render();return true}", "if(act==='planClose'){checkout=null;payInfo=null;render();return true}")
rep("rmArm='';const old=planOf(S.plan.tier).name;S.plan.tier='start';S.plan.renews='';logAct(`Subscription cancelled (was ${old}); now on Starter`);render();queueSave();return true}",
    "rmArm='';api('/api/plan/cancel','POST').then(()=>{logAct('Subscription cancelled');queueSave();setTimeout(()=>location.reload(),800)}).catch(e=>alertBox(e.message));return true}")
a = s.index('function planPay(f){'); b = s.index('\n', s.index('render();queueSave();return true}', a)) + 1
s = s[:a] + r'''function planPay(f){if(f.dataset.form!=='plan:pay')return false;const fd=new FormData(f),p=planOf(checkout),bill=S.plan.billing||'monthly';
  const btn=f.querySelector('button.pri');if(btn){btn.disabled=true;btn.textContent='Please wait…'}
  api('/api/plan/request','POST',{tier:p.id,billing:bill,method:String(fd.get('m'))}).then(j=>{payInfo=j;logAct(`Requested ${p.name} (${bill}) — reference ${j.reference}`);queueSave();
    S.plan.history=[{date:today(),tier:p.id,billing:bill,amt:j.amount,method:String(fd.get('m')),ref:j.reference,status:'pending'}].concat((S.plan.history||[]).map(h=>h.status==='pending'?Object.assign({},h,{status:'rejected'}):h));render()})
   .catch(e=>{alertBox(e.message);if(btn){btn.disabled=false}});return true}
function alertBox(m){const u=$('undo');$('undoTxt').textContent=m;u.style.display='flex';clearTimeout(undoT);undoT=setTimeout(()=>{u.style.display='none'},7000)}
''' + s[b:]
# billing history: status column; newest first already from server
rep("<table class=\"atab\"><thead><tr><th>Date</th><th>Plan</th><th>Paid with</th><th class=\"n\">Amount</th></tr></thead><tbody>${S.plan.history.slice().reverse().map(h=>`<tr><td>${esc(h.date)}</td><td>${esc(planOf(h.tier).name)} (${h.billing==='annual'?'yearly':'monthly'})</td><td>${esc(h.method)}</td><td class=\"n\">${T(h.amt*100)}</td></tr>`).join('')}",
    "<table class=\"atab\"><thead><tr><th>Date</th><th>Plan</th><th>Method</th><th>Reference</th><th>Status</th><th class=\"n\">Amount</th></tr></thead><tbody>${S.plan.history.map(h=>`<tr><td>${esc(h.date)}</td><td>${esc(planOf(h.tier).name)} (${h.billing==='annual'?'yearly':'monthly'})</td><td>${esc(h.method)}</td><td>${esc(h.ref||'')}</td><td><span class=\"tag ${h.status==='paid'?'g':h.status==='rejected'?'m':''}\">${h.status==='paid'?'Paid':h.status==='rejected'?'Cancelled':'Waiting for payment'}</span></td><td class=\"n\">${T(h.amt*100)}</td></tr>`).join('')}")
rep("<p><b>How do I pay?</b> Orange Money, MyZaka, Smega, debit or credit card, or bank transfer.</p>",
    "<p><b>How do I pay?</b> Choose a plan and a payment method (Orange Money, MyZaka, Smega, card or bank transfer). You'll get the details to pay into and a reference; the plan starts once the payment is confirmed.</p>")
rep("<p><b>Is there a free trial?</b> Yes. Every new account gets ${TRIAL_DAYS} days of Pro free.", "<p><b>Is there a free trial?</b> Yes. Every new account gets ${TRIAL_DAYS} days of Pro free.")

# account page
ACCOUNT = r'''
// ---------- account ----------
let acctMembers=null,acctMsg='';
function vAccount(){
  if(acctMembers===null){acctMembers=[];api('/api/members').then(j=>{acctMembers=j;if(route().v==='account')render()}).catch(()=>{})}
  const M=acctMembers.members||[],lim=acctMembers.limit||1,owner=JZ.me.role==='owner';
  return head('Tools','Account','Your login, the people who can sign in to this household, and your data.')
  +(JZ.me.mustChange?'<div class="warn">You signed in with a temporary password. Please choose your own password below.</div>':'')
  +(acctMsg?`<div class="warn" role="status">${esc(acctMsg)}</div>`:'')
  +`<div class="grid2"><div style="display:grid;gap:16px">
   <div class="card"><div class="card-h"><h2>Your login</h2></div><div class="card-b"><p style="margin-top:0"><b>${esc(JZ.me.name)}</b><br><span style="color:var(--muted)">${esc(JZ.me.email)}</span></p>
    <form class="fields" data-form="acct:pw"><label ${lbl}>Current password<input class="f" type="password" name="c" autocomplete="current-password" required></label><label ${lbl}>New password (8+ characters)<input class="f" type="password" name="n" autocomplete="new-password" minlength="8" required></label><button class="btn pri" style="align-self:end">Change password</button></form>
    <div style="margin-top:14px"><button type="button" class="btn" data-act="logout">Log out</button></div></div></div>
   <div class="card"><div class="card-h"><h2>Your data</h2></div><div class="card-b"><p style="margin-top:0">Download a full copy of your budget at any time.</p><a class="btn" href="/api/export" style="display:inline-flex;align-items:center;text-decoration:none;color:var(--ink)">Download backup (.json)</a>
    ${owner?`<form class="fields" data-form="acct:del" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)"><label ${lbl}>Delete this household and all its data — type your password to confirm<input class="f" type="password" name="p" autocomplete="current-password" required></label><button class="btn" style="align-self:end;color:var(--bad);border-color:var(--bad)">Delete permanently</button></form>`:''}</div></div></div>
   <div class="card"><div class="card-h"><h2>People who can sign in</h2><span class="tag">${M.length} of ${lim}</span></div><div class="card-b">
    ${M.map(m=>`<div class="row"><div class="nm"><b style="padding-left:0">${esc(m.name)}</b><span class="nt" style="padding-left:0">${esc(m.email)} · ${m.role==='owner'?'owner':'member'}</span></div><span class="hint" style="margin:0;text-align:right">${m.last_login?'last in '+esc(String(m.last_login).slice(0,10)):'never signed in'}</span>${owner&&m.role!=='owner'?`<button class="x" data-act="rmMember" data-id="${m.id}" aria-label="Remove ${esc(m.name)}" title="Remove">×</button>`:'<span></span>'}</div>`).join('')||'<div class="empty">Loading…</div>'}
    ${owner?(M.length<lim?`<form class="fields" data-form="acct:add" style="margin-top:12px"><label ${lbl}>Name<input class="f" name="n" required></label><label ${lbl}>Email<input class="f" type="email" name="e" required></label><label ${lbl}>Temporary password<input class="f" name="p" minlength="8" required></label><button class="btn pri" style="align-self:end">Add login</button></form><p class="hint">Give them the email and temporary password. They'll be asked to choose their own password the first time they sign in.</p>`:`<p class="hint">Your plan allows ${lim} login${lim===1?'':'s'}. <a href="#plans">Upgrade</a> to add more.</p>`):'<p class="hint">Only the account owner can add or remove logins.</p>'}
   </div></div></div>`;
}
function acctSubmit(f){const k=f.dataset.form;if(!k.startsWith('acct:'))return false;const fd=new FormData(f),g=n=>String(fd.get(n)||'');
  const done=m=>{acctMsg=m;acctMembers=null;render()},fail=e=>{acctMsg=e.message;render()};
  if(k==='acct:pw')api('/api/password','POST',{current:g('c'),password:g('n')}).then(()=>{JZ.me.mustChange=false;done('Password changed.')}).catch(fail);
  if(k==='acct:add')api('/api/members','POST',{name:g('n'),email:g('e'),password:g('p')}).then(()=>done('Login added.')).catch(fail);
  if(k==='acct:del')api('/api/account','DELETE',{password:g('p')}).then(j=>{location.href=j.next||'/'}).catch(fail);
  return true}
function acctClick(e){const b=e.target.closest('[data-act]');if(!b)return false;
  if(b.dataset.act==='logout'){api('/api/logout','POST').then(j=>location.href=j.next).catch(()=>location.href='/login');return true}
  if(b.dataset.act==='rmMember'){api('/api/members/'+encodeURIComponent(b.dataset.id),'DELETE').then(()=>{acctMsg='Login removed.';acctMembers=null;render()}).catch(e=>{acctMsg=e.message;render()});return true}
  return false}
'''
rep("\nfunction vExport(){", ACCOUNT + "\nfunction vExport(){")
rep("if(h==='log'||h==='manual'||h==='setup'||h==='plans'||PV.includes(h))return{v:h};", "if(h==='log'||h==='manual'||h==='setup'||h==='plans'||h==='account'||PV.includes(h))return{v:h};")
rep("r.v==='plans'?vPlans():", "r.v==='plans'?vPlans():r.v==='account'?vAccount():")
rep(":r.v==='plans'?'Plans and billing'", ":r.v==='plans'?'Plans and billing':r.v==='account'?'Account'")
rep("items:a('plans','Plans and billing','',r.v==='plans')+", "items:a('account','Account','',r.v==='account')+a('plans','Plans and billing','',r.v==='plans')+")
rep("on:['plans','setup',", "on:['account','plans','setup',")
rep("(['plans','setup',", "(['account','plans','setup',")
rep("  if(planPay(f))return;", "  if(acctSubmit(f))return;\n  if(planPay(f))return;")
rep("  if(planAct(act,id))return true;", "  if(acctClick(e))return true;\n  if(planAct(act,id))return true;")
rep('<div>Left this month <b id="tbLeft"', '<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><span>Left this month <b id="tbLeft"')
rep('class="num"></b></div></div>', 'class="num"></b></span><a href="#account" style="color:var(--ink);font-weight:600">Account</a></div></div>')

# manual: sharing section
a = s.index("['sharing','Sharing and access',`"); b = s.index("`],", a) + 3
s = s[:a] + "['sharing','Logins and access',`<p>Each person signs in with their own email and password. The account owner adds logins under <b>Tools → Account</b> (Starter allows 1 login, Family 4 and Pro 10). New people get a temporary password and choose their own the first time they sign in.</p><p>Everyone in the household sees and edits the same budget. Changes save automatically. If two people save at the same moment, the second person's page reloads with the latest figures — just make the change again.</p><p>To keep a copy of everything, use <b>Download backup</b> on the Account page.</p>`]," + s[b:]
rep("<p>Changes save automatically about a second after you stop typing. The status under the budget month shows <i>Unsaved changes…</i>, <i>Saving…</i> and then <i>Saved</i>.</p>",
    "<p>Changes save to your account automatically about a second after you stop typing. The status under the budget month shows <i>Unsaved changes…</i>, <i>Saving…</i> and then <i>Saved</i>. Don't close the page while it says <i>Saving…</i>.</p>")
rep("<p><b>Changes did not save:</b> look at the status under the budget month. \"View only\" means the account needs Editor access.</p>",
    "<p><b>Changes did not save:</b> look at the status under the budget month. \"Offline\" means the internet connection dropped; the app retries by itself. \"Logged out\" means you need to sign in again.</p>")
rep("const HELPMAP={", "const HELPMAP={account:['sharing'],")

out = root / 'views' / 'app.html'
out.write_text(s)
print('wrote', out, len(s))
