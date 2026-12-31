import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read,existsSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {webcrypto} from 'node:crypto'
import pg from 'pg'
import {JSDOM} from '/dom/node_modules/jsdom/lib/api.js'
import {issuers} from './issuer.mjs'
import edge from './edge.mjs'
import previous from './previous.mjs'

const origin='https://moony01.com', api='/auth/face-results', k='kpopface', s='sanggyeonrye-test'
const op=await issuers()
const database={url:'https://db.invalid',key:'0'.repeat(43),anon:'anon'}
const db=new pg.Client({host:'127.0.0.1',user:'postgres',database:'postgres'})
await db.connect()
const transport=globalThis.fetch
globalThis.fetch=(url,opts)=>{
  if(!String(url).startsWith(database.url+'/rest/v1/rpc/'))return op.transport(url,opts)
  const method=url.split('/').at(-1)
  assert.ok(['moony90_home','moony121_face','moony95_sgt'].includes(method))
  assert.equal(opts.redirect,'manual')
  return transport('http://127.0.0.1:3000/rpc/'+method,opts)
}
const windows=[], requests=new Map()
let violations=0
const inspect=value=>{
  if(/data:image|blob:|synthetic-photo|fixture\.png|base64,|image\/(jpeg|png)/i.test(value)) violations++
}
after(async()=>{
  windows.forEach(w=>w.close())
  const columns=await db.query("select column_name from information_schema.columns where table_schema='home89' and table_name='face_results' order by ordinal_position")
  const rows=await db.query('select result_type,display_name,saved_at from home89.face_results')
  await db.end()
  assert.deepEqual(columns.rows.map(row=>row.column_name),['uid','test_id','completion_id','result_type','display_name','saved_at'])
  assert.ok(rows.rowCount>0)
  inspect(JSON.stringify(rows.rows))
  assert.equal(violations,0)
  assert.equal(op.unexpected(),0)
  console.log('EVIDENCE browser request body fields and counts',JSON.stringify(Object.fromEntries(requests)))
  console.log('EVIDENCE photo markers=0 unexpected external requests=0 result columns='+columns.rows.map(row=>row.column_name).join(','))
})
function browser(){
  const jar=new Map()
  const req=async(path,body,headers={},handler=edge)=>{
    const r=await handler.fetch(new Request(origin+path,{
      method:body?'POST':'GET',headers:{cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),
      origin,'Content-Type':'application/json',accept:'text/html',...headers},body:body?JSON.stringify(body):undefined
    }),{HOME90:JSON.stringify({database,clients:op.clients})})
    for(const item of r.headers.getSetCookie()){
      const [key,v]=item.split(';')[0].split('=')
      if(v)jar.set(key,v);else jar.delete(key)
    }
    return r
  }
  const follow=async(sub,fault)=>{
    const start=await req('/auth/oauth/start')
    assert.equal(start.status,303)
    const r=await req(op.callback(new URL(start.headers.get('location')),sub,fault))
    return r.headers.get('location')
  }
  const auth=async()=>({'X-Moony-Session':(await req('/auth/session')).headers.get('x-moony-session')})
  const login=async(sub='101',app='home',lang='ko',provider='google')=>{
    const start=await req('/auth/login',{app,lang,provider})
    assert.equal(start.status,200)
    const {attempt}=await start.json()
    const path=await follow(sub)
    const headers=await auth()
    if(path==='/auth/profile/setup'){
      assert.equal((await req('/auth/profile',{attempt,revision:0,nickname:'신규 회원'},headers)).status,200)
    }else assert.ok(path.startsWith(app==='home'?'/':'/'+app+'/'))
    return {headers,attempt,path}
  }
  const list=async()=> (await req(api,null,await auth())).json()
  return {req,login,auth,list,follow}
}
const source=name=>read(new URL(name,import.meta.url),'utf8')
// Read-only excerpts of the rendered controls, without the surrounding
// account form, upload fields, scripts, navigable links or network access.
function snapshot(name,css,...elements){
  const body=elements.map(el=>{
    const node=el.cloneNode(true)
    for(const item of [node,...node.querySelectorAll('*')]){
      assert.ok(['SECTION','P','ARTICLE','DIV','H2','H3','TIME','A','BUTTON','SPAN','STRONG'].includes(item.tagName))
      for(const attr of item.getAttributeNames())if(!/^(aria-|class$|id$|lang$|role$|hidden$|disabled$|type$|data-delete$|datetime$)/.test(attr)) item.removeAttribute(attr)
    }
    return node.outerHTML
  }).join('\n')
  assert.ok(!/data:image|synthetic-photo|blob:|<script|<\/style/i.test(css+body))
  writeFileSync('/observations/'+name+'.html',`<!doctype html><html lang="ko"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${name}</title><style>body{font-family:system-ui;max-width:38rem;margin:3rem auto;padding:0 16px}${css}</style>
<main inert>${body}</main></html>\n`,{flag:'wx'})
}
function page(b,path='/kpopface/',prior,html='',shared=true){
  const w=new JSDOM(html,{url:origin+path,runScripts:'outside-only',pretendToBeVisual:true}).window
  windows.push(w)
  if(prior)for(const key of Object.keys(prior.sessionStorage))w.sessionStorage.setItem(key,prior.sessionStorage.getItem(key))
  Object.defineProperty(w,'crypto',{value:webcrypto})
  Object.assign(w,{TextEncoder,TextDecoder,AbortSignal:w.AbortSignal,move:url=>{w.target=url;(w.moves??=[]).push(url)}})
  w.AbortSignal.timeout=AbortSignal.timeout
  w.performance.getEntriesByType=()=>[{type:'navigate'}]
  w.document.hasFocus=()=>true
  w.scrollBy=w.scrollTo=()=>{}
  w.fetch=async(url,opts)=>{
    inspect(JSON.stringify([url,opts.headers,opts.body]))
    if([api,api+'/delete','/auth/login','/auth/session'].includes(url)){
      const fields=Object.keys(JSON.parse(opts.body||'{}')).sort().join(',')
      const key=(opts.body?'POST ':'GET ')+url+' ['+fields+']'
      requests.set(key,(requests.get(key)||0)+1)
      if(url==='/auth/login' && fields!=='app,lang,provider' ||
         url===api && opts.body && fields!=='completionId,displayName,resultType,testId' ||
         url===api+'/delete' && fields!=='completionId,testId') violations++
    }
    if (url==='/auth/login') assert.deepEqual(Object.keys(JSON.parse(opts.body)).sort(),['app','lang','provider'])
    if (url===api && opts.body)
      assert.deepEqual(Object.keys(JSON.parse(opts.body)).sort(),['completionId','displayName','resultType','testId'])
    assert.equal(opts.cache,'no-store')
    assert.equal(opts.credentials,'same-origin')
    assert.equal(opts.redirect,'error')
    return b.req(url,opts.body?JSON.parse(opts.body):null,opts.headers)
  }
  w.run=code=>w.eval(code.replaceAll(/location\.(assign|replace)\(/g,'move('))
  if(shared)w.run(source('moony-face-results.js'))
  return w
}
const data=(client,id=k)=>({testId:id,resultType:id===k?'sm':'freepass',
  displayName:id===k?'SM얼굴상':'프리패스상',completionId:client.createCompletionId()})
const latest=client=>({...data(client),resultType:'yg',displayName:'YG얼굴상'})
const waitFor=async fn=>{for(let i=0;i<150;i++){if(fn())return;await delay(10)}assert.fail('timeout')}
const change=(w,fn)=>{const fetch=w.fetch;w.fetch=(url,o)=>fn(url,o,()=>fetch(url,o));return ()=>{w.fetch=fetch}}
const error=()=>Response.json({error:'unavailable'},{status:503})
const tab=w=>JSON.stringify(w.sessionStorage)
async function picker(b,w,result){
  await w.MoonyFaceResults.login(result)
  assert.match(w.target,/^\/login\/\?v=face161#[-a-f0-9]+$/)
  const login=page(b,w.target,w,(await (await b.req('/auth/sign-in')).text()))
  login.run(source('moony-auth.js'))
  return login
}
async function go(login,provider='google'){
  login.document.getElementById(provider).click()
  await waitFor(()=>login.target==='/auth/oauth/start')
}
test('01 guest and anonymous RPC denied, method and identity boundaries',async()=>{
  const b=browser()
  assert.equal((await b.req(api)).status,403)
  const {headers}=await b.login()
  const result=data(page(b).MoonyFaceResults)
  for(const changes of [{uid:'other'},{photo:'blob:synthetic'},{file:{}},{scores:[1]},
    {savedAt:'2026-12-29'},{displayName:'https://example.invalid/a'},{testId:s},
    {testId:'unknown'},{resultType:'jyp'},{completionId:'bad'}]){
    assert.equal((await b.req(api,{...result,...changes},headers)).status,400)
  }
  assert.equal((await b.req(api,null,{...headers,origin:'https://example.invalid'})).status,403)
  assert.equal((await b.req(api,result,{...headers,origin:'https://example.invalid'})).status,403)
  assert.equal((await b.req(api,result,{})).status,403)
  assert.equal((await b.req(api+'?uid=other',null,headers)).status,400)
  assert.equal((await transport('http://127.0.0.1:3000/rpc/moony121_face',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({operation:'list',p_sid:'bad',p_version:'bad',p_input:{},p_return:null})
  })).status,401)
  const perms=await db.query(`select not has_table_privilege(r,'home89.face_results','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege(r,'home89.face_receipts','SELECT,INSERT,UPDATE,DELETE')
    and (r='anon')=has_function_privilege(r,'public.moony121_face(text,text,text,jsonb,text)','EXECUTE') ok
    from unnest(array['anon','authenticated','service_role']) r`)
  assert.equal(perms.rows.filter(x=>x.ok).length,3)
  assert.deepEqual(await b.list(),{results:[]})
})
test('02 duplicate and late retries, canonical server dates, other test and legacy profile preserved',async()=>{
  const b=browser(), {headers}=await b.login()
  const client=page(b).MoonyFaceResults
  const first=data(client), other=data(client,s), last=latest(client)
  const send=async item=>(await b.req(api,item,headers)).json()
  const [a,c]=await Promise.all([send(first),send(first)])
  assert.equal(a.status,'saved')
  assert.ok(Number.isFinite(Date.parse(a.savedAt)))
  assert.deepEqual(a,c)
  assert.equal((await b.req(api,{...last,completionId:first.completionId},headers)).status,400)
  const d=await send(other), e=await send(last)
  assert.equal((await send(first)).status,'stale')
  assert.deepEqual(await send(last),e)
  const r=await b.req(api,null,headers)
  assert.match(r.headers.get('cache-control'),/no-store/)
  assert.deepEqual(await r.json(),{results:[{...last,savedAt:e.savedAt},{...other,savedAt:d.savedAt}]})
  const profile=await (await b.req('/auth/profile/open',{},headers)).json()
  assert.equal(profile.nickname,'기존 회원')
  assert.equal(profile.revision,4)
  assert.equal((await db.query('select count(*) from moony84_private.profiles where revision=4')).rows[0].count,'1')
  const second=browser();await second.login('102')
  assert.deepEqual(await second.list(),{results:[]})
  assert.equal((await second.req(api,first,headers)).status,403)
})
test('03 rollback during storage and lost response, same completion on reload, no plaintext member cache',async()=>{
  const b=browser();await b.login('103')
  const w=page(b), client=w.MoonyFaceResults, x=data(client)
  await db.query(`create function fail_test() returns trigger language plpgsql as $$ begin raise exception 'test';end $$;
    create trigger qa_fail after insert or update on home89.face_results for each row execute function fail_test()`)
  try{assert.equal((await client.save(x)).status,'failed')}
  finally{await db.query('drop trigger qa_fail on home89.face_results')}
  assert.deepEqual(await b.list(),{results:[]})
  assert.equal((await db.query('select from home89.face_receipts where completion_id=$1',[x.completionId])).rowCount,0)
  assert.ok(!tab(w).includes(x.displayName))
  const restore=change(w,async(url,o,next)=>{const reply=await next();if(url===api&&o.body)throw Error();return reply})
  assert.equal((await client.save(x)).status,'failed')
  restore()
  const saved=(await b.list()).results[0]
  const reloaded=page(b,'/kpopface/',w)
  const result=await reloaded.MoonyFaceResults.resume(k)
  assert.equal(result.origin,'auto')
  assert.equal(result.status,'saved')
  assert.equal(result.result.completionId,x.completionId)
  assert.equal(result.savedAt,saved.savedAt)
  assert.equal(await reloaded.MoonyFaceResults.resume(k),null)
  assert.ok(!tab(reloaded).includes(x.completionId))
})
test('04 late discarded request cannot replace a newer recovery or trigger account clear',async()=>{
  const b=browser();await b.login('104')
  const w=page(b), c=w.MoonyFaceResults, a=data(c), next=latest(c)
  let cleared=0, release
  c.onClear(()=>cleared++)
  const restore=change(w,(url,o,send)=>url===api&&o.body?new Promise(resolve=>{release=()=>resolve(error())}):send())
  const old=c.save(a)
  await waitFor(()=>release)
  const finishOld=release
  c.discard(s,a.completionId)
  c.discard(k,next.completionId)
  assert.ok(tab(w).includes(a.completionId))
  c.discard(k,a.completionId);c.discard(k,a.completionId)
  assert.equal(await page(b,'/kpopface/',w).MoonyFaceResults.resume(k),null)
  restore()
  change(w,(url,o,send)=>url===api&&o.body?error():send())
  assert.equal((await c.save(next)).status,'failed')
  finishOld();await old
  c.discard(k,a.completionId)
  assert.equal(cleared,0)
  const resumed=await page(b,'/kpopface/',w).MoonyFaceResults.resume(k)
  assert.equal(resumed.result.completionId,next.completionId)
  assert.equal(resumed.origin,'auto')
})
test('05 invalidation, member change and stale tabs never disclose or replay previous results',async()=>{
  const b=browser(), {headers}=await b.login('105')
  const w=page(b), c=w.MoonyFaceResults, x=data(c)
  let cleared=0
  c.onClear(()=>cleared++)
  const restore=change(w,(url,o,send)=>url===api&&o.body?error():send())
  assert.equal((await c.save(x)).status,'failed')
  restore()
  const copied=page(b,'/kpopface/',w)
  await b.req('/auth/logout',{},headers);await b.login('106')
  const result=await copied.MoonyFaceResults.resume(k)
  assert.equal(result.status,'changed')
  assert.ok(!result.result)
  assert.equal((await c.save(x)).status,'changed')
  assert.ok(cleared>0)
  assert.ok(!tab(w).includes(x.completionId)&&!tab(copied).includes(x.completionId))
  assert.deepEqual(await b.list(),{results:[]})
  assert.equal((await c.save(x)).status,'changed')
})
test('06 picker and provider cancellation restore the guest result only, one tab and no storage on discard',async()=>{
  const b=browser(), w=page(b), c=w.MoonyFaceResults, x=data(c)
  assert.equal((await c.save(x)).status,'guest')
  assert.equal(await c.resume(k),null)
  const login=await picker(b,w,x)
  login.document.getElementById('cancel').click()
  assert.equal(login.target,'/kpopface/')
  const back=page(b,login.target,login)
  const restored=await back.MoonyFaceResults.resume(k)
  assert.equal(restored.status,'cancelled')
  assert.equal(restored.origin,'login')
  assert.equal(restored.result.completionId,x.completionId)
  assert.equal(await back.MoonyFaceResults.resume(k),null)
  const retry=await picker(b,back,restored.result)
  await go(retry)
  const route=await b.follow('107','cancel')
  assert.equal(route,'/kpopface/')
  assert.equal((await page(b,route,retry).MoonyFaceResults.resume(k)).status,'cancelled')
  assert.equal((await b.req(api)).status,403)
  c.discard(k,x.completionId)
  assert.ok(!tab(w).includes(x.completionId))
})
test('07 login handoff, lost write response, one saved result, distinct comment flow',async()=>{
  const b=browser(), w=page(b,'/sanggyeonrye-test/ja/'), c=w.MoonyFaceResults
  const x={...data(c,s),displayName:'フリーパス相'}
  const login=await picker(b,w,x)
  await go(login)
  const route=await b.follow('101')
  assert.equal(route,'/sanggyeonrye-test/ja/')
  const back=page(b,route,login)
  back.run(await (await b.req('/auth/sgt.js')).text())
  change(back,async(url,o,next)=>{const r=await next();if(url===api&&o.body)throw Error();return r})
  const failed=await back.MoonyFaceResults.resume(s)
  assert.equal(failed.origin,'login')
  assert.equal(failed.status,'failed')
  const saved=(await b.list()).results.find(row=>row.testId===s)
  const retry=await page(b,route,back).MoonyFaceResults.resume(s)
  assert.equal(retry.status,'saved')
  assert.equal(retry.origin,'login')
  assert.equal(retry.savedAt,saved.savedAt)
  assert.equal(retry.result.completionId,x.completionId)
  const other=browser(),{attempt,headers}=await other.login('101',s,'ja')
  const claim=async()=> (await (await other.req('/auth/login-return',{app:s,lang:'ja',attempt},headers)).json()).loginCompleted
  assert.equal(await claim(),true);assert.equal(await claim(),false)
})
test('08 account switch between issuer and return denies automatic save and result display',async()=>{
  const b=browser(), w=page(b), x=data(w.MoonyFaceResults)
  const login=await picker(b,w,x)
  await go(login)
  const path=await b.follow('101')
  await b.req('/auth/logout',{},await b.auth())
  await b.login('108')
  const r=await page(b,path,login).MoonyFaceResults.resume(k)
  assert.equal(r.status,'changed')
  assert.ok(!r.result)
  assert.deepEqual(await b.list(),{results:[]})
})
test('09 network outage is retryable, guest cannot inject fields or a foreign return destination',async()=>{
  const b=browser(), w=page(b), c=w.MoonyFaceResults, x=data(c)
  const restore=change(w,()=>error())
  assert.equal((await c.save(x)).status,'failed')
  restore()
  assert.equal((await c.save(x)).status,'guest')
  assert.equal((await c.login({...x,photo:'blob:synthetic'})).status,'invalid')
  assert.ok(!tab(w).includes('blob:'))
  const evil=page(b,'/kpopface/bad/')
  assert.equal((await evil.MoonyFaceResults.login(x)).status,'invalid')
  assert.equal((await b.req('/auth/login',{app:'face-kpopface',provider:'google',lang:'//bad'})).status,400)
})
async function profile(b,path='/auth/profile#test-results',previous){
  const html=await b.req(path.split('#')[0])
  assert.equal(html.status,200)
  const w=page(b,path,previous,await html.text())
  const script=w.document.querySelector('script[src*="profile.js"]').getAttribute('src')
  w.run((await (await b.req(script)).text()).replace('export function','function'))
  const root=w.document.querySelector('[data-moony-editor]').shadowRoot
  await waitFor(()=>!root.querySelector('#save').hidden)
  return {w,root}
}
test('10 profile opens latest/empty/date, navigation and deletion, logout clears displayed data',async()=>{
  const b=browser(),{headers}=await b.login('110')
  const item=data(page(b).MoonyFaceResults)
  await b.req(api,item,headers)
  const {w,root}=await profile(b)
  const section=root.querySelector('#test-results')
  await waitFor(()=>section.textContent.includes('SM얼굴상'))
  assert.equal(root.querySelector('input').value,'신규 회원')
  assert.ok(section.querySelector('time').dateTime)
  assert.ok(section.textContent.includes('아직 결과가 없어요'))
  assert.ok(section.querySelector('a[href="/sanggyeonrye-test/"]'))
  assert.ok(section.contains(root.activeElement))
  w.confirm=()=>false
  section.querySelector('[data-delete]').click()
  assert.equal((await b.list()).results.length,1)
  w.confirm=()=>true
  section.querySelector('[data-delete]').click()
  await waitFor(()=>!section.textContent.includes('SM얼굴상'))
  assert.deepEqual(await b.list(),{results:[]})
  assert.equal((await (await b.req(api,item,headers)).json()).status,'stale')
  await b.req(api,latest(page(b).MoonyFaceResults),headers)
  const second=await profile(b)
  await waitFor(()=>second.root.textContent.includes('YG얼굴상'))
  await b.req('/auth/logout',{},headers)
  second.w.dispatchEvent(new second.w.Event('moony:logout'))
  assert.ok(!second.root.textContent.includes('YG얼굴상'))
  assert.equal(second.root.querySelector('input').value,'')
  assert.equal((await b.req(api,item,headers)).status,403)
})
test('11 first-time nickname setup and explicit cancellation keep the correct fixed route',async()=>{
  for(const cancel of [true,false]){
    const b=browser(), w=page(b,'/kpopface/fr/'), x=data(w.MoonyFaceResults)
    const login=await picker(b,w,x)
    await go(login,'kakao')
    const route=await b.follow('111')
    assert.equal(route,'/auth/profile/setup')
    const {w:editor,root}=await profile(b,route,login)
    assert.ok(!root.textContent.includes(x.displayName))
    root.querySelector('input').value='new'
    root.querySelector(cancel?'#back':'#save').click()
    await waitFor(()=>editor.target)
    assert.equal(editor.target,'/kpopface/fr/')
    const resumed=await page(b,editor.target,editor).MoonyFaceResults.resume(k)
    assert.equal(resumed.status,cancel?'cancelled':'saved')
    if(!cancel)assert.equal((await b.list()).results[0].completionId,x.completionId)
  }
})
test('12 expired, disabled, foreign and racing session revocation denied by database and UI',async()=>{
  const b=browser(), {headers}=await b.login('112')
  const w=page(b), item=data(w.MoonyFaceResults)
  await b.req(api,item,headers)
  const {w:editor,root}=await profile(b)
  await waitFor(()=>root.textContent.includes('SM얼굴상'))
  await db.query("update home89.account set enabled=false where uid=(select uid from home89.identity where subject='112')")
  assert.equal((await b.req(api,null,headers)).status,403)
  editor.dispatchEvent(new editor.Event('focus'))
  await waitFor(()=>!root.textContent.includes('SM얼굴상'))
  await db.query("update home89.account set enabled=true where not enabled")
  await db.query("update home89.sessions set expires=now() where subject='112'")
  assert.equal((await b.req(api,item,headers)).status,403)
  const c=browser();await c.login('113')
  const old=page(c), save=old.MoonyFaceResults
  let release
  change(old,async(url,o,next)=>{
    const res=await next()
    if(url===api)await new Promise(resolve=>{release=resolve})
    return res
  })
  const pending=save.save(data(save))
  await waitFor(()=>release)
  await c.req('/auth/logout',{},await c.auth())
  old.dispatchEvent(new old.Event('moony:logout'))
  release()
  assert.equal((await pending).status,'changed')
  assert.ok(!tab(old).includes('completionId'))
})
test('13 BFCache guest tab accepts only its own explicit login and saves once',async()=>{
  const b=browser(), w=page(b), c=w.MoonyFaceResults, x=data(c)
  let cleared=0
  c.onClear(()=>cleared++)
  assert.equal((await c.save(x)).status,'guest')
  const login=await picker(b,w,x)
  w.dispatchEvent(new w.PageTransitionEvent('pagehide',{persisted:true}))
  await go(login)
  const route=await b.follow('110')
  assert.equal(route,'/kpopface/')
  w.sessionStorage.clear()
  for(const key of Object.keys(login.sessionStorage))w.sessionStorage.setItem(key,login.sessionStorage.getItem(key))
  w.dispatchEvent(new w.PageTransitionEvent('pageshow',{persisted:true}))
  w.dispatchEvent(new w.Event('focus'))
  const r=await c.resume(k)
  assert.equal(r?.status,'saved')
  assert.equal(r.origin,'login')
  assert.equal(cleared,0)
  assert.equal((await b.list()).results.length,1)
  assert.equal((await b.list()).results[0].completionId,x.completionId)
  assert.equal(await c.resume(k),null)
})
test('14 unknown first session then unrelated login cannot claim a completion, nor can a stale client retry',async()=>{
  const b=browser();await b.login('114')
  const w=page(b), c=w.MoonyFaceResults, x=data(c)
  let cleared=0, writes=0
  c.onClear(()=>cleared++)
  const restore=change(w,()=>error())
  assert.equal((await c.save(x)).status,'failed')
  restore()
  assert.equal((await b.list()).results.length,0)
  await b.req('/auth/logout',{},await b.auth());await b.login('115')
  change(w,(url,o,send)=>{if(url===api&&o.body)writes++;return send()})
  assert.equal((await c.save(x)).status,'changed')
  assert.ok(cleared>0)
  assert.equal((await b.list()).results.length,0)
  assert.equal(writes,0)
  assert.ok(!w.target&&!tab(w).includes(x.displayName))
})
test('15 confirmed member survives a session lookup outage and reload, new login cannot claim old receipt',async()=>{
  const b=browser();await b.login('116')
  const w=page(b), c=w.MoonyFaceResults
  assert.equal((await c.save(data(c))).status,'saved')
  const x=latest(c)
  const restore=change(w,()=>error())
  assert.equal((await c.save(x)).status,'failed')
  restore()
  const resumed=await page(b,'/kpopface/',w).MoonyFaceResults.resume(k)
  assert.equal(resumed?.status,'saved')
  assert.equal(resumed.origin,'auto')
  assert.equal(resumed.result.completionId,x.completionId)
  assert.equal((await b.list()).results.length,1)
  assert.equal((await b.list()).results[0].completionId,x.completionId)
  await b.req('/auth/logout',{},await b.auth());await b.login('117')
  const changed=await page(b,'/kpopface/',w).MoonyFaceResults.resume(k)
  assert.equal(changed.status,'changed')
  assert.ok(!changed.result)
  assert.equal((await b.list()).results.length,0)
})

if(existsSync('login.html')){
  const scripts=await (await browser().req('/auth/sgt.js')).text()
  function appPage(b,test,prior,hook){
    const html=source(test+'/index.html')
    const w=page(b,'/'+test+'/',prior,html,false)
    const el=id=>w.document.getElementById(id)
    w.HTMLElement.prototype.scrollIntoView=()=>{}
    w.$=sel=>{
      const nodes=Array.from(w.document.querySelectorAll(sel))
      return {
        hide:()=>nodes.forEach(n=>n.style.display='none'),
        show:()=>nodes.forEach(n=>n.style.display='block'),
        text:value=>nodes.forEach(n=>n.textContent=value),
        attr:(name,value)=>nodes.forEach(n=>n.setAttribute(name,value)),
        css:(prop,value)=>nodes.forEach(n=>n.style[prop]=value)
      }
    }
    const requests=[]
    change(w,(url,o,send)=>{
      if(url===api&&o.body)requests.push(JSON.parse(o.body))
      return hook?hook(url,o,send):send()
    })
    const scriptPaths=Array.from(w.document.scripts,script=>script.src && new URL(script.src).pathname)
    assert.ok(scriptPaths.includes('/'+test+'/static/js/app.js'))
    assert.ok(scriptPaths.indexOf('/static/js/moony-face-results.js')>=0)
    assert.ok(scriptPaths.indexOf('/'+test+'/static/js/'+(test===k?'face-results.js':'result-save.js'))>
      scriptPaths.indexOf('/static/js/moony-face-results.js'))
    if(test===k)w.run(source('kpopface/result-security.js'))
    w.run(source(test+'/app.js'))
    w.run(test===s?scripts:source('moony-auth.js'))
    w.run(source(test+'/moony-studio-header.js'))
    w.run(source('moony-face-results.js'))
    w.run(source(test+(test===k?'/face-results.js':'/result-save.js')))
    if(test===s)w.run(source(test+'/comment.js'))
    async function complete(alternate=false){
      await waitFor(()=>w.document.readyState==='complete')
      el('face-image').src='data:image/png;base64,synthetic-photo'
      if(test===k){
        w.initializeAnalysisResultAd=()=>{}
        w.tmImage={load:async()=>({getTotalClasses:()=>3,predict:async()=>[
          {className:alternate?'yg':'sm',probability:0.91},{className:alternate?'sm':'yg',probability:0.09},{className:'jyp',probability:0}
        ]})}
        w.MIN_LOADING_DURATION=0
        w.readURL({files:[new w.File(['synthetic-photo'],'fixture.png',{type:'image/png'})]})
        await waitFor(()=>el('face-image').onload)
        el('face-image').onload()
        await waitFor(()=>el('result-area').style.display!=='none')
      }else{
        w.currentPredictions=[{agency:alternate?'freepass':'reject',percent:76},{agency:alternate?'reject':'freepass',percent:24}]
        w.renderSgtResult(true)
        w.completeAnalysis()
      }
    }
    return {w,requests,complete,action:el('result-save-action'),status:el('result-save-status'),title:el('result-title')}
  }
  for(const [testId,title,member] of [[k,'SM얼굴상','118'],[s,'문전박대상','119']]){
    test(testId+' built app: real loader, guest cancel, login, failed save, explicit retry, one profile redirect',async()=>{
      const b=browser()
      await b.login(member);await b.req('/auth/logout',{},await b.auth())
      const guest=appPage(b,testId)
      await guest.complete()
      await waitFor(()=>!guest.action.hidden&&!guest.action.disabled)
      assert.equal(guest.title.textContent,title)
      assert.ok(guest.w.document.querySelector('.try-again-btn'))
      assert.equal(guest.requests.length,0)
      snapshot(testId+'-guest',source(testId+'/main.css'),guest.title,guest.action.closest('.result-save'))
      assert.doesNotMatch(tab(guest.w),/synthetic-photo|data:image/)
      async function open(app){
        app.action.click()
        await waitFor(()=>app.w.target)
        assert.match(app.w.target,/^\/login\/\?v=face161#[-a-f0-9]+$/)
        assert.ok(!tab(app.w).includes('probability')&&!tab(app.w).includes('percent'))
        const login=page(b,app.w.target,app.w,source('login.html'),false)
        assert.equal(login.document.querySelector('script[src*="moony-auth.js"]').getAttribute('src'),
          '/static/js/moony-auth.js?v=124a12afe6d8')
        login.run(source('moony-auth.js'))
        assert.equal(login.location.href,origin+'/login/?v=face161')
        return login
      }
      const one=await open(guest)
      one.document.getElementById('cancel').click()
      assert.equal(one.target,'/'+testId+'/')
      const cancel=appPage(b,testId,one)
      await waitFor(()=>!cancel.action.hidden&&!cancel.action.disabled)
      assert.equal(cancel.title.textContent,title)
      assert.equal(cancel.requests.length,0)
      const two=await open(cancel)
      await go(two)
      const path=await b.follow(member)
      assert.equal(path,'/'+testId+'/')
      let fail=true
      const back=appPage(b,testId,two,(url,opts,send)=>{
        if(url===api&&opts.body&&fail){fail=false;return error()}
        return send()
      })
      await waitFor(()=>back.requests.length===1&&!back.action.hidden&&!back.action.disabled)
      assert.equal(back.title.textContent,title)
      snapshot(testId+'-retry',source(testId+'/main.css'),back.title,back.action.closest('.result-save'))
      assert.equal((await b.list()).results.length,0)
      back.action.click()
      await waitFor(()=>back.w.target)
      assert.deepEqual(back.w.moves,['/auth/profile#test-results'])
      assert.equal(back.requests.length,2)
      assert.deepEqual(back.requests[0],back.requests[1])
      assert.deepEqual(Object.keys(back.requests[0]).sort(),['completionId','displayName','resultType','testId'])
      const saved=await b.list()
      assert.equal(saved.results.length,1)
      assert.equal(saved.results[0].displayName,title)
      assert.doesNotMatch(tab(back.w),/synthetic-photo|data:image/)
      console.log('EVIDENCE',testId,'guest=0 picker-cancel=0 explicit-login=1 failed-before-write=0 retry=same-id after=1 redirect=1 payload='+Object.keys(back.requests[0]).sort().join(','))
      const {root}=await profile(b,back.w.target,back.w)
      await waitFor(()=>root.querySelector('#test-results').textContent.includes(title))
      assert.ok(root.querySelector('time').dateTime)
      if(testId===s){
        const reply=await b.req('/auth/comments',{app:s,operation:'list',args:{page:1}},await b.auth())
        assert.equal(reply.status,200)
        assert.equal((await reply.json()).count,11)
        const preserved=await db.query("select count(*) from moony84_private.comments where scope='live' and app='sgt' and imported")
        assert.equal(preserved.rows[0].count,'12')
      }
    })
    test(testId+' built app: suspend private UI while checking BFCache, recover for same member only',async()=>{
      const b=browser();await b.login(member)
      const app=appPage(b,testId)
      await app.complete()
      await waitFor(()=>app.status.textContent.includes('저장했어요'))
      assert.equal(app.title.textContent,title)
      const w=app.w
      for(const mode of ['same','unavailable','different']){
        const photo=w.document.getElementById('face-image')
        photo.src='data:image/png;base64,synthetic'
        w.dispatchEvent(new w.PageTransitionEvent('pagehide',{persisted:true}))
        assert.equal(app.title.textContent,'')
        assert.ok(app.action.hidden)
        assert.ok(!photo.hasAttribute('src'))
        let release
        const gate=new Promise(resolve=>{release=resolve})
        let checked=false
        const restore=change(w,async(url,opts,send)=>{
          if(url==='/auth/session'){checked=true;await gate;if(mode==='unavailable')return error()}
          return send()
        })
        if(mode==='different'){
          await b.req('/auth/logout',{},await b.auth())
          await b.login(testId===k?'120':'121')
        }
        w.dispatchEvent(new w.PageTransitionEvent('pageshow',{persisted:true}))
        await waitFor(()=>checked)
        assert.equal(app.title.textContent,'')
        assert.ok(!tab(w).includes(title))
        assert.ok(app.action.hidden&&!photo.hasAttribute('src'))
        release();restore()
        if(mode==='unavailable'){
          await waitFor(()=>!app.action.hidden&&!app.action.disabled)
          assert.equal(app.title.textContent,'')
          assert.ok(!photo.hasAttribute('src'))
          assert.doesNotMatch(app.action.textContent,/로그인|저장/)
          app.action.click()
        }
        if(mode!=='different'){
          await waitFor(()=>app.title.textContent===title)
          assert.ok(!photo.hasAttribute('src'))
          assert.equal((await b.list()).results[0].completionId,app.requests[0].completionId)
        }else{
          await delay(80)
          assert.equal(app.title.textContent,'')
          assert.deepEqual(await b.list(),{results:[]})
        }
        assert.equal(app.requests.length,1)
        assert.ok(!w.target)
      }
    })
    test(testId+' built app: leave before first session resolves, switch accounts, reject late response and old UI',async()=>{
      const b=browser()
      const {headers}=await b.login(testId===k?'122':'123')
      const app=appPage(b,testId)
      await waitFor(()=>app.w.document.readyState==='complete')
      await delay(60)
      const w=app.w,photo=w.document.getElementById('face-image')
      let release,waiting=false
      const gate=new Promise(resolve=>{release=resolve})
      change(w,async(url,opts,send)=>{
        const response=await send()
        if(url==='/auth/session'){waiting=true;await gate}
        return response
      })
      photo.src='data:image/png;base64,synthetic'
      await app.complete()
      await waitFor(()=>waiting&&app.title.textContent===title)
      const hidden=()=>{
        assert.equal(app.title.textContent,'')
        assert.ok(!photo.hasAttribute('src')&&app.action.hidden)
        assert.ok(!w.target&&!tab(w).includes(title))
        assert.equal(app.requests.length,0)
      }
      w.dispatchEvent(new w.PageTransitionEvent('pagehide',{persisted:true}))
      hidden()
      assert.equal((await b.list()).results.length,0)
      await b.req('/auth/logout',{},headers)
      await b.login(testId===k?'124':'125')
      w.dispatchEvent(new w.PageTransitionEvent('pageshow',{persisted:true}))
      hidden()
      await delay(110);hidden()
      release()
      await delay(110);hidden()
      assert.deepEqual(await b.list(),{results:[]})
    })
    test(testId+' built app: member auto-save retry on refresh, no navigation, clear after logout',async()=>{
      const b=browser();await b.login(member)
      const app=appPage(b,testId,null,(url,o,send)=>url===api&&o.body?error():send())
      await app.complete()
      await waitFor(()=>app.requests.length===1&&!app.action.hidden)
      const restored=appPage(b,testId,app.w)
      await waitFor(()=>restored.status.textContent.includes('저장했어요'))
      assert.ok(!restored.w.target)
      assert.equal(restored.title.textContent,title)
      const profileLink=restored.w.document.querySelector('a[href="/auth/profile#test-results"]')
      assert.ok(profileLink)
      const panel=restored.action.closest('.result-save')
      snapshot(testId+'-saved',source(testId+'/main.css'),restored.title,panel,...(panel.contains(profileLink)?[]:[profileLink]))
      assert.equal(restored.requests[0].completionId,app.requests[0].completionId)
      assert.equal((await b.list()).results.length,1)
      await b.req('/auth/logout',{},await b.auth())
      restored.w.dispatchEvent(new restored.w.Event('focus'))
      await waitFor(()=>!restored.title.textContent)
      assert.ok(!tab(restored.w).includes(title))
    })
    test(testId+' built app: second device with slow clock replaces first result and first app retry shows newer result notice',async()=>{
      const a=browser(), b=browser(), account=testId===k?'131':'132'
      await a.login(account);await b.login(account)
      let drop=true
      const first=appPage(a,testId,null,async(url,o,send)=>{
        const response=await send()
        if(url===api&&o.body&&drop){drop=false;throw Error('lost reply')}
        return response
      })
      first.w.Date.now=()=>Date.now()+skew
      await first.complete()
      await waitFor(()=>first.requests.length===1&&!first.action.hidden&&!first.action.disabled)
      assert.equal((await b.list()).results[0].displayName,title)
      const second=appPage(b,testId)
      second.w.Date.now=()=>Date.now()-skew
      await second.complete(true)
      await waitFor(()=>second.status.textContent.includes('저장했어요'))
      const expected=testId===k?'YG얼굴상':'프리패스상'
      assert.equal(second.title.textContent,expected)
      assert.ok(first.requests[0].completionId>second.requests[0].completionId)
      first.action.click()
      await waitFor(()=>first.status.textContent.includes('더 최근 결과'))
      assert.deepEqual(first.requests,[first.requests[0],first.requests[0]])
      assert.ok(!first.w.target&&!second.w.target)
      const {root}=await profile(a)
      await waitFor(()=>root.querySelector('#test-results time'))
      assert.equal(root.querySelector('#test-results article time').previousElementSibling.textContent,expected)
    })
  }
  // A remains open in a normal tab. Only the synthetic service's cookie jar
  // changes. Dispatch focus, without pagehide, logout events or a broadcast.
  const races=['delay','failure','late-session','late-post','late-first']
  for(const testId of [k,s]) for(const mode of races){
    test(testId+' header confirms B before result check: '+mode,async()=>{
      const tabBrowser=browser(), aReader=browser()
      const subject=String(3100+(testId===k?0:20)+races.indexOf(mode))
      const {headers}=await tabBrowser.login(subject)
      await aReader.login(subject)
      const app=appPage(tabBrowser,testId)
      const {w}=app
      const oldUser=(await w.MoonyAuth.session()).user.id
      const visible=()=>({
        title:!!app.title.textContent.trim(),
        photo:!!w.document.querySelector('#face-image[src],#analyzing-image[src^="data:"]'),
        action:!app.action.hidden||!!w.document.querySelector('a[href="/auth/profile#test-results"]'),
        status:!!app.status.textContent.trim(),
        area:w.document.getElementById('result-area').style.display!=='none'
      })
      const held=Promise.withResolvers(), current=Promise.withResolvers()
      let afterSwitch=false, holdingA=false, checkingB=false, deliveredA=false, deliveredB=false
      const restore=change(w,async(url,options,send)=>{
        // The two real callers have different RequestInit: the header sets
        // method GET explicitly and the result client uses the fetch default.
        const session=url==='/auth/session' && !options.method
        const save=url===api && !!options.body
        if(afterSwitch && session){
          checkingB=true
          const reply=await current.promise
          deliveredB=true
          return reply
        }
        const response=await send()
        if(!afterSwitch && ((mode==='late-first' && session) ||
            (mode==='late-post' && save) || (mode==='late-session' && session && app.requests.length))){
          // Hold a real, completed response from A. No retry is synthesized.
          holdingA=true
          await held.promise
          deliveredA=true
        }
        if(mode==='failure' && save && !afterSwitch) throw Error('lost acknowledgement')
        return response
      })
      await app.complete()
      if(mode.startsWith('late-')) await waitFor(()=>holdingA)
      else if(mode==='failure') await waitFor(()=>!app.action.hidden&&!app.action.disabled)
      else await waitFor(()=>app.status.textContent.includes('저장했어요'))
      const initial=visible()
      assert.ok(initial.title && initial.photo && initial.area)
      if(!holdingA) assert.ok(initial.action)
      const before=await aReader.list()
      const posts=app.requests.length
      assert.equal(posts,mode==='late-first'?0:1)
      assert.equal(before.results.length,posts)
      await tabBrowser.req('/auth/logout',{},headers)
      await tabBrowser.login(String(Number(subject)+100))
      const nextUser=(await (await tabBrowser.req('/auth/session')).json()).user.id
      assert.ok(nextUser && oldUser!==nextUser)
      const counts=async id=>(await db.query(`select
        (select count(*)::int from home89.face_results where uid=$1) as rows,
        (select count(*)::int from home89.face_receipts where uid=$1) as receipts`,[id])).rows[0]
      assert.deepEqual(await counts(oldUser),{rows:posts,receipts:posts})
      assert.deepEqual(await counts(nextUser),{rows:0,receipts:0})
      let atB,flash=false
      const observer=new w.MutationObserver(()=>{
        if(atB && Object.values(visible()).some(Boolean))flash=true
      })
      observer.observe(w.document.body,{attributes:true,childList:true,subtree:true,characterData:true})
      const unsubscribe=w.MoonyAuth.subscribe(({user})=>{
        if(user?.id===nextUser && !atB) atB=visible()
      })
      afterSwitch=true
      w.dispatchEvent(new w.Event('focus'))
      await waitFor(()=>atB && checkingB)
      const during=visible()
      held.resolve()
      if(holdingA) await waitFor(()=>deliveredA)
      await delay(40)
      const late=visible()
      current.resolve(mode==='delay'?await tabBrowser.req('/auth/session'):error())
      await waitFor(()=>deliveredB)
      await delay(40)
      const final=visible()
      restore()
      unsubscribe()
      observer.disconnect()
      const a=await counts(oldUser), b=await counts(nextUser)
      assert.deepEqual(await aReader.list(),before)
      assert.deepEqual(await tabBrowser.list(),{results:[]})
      const flags=view=>Object.values(view).map(Number).join('')
      console.log('EVIDENCE e3101',testId,mode,'initial='+flags(initial),'atB='+flags(atB),
        'during='+flags(during),'late='+flags(late),'final='+flags(final),'flash='+Number(flash),
        'extraPOST='+(app.requests.length-posts),'A='+posts+'->'+a.rows,'B=0->'+b.rows,'Breceipts='+b.receipts)
      assert.deepEqual(a,{rows:posts,receipts:posts})
      assert.deepEqual(b,{rows:0,receipts:0})
      assert.equal(app.requests.length,posts)
      assert.ok(!w.target)
      for(const view of [atB,during,late,final])assert.equal(flags(view),'00000')
      assert.equal(flash,false)
    })
  }
  for(const mode of ['cancel','success'])test('SGT comment editor login '+mode+': reply, original draft and result handoffs stay separate',async()=>{
    const b=browser()
    const watch=(url,o,next)=>{
      if(url==='/auth/comments')assert.equal(JSON.parse(o.body).operation,'list')
      return next()
    }
    const first=appPage(b,s,null,watch)
    const w=first.w
    await waitFor(()=>w.document.querySelector('.btn-reply'))
    const parent=w.document.querySelector('.btn-reply')
    const field=w.document.getElementById('cmt-content')
    field.value='synthetic root'
    w.startReply(Number(parent.closest('.comment-item').id.slice(8)),parent)
    field.value='synthetic reply'
    await w.postComment()
    await waitFor(()=>w.target)
    assert.ok(w.target.startsWith('/auth/sign-in?app='+s+'#'))
    w.dispatchEvent(new w.Event('pagehide'))
    const html=await (await b.req(w.target.split('#')[0])).text()
    assert.ok(html.includes('src="/auth/sgt.js"'))
    const signin=page(b,w.target,w,html,false)
    signin.run(scripts)
    if(mode==='success'){
      await go(signin)
      assert.equal(await b.follow('101'),'/'+s+'/')
    }else{
      signin.document.getElementById('cancel').click()
      assert.equal(signin.target,'/'+s+'/')
    }
    const returned=appPage(b,s,signin,watch)
    const editor=returned.w.document.getElementById('cmt-content')
    await waitFor(()=>editor.value==='synthetic reply')
    assert.equal(returned.w.document.getElementById('reply-indicator').style.display,'flex')
    assert.equal(first.requests.length+returned.requests.length,0)
    assert.ok(!returned.w.target)
    returned.w.cancelReply()
    assert.equal(editor.value,'synthetic root')
    assert.equal((await db.query("select count(*) from moony84_private.comments where app='sgt' and scope='live'")).rows[0].count,'12')
  })
}
test('home-only optional nickname cancellation still allows member results and subsequent profile editing',async()=>{
  const b=browser()
  const {attempt}=await (await b.req('/auth/login',{app:'home',lang:'ko',provider:'google'})).json()
  assert.equal(await b.follow('126'),'/auth/profile/setup')
  const headers=await b.auth()
  assert.equal((await b.req(api,null,headers)).status,403)
  assert.equal((await b.req('/auth/profile/cancel',{attempt},headers)).status,200)
  const client=page(b).MoonyFaceResults
  assert.equal((await client.save(data(client))).status,'saved')
  const {root}=await profile(b)
  await waitFor(()=>root.textContent.includes('SM얼굴상'))
  assert.equal(root.querySelector('input').value,'')
  assert.equal((await b.req('/auth/profile',{nickname:'new',revision:0},headers)).status,200)
  const updated=await (await b.req('/auth/profile/open',{},headers)).json()
  assert.equal(updated.nickname,'new')
  assert.equal(updated.revision,1)
  assert.equal((await b.list()).results.length,1)
})

// Independent browsers use separate session cookies and clocks. Only the
// browser Date changes, never the Worker, issuer, or database clock.
const skew=48*60*60*1000
function device(b,testId,offset,prior){
  const w=page(b,'/'+testId+'/',prior)
  w.Date.now=()=>Date.now()+offset
  return w
}
const dbTime=async()=>(await db.query('select clock_timestamp() as now')).rows[0].now.getTime()
for(const [testId,sub] of [[k,'127'],[s,'128']]){
  test(testId+' two devices: slow clock wins on second save, lost replies and deleted IDs stay stale',async()=>{
    const a=browser(), b=browser()
    const {headers}=await a.login(sub)
    await b.login(sub)
    const fast=device(a,testId,skew), slow=device(b,testId,-skew)
    const first=data(fast.MoonyFaceResults,testId)
    const restore=change(fast,async(url,o,send)=>{
      const response=await send()
      if(url===api&&o.body)throw Error('lost reply after commit')
      return response
    })
    const before=await dbTime()
    assert.equal((await fast.MoonyFaceResults.save(first)).status,'failed')
    restore()
    const [seen]=(await b.list()).results
    assert.equal(seen.completionId,first.completionId)
    assert.ok(Date.parse(seen.savedAt)>=before)
    const second=testId===k?latest(slow.MoonyFaceResults):
      {...data(slow.MoonyFaceResults,s),resultType:'reject',displayName:'문전박대상'}
    assert.ok(first.completionId>second.completionId)
    const saved=await slow.MoonyFaceResults.save(second)
    const after=await dbTime()
    const {root,w}=await profile(a)
    const section=root.querySelector('#test-results')
    await waitFor(()=>section.querySelector('time'))
    const button=section.querySelector('[data-delete="'+testId+'"]')
    assert.equal(button.closest('article').querySelector('p').textContent,second.displayName)
    assert.equal(saved.status,'saved')
    const time=section.querySelector('time'), date=new Date(saved.savedAt)
    assert.ok(date.getTime()>Date.parse(seen.savedAt)&&date.getTime()<=after)
    assert.equal(time.dateTime,date.toISOString())
    assert.equal(time.textContent,new Intl.DateTimeFormat('ko-KR',{
      timeZone:'Asia/Seoul',year:'numeric',month:'short',day:'numeric'
    }).format(date))
    const replay=async result=>(await a.req(api,result,headers)).json()
    const recover=async()=>device(a,testId,skew,fast).MoonyFaceResults.resume(testId)
    assert.equal((await recover()).status,'stale')
    assert.deepEqual(await replay(first),{status:'stale'})
    assert.deepEqual(await replay(second),{status:'saved',savedAt:saved.savedAt})
    assert.equal((await a.req(api+'/delete',{testId,completionId:first.completionId},headers)).status,409)
    assert.deepEqual(await b.list(),{results:[{...second,savedAt:saved.savedAt}]})
    w.confirm=()=>true
    button.click()
    await waitFor(()=>section.querySelectorAll('article a').length===2)
    assert.deepEqual(await replay(first),{status:'stale'})
    assert.deepEqual(await replay(second),{status:'stale'})
    assert.equal((await recover()).status,'stale')
    assert.deepEqual(await b.list(),{results:[]})
    const empty=await profile(b)
    await waitFor(()=>empty.root.querySelectorAll('#test-results article a').length===2)
    assert.equal(empty.root.querySelector('#test-results time'),null)
    const receipts=await db.query('select * from home89.face_receipts where completion_id in ($1,$2)',
      [first.completionId,second.completionId])
    assert.equal(receipts.rowCount,2)
    assert.deepEqual(receipts.fields.map(field=>field.name),['uid','test_id','completion_id'])
    const deleted=await db.query('select result_type,display_name,saved_at from home89.face_results where completion_id=$1',
      [second.completionId])
    assert.deepEqual(deleted.rows,[{result_type:null,display_name:null,saved_at:null}])
  })
}
test('offline completion never received by server takes its place on first successful submission',async()=>{
  const a=browser(), b=browser()
  await a.login('129');await b.login('129')
  const offline=device(a,k,-skew), online=device(b,k,skew)
  const first=data(offline.MoonyFaceResults)
  change(offline,(url,o,send)=>url===api&&o.body?error():send())
  assert.equal((await offline.MoonyFaceResults.save(first)).status,'failed')
  assert.deepEqual(await b.list(),{results:[]})
  const other=latest(online.MoonyFaceResults)
  assert.equal((await online.MoonyFaceResults.save(other)).status,'saved')
  const before=await dbTime()
  const received=await device(a,k,-skew,offline).MoonyFaceResults.resume(k)
  assert.equal(received.status,'saved')
  assert.ok(Date.parse(received.savedAt)>=before)
  assert.equal((await online.MoonyFaceResults.save(other)).status,'stale')
  assert.deepEqual(await b.list(),{results:[{...first,savedAt:received.savedAt}]})
})
test('concurrent distinct submissions are serialized and concurrent retries do not change the winner',async()=>{
  const a=browser(), b=browser()
  const {headers:ha}=await a.login('130'), {headers:hb}=await b.login('130')
  const first=data(device(a,k,skew).MoonyFaceResults), next=latest(device(b,k,-skew).MoonyFaceResults)
  const submit=()=>Promise.all([a.req(api,first,ha),b.req(api,next,hb)].map(async r=>(await r).json()))
  const initial=await submit()
  assert.deepEqual(initial.map(x=>x.status),['saved','saved'])
  const snapshot=await a.list()
  assert.equal(snapshot.results.length,1)
  const current=snapshot.results[0].completionId===first.completionId?0:1
  assert.equal(snapshot.results[0].savedAt,initial[current].savedAt)
  const retries=await submit()
  assert.deepEqual(retries[current],initial[current])
  assert.deepEqual(retries[1-current],{status:'stale'})
  assert.deepEqual(await b.list(),snapshot)
})

test('16 guest and foreign GET/delete denied, partial failure and replay preserve both owners and the other app',async()=>{
  const a=browser(), b=browser(), guest=browser()
  const {headers:ha}=await a.login('161'), {headers:hb}=await b.login('162')
  const client=page(a).MoonyFaceResults
  const red=data(client,k), blue=data(client,s), black=latest(client)
  const remove={testId:k,completionId:red.completionId}
  assert.deepEqual(await a.list(),{results:[]})
  assert.deepEqual(await b.list(),{results:[]})
  for (const row of [red,blue]) assert.equal((await a.req(api,row,ha)).status,200)
  assert.equal((await b.req(api,black,hb)).status,200)
  const own=await a.list(), other=await b.list()
  assert.deepEqual(own.results.map(x=>x.resultType),['sm','freepass'])
  assert.deepEqual(other.results.map(x=>x.resultType),['yg'])
  for (const outsider of [guest,b]){
    assert.equal((await outsider.req(api,null,ha)).status,403)
    assert.equal((await outsider.req(api+'/delete',remove,ha)).status,403)
  }
  assert.equal((await b.req(api+'/delete',remove,hb)).status,409)
  assert.equal((await a.req(api+'/delete',{...remove,uid:'someone'},ha)).status,400)
  assert.deepEqual(await a.list(),own)
  const {root,w}=await profile(a)
  await waitFor(()=>root.querySelectorAll('[data-delete]').length===2)
  const capture=name=>snapshot(name,[...root.querySelectorAll('style')].find(el=>el.textContent.includes('#test-results')).textContent,root.querySelector('#test-results'))
  capture('profile-before')
  assert.equal(root.querySelectorAll('#test-results article').length,2)
  w.confirm=()=>true
  const restore=change(w,(url,o,send)=>url===api+'/delete'?error():send())
  const button=root.querySelector('[data-delete="kpopface"]')
  button.click()
  await waitFor(()=>root.querySelector('#test-results [role=alert]'))
  assert.deepEqual(await a.list(),own)
  restore()
  button.click()
  await waitFor(()=>root.querySelector('#test-results a[href="/kpopface/"]'))
  capture('profile-after')
  assert.equal((await a.req(api+'/delete',remove,ha)).status,200)
  assert.deepEqual(await (await a.req(api,red,ha)).json(),{status:'stale'})
  assert.deepEqual(await a.list(),{results:[own.results[1]]})
  assert.deepEqual(await b.list(),other)
  console.log('EVIDENCE GET/delete guest=403 foreign-session=403 foreign-completion=409 A=[]->[sm,freepass]->failed-delete=[sm,freepass]->retry=[freepass] replay=stale B=[]->[yg]->[yg]')
})

test('17 ordinary K-pop header login/cancel returns to the fixed locale without saving or accepting a result handoff',async()=>{
  for(const mode of ['picker','provider','success']){
    const b=browser(), path='/kpopface/fr/'
    const w=page(b,path+'?campaign=optional#top',null,existsSync('login.html')?source('kpopface/fr.html'):
      '<moony-account data-moony-auth="kpopface"></moony-account>')
    w.run(source('moony-auth.js'))
    if(existsSync('login.html')) w.run(source('kpopface/moony-studio-header.js'))
    const account=w.document.querySelector('moony-studio-header')?.shadowRoot.querySelector('moony-account') ||
      w.document.querySelector('moony-account')
    await w.MoonyAuth.session()
    const x=data(w.MoonyFaceResults)
    assert.equal((await w.MoonyFaceResults.save(x)).status,'guest')
    account.shadowRoot.querySelector('#account').click()
    assert.match(w.target,/^\/login\/\?v=face161#/)
    const html=existsSync('login.html')?source('login.html'):await (await b.req('/auth/sign-in')).text()
    for (const query of ['', '?v=unknown', '?v=face161&next=anything']) {
      const probe=page(b,w.target.replace('?v=face161',query),w,html,false)
      probe.run(source('moony-auth.js'))
      probe.document.getElementById('cancel').click()
      assert.equal(probe.target,query ? '/' : path)
    }
    const login=page(b,w.target,w,html,false)
    login.run(source('moony-auth.js'))
    if(mode==='picker'){
      login.document.getElementById('cancel').click()
      assert.equal(login.target,path)
    }else{
      await go(login)
      assert.equal(await b.follow('101',mode==='provider'?'cancel':undefined),path)
    }
    const back=page(b,path,login)
    assert.equal(await back.MoonyFaceResults.resume(k),null)
    if(mode==='success'){
      const {results}=await b.list()
      assert.ok(!results.some(r=>r.completionId===x.completionId))
    }else assert.equal((await b.req(api)).status,403)
    assert.equal((await db.query('select from home89.face_receipts where completion_id=$1',[x.completionId])).rowCount,0)
  }
  console.log('EVIDENCE ordinary-header locale=fr picker-cancel=0 provider-cancel=0 success=0')
})

test('18 handoff proof is single-completion, scoped to app, language and member, and expiring',async()=>{
  const b=browser(), w=page(b), x=data(w.MoonyFaceResults)
  const login=await picker(b,w,x)
  await go(login)
  assert.equal(await b.follow('101'),'/kpopface/')
  const {attempt}=JSON.parse(login.sessionStorage.getItem('moony.face.v1.'+k))
  const headers={...await b.auth(),'X-Moony-Face-Return':'ko:'+attempt}
  assert.equal((await b.req(api,x,{...headers,'X-Moony-Face-Return':'en:'+attempt})).status,403)
  assert.equal((await b.req(api,data(w.MoonyFaceResults,s),headers)).status,403)
  const save=()=>b.req(api,x,headers)
  const first=await (await save()).json()
  assert.equal(first.status,'saved')
  assert.deepEqual(await (await save()).json(),first)
  assert.equal((await b.req(api,latest(w.MoonyFaceResults),headers)).status,403)
  await db.query("update home89.flow set expires=now() where challenge->>'face'=$1",[x.completionId])
  assert.equal((await save()).status,403)
  assert.equal((await db.query('select from home89.face_receipts where completion_id=$1',[x.completionId])).rowCount,1)
})

for(const testId of [k,s]) test(testId+' first auto-save cannot move to a different member behind a stale account header',async()=>{
  for(const member of [true,false]){
    const b=browser()
    if(member) await b.login('163')
    const w=page(b,'/'+testId+'/',null,'',false)
    w.run(testId===k?source('moony-auth.js'):await (await b.req('/auth/sgt.js')).text())
    const initial=await w.MoonyAuth.session()
    assert.equal(!!initial.user,member)
    w.run(source('moony-face-results.js'))
    let cleared=0,writes=0
    w.MoonyFaceResults.onClear(()=>cleared++)
    change(w,(url,opts,send)=>{if(url===api&&opts.body)writes++;return send()})
    // A separate tab changes only the cookie jar, without notifying this view.
    if(member) await b.req('/auth/logout',{},await b.auth())
    await b.login('164')
    const x=data(w.MoonyFaceResults,testId)
    assert.equal((await w.MoonyFaceResults.save(x)).status,'changed')
    assert.equal(cleared,1)
    assert.equal(writes,0)
    assert.deepEqual(await b.list(),{results:[]})
    assert.equal((await w.MoonyFaceResults.save(x)).status,'changed')
    assert.equal((await db.query('select from home89.face_receipts where completion_id=$1',[x.completionId])).rowCount,0)
  }
  console.log('EVIDENCE',testId,'first-completion stale-header memberA->B and guest->B POST=0 receipts=0 cleared=1')
})

test('95 Worker rollback keeps the session, profile, comments and result rows usable on reactivation',async()=>{
  const b=browser(), {headers}=await b.login('165')
  const row=data(page(b).MoonyFaceResults)
  assert.equal((await b.req(api,row,headers)).status,200)
  const before=await b.list()
  const old=(path,body)=>b.req(path,body,headers,previous)
  assert.equal((await old(api)).status,404)
  assert.equal((await old('/auth/session')).headers.get('X-Moony-Session'),headers['X-Moony-Session'])
  assert.equal((await old('/auth/profile/open',{})).status,200)
  if(existsSync('login.html')){
    const comments=await old('/auth/comments',{app:s,operation:'list',args:{page:1}})
    assert.equal(comments.status,200)
    assert.equal((await comments.json()).count,11)
  }
  assert.deepEqual(await b.list(),before)
})
