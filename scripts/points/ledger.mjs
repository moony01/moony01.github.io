// One private, persistent database for all apps and workers. No browser DB,
// account data, face bytes or private media URLs in the points ledger.
import {DatabaseSync} from 'node:sqlite'
import {lstatSync,realpathSync} from 'node:fs'
import {dirname,isAbsolute} from 'node:path'

export class Rejected extends Error {
  constructor(status,code){super(code);this.status=status}
}
export function check(ok,status=400,code='invalid_request'){
  if(!ok)throw new Rejected(status,code)
}
export const ready=ok=>check(ok,503,'unavailable')
export const conflict=ok=>check(ok,409,'conflict')
export const uuid=id=>typeof id==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
export const exact=(obj,keys)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)))

const schema=`
CREATE TABLE orders(
  id TEXT PRIMARY KEY, uid TEXT NOT NULL, request TEXT NOT NULL, created INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('created','confirming','paid','canceling','canceled','failed')),
  product TEXT NOT NULL DEFAULT 'Moony01 100P' CHECK(product='Moony01 100P'),
  amount INTEGER NOT NULL DEFAULT 8000 CHECK(amount=8000),
  payment TEXT UNIQUE, method TEXT CHECK(method IN ('카드','간편결제')),
  action TEXT UNIQUE, started INTEGER, retry_after INTEGER DEFAULT 0, credited INTEGER UNIQUE, reversal TEXT UNIQUE,
  used INTEGER NOT NULL DEFAULT 0, held INTEGER NOT NULL DEFAULT 0,
  CHECK(held>=0 AND used>=0 AND used+held<=100),
  CHECK(state='paid' OR used+held=0), UNIQUE(uid,request), UNIQUE(uid,id)
) STRICT;
CREATE INDEX by_owner ON orders(uid,credited);
CREATE TABLE cancel_requests(
  uid TEXT NOT NULL, request TEXT NOT NULL, order_id TEXT NOT NULL,
  PRIMARY KEY(uid,request), FOREIGN KEY(uid,order_id) REFERENCES orders(uid,id)
) STRICT;
CREATE TABLE spends(
  id TEXT PRIMARY KEY, uid TEXT NOT NULL, app TEXT NOT NULL, product TEXT NOT NULL,
  cost INTEGER NOT NULL CHECK(cost>0), state TEXT NOT NULL CHECK(state IN ('held','spent','released')),
  UNIQUE(uid,id)
) STRICT;
CREATE TABLE allocations(
  uid TEXT NOT NULL, spend TEXT NOT NULL, lot TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 100),
  FOREIGN KEY(uid,spend) REFERENCES spends(uid,id), FOREIGN KEY(uid,lot) REFERENCES orders(uid,id),
  PRIMARY KEY(spend,lot)
) STRICT;
CREATE TABLE movements(
  seq INTEGER PRIMARY KEY, uid TEXT NOT NULL, ref TEXT NOT NULL, app TEXT NOT NULL, product TEXT NOT NULL,
  kind TEXT NOT NULL, delta INTEGER NOT NULL, available INTEGER NOT NULL, pending INTEGER NOT NULL,
  at TEXT NOT NULL, UNIQUE(ref,kind)
) STRICT;
CREATE INDEX by_account ON movements(uid,seq);
PRAGMA user_version=1;`

export class Ledger {
  #db
  constructor(path,now=Date.now,existing=false){
    const dir=dirname(path), stat=lstatSync(dir), file=lstatSync(path,{throwIfNoEntry:false})
    ready(isAbsolute(path) && dir===realpathSync(dir) && stat.isDirectory() && stat.uid===process.getuid() &&
      !(stat.mode&0o077) && (!file || (file.isFile() && file.nlink===1 && file.uid===stat.uid)))
    this.now=now
    this.#db=new DatabaseSync(path,{enableForeignKeyConstraints:true})
    try{
      this.exec('PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON')
      this.atomic(()=>{
        const rev=this.one('PRAGMA user_version').user_version
        if(!rev && !existing)this.exec(schema)
        else ready(rev===1)
      })
    }catch(e){this.close();throw e}
  }
  close(){if(this.#db.isOpen)this.#db.close()}
  exec(sql){this.#db.exec(sql)}
  one(sql,...args){return this.#db.prepare(sql).get(...args)}
  all(sql,...args){return this.#db.prepare(sql).all(...args)}
  run(sql,...args){return this.#db.prepare(sql).run(...args)}
  // Never hold a database lock across network or storage I/O.
  atomic(fn){
    this.exec('BEGIN IMMEDIATE')
    try{
      const result=fn()
      ready(!result?.then)
      this.exec('COMMIT')
      return result
    }catch(e){this.exec('ROLLBACK');throw e}
  }
  balance(uid){
    return this.one(`SELECT
      coalesce(sum(CASE WHEN state='paid' THEN 100-used-held ELSE 0 END),0) available,
      coalesce(sum(CASE WHEN state='canceling' THEN 100 ELSE held END),0) pending
      FROM orders WHERE uid=?`,uid)
  }
  summary(uid){
    return this.atomic(()=>({
      ...this.balance(uid),
      orders:this.all(`SELECT id orderId,state,method,amount,created,
        CASE WHEN state IN ('paid','canceling') THEN 100-used ELSE 0 END remaining,held
        FROM orders WHERE uid=? ORDER BY rowid DESC`,uid),
      history:this.all(`SELECT ref,app,product,kind,delta,available,pending,at
        FROM movements WHERE uid=? ORDER BY seq DESC`,uid)
    }))
  }
  log(uid,ref,app,product,kind,delta){
    ready(this.#db.isTransaction)
    const {available,pending}=this.balance(uid)
    return this.run(`INSERT INTO movements(uid,ref,app,product,kind,delta,available,pending,at)
      VALUES (?,?,?,?,?,?,?,?,?)`,uid,ref,app,product,kind,delta,available,pending,
      new Date(this.now()).toISOString()).lastInsertRowid
  }
  // Internal only. The caller chooses fixed catalog values, never a price
  // or an app name forwarded from a browser. Called within the job transaction.
  hold(uid,id,app,product,cost){
    ready(this.#db.isTransaction && Number.isSafeInteger(cost) && cost>0)
    check(this.balance(uid).available>=cost,402,'insufficient_points')
    this.run("INSERT INTO spends VALUES(?,?,?,?,?,'held')",id,uid,app,product,cost)
    const lots=this.all(`SELECT id,100-used-held room FROM orders
      WHERE uid=? AND state='paid' AND used+held<100 ORDER BY credited`,uid)
    let left=cost
    for(const lot of lots){
      const qty=Math.min(lot.room,left)
      this.run('UPDATE orders SET held=held+? WHERE id=?',qty,lot.id)
      this.run('INSERT INTO allocations VALUES(?,?,?,?)',uid,id,lot.id,qty)
      left-=qty
      if(!left)break
    }
    ready(!left)
    this.log(uid,id,app,product,'held',0)
  }
  settle(uid,id,success){
    ready(this.#db.isTransaction)
    const spend=this.one("SELECT * FROM spends WHERE uid=? AND id=? AND state='held'",uid,id)
    conflict(spend)
    const kind=success?'spent':'released'
    for(const {lot,qty} of this.all('SELECT lot,qty FROM allocations WHERE spend=?',id))
      this.run('UPDATE orders SET held=held-?,used=used+? WHERE id=?',qty,success?qty:0,lot)
    this.run('UPDATE spends SET state=? WHERE id=?',kind,id)
    this.log(uid,id,spend.app,spend.product,kind,success?-spend.cost:0)
  }
}
