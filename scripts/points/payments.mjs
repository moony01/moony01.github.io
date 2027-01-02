import {randomUUID} from 'node:crypto'
import {check,conflict,exact,ready,uuid} from './ledger.mjs'

const validKey=v=>typeof v==='string' && v.length>0 && v.length<=200 && !/[\x00-\x1f\x7f]/.test(v)
const refundDenied=new Set(['NOT_CANCELABLE_PAYMENT','NOT_CANCELABLE_AMOUNT',
  'NOT_CANCELABLE_PAYMENT_FOR_DORMANT_USER','EXCEED_CANCEL_LIMIT'])
const declined=new Set(['REJECT_CARD_COMPANY','REJECT_CARD_PAYMENT','REJECT_ACCOUNT_PAYMENT'])

// No credentials, default transport or real keys in a development listener.
// A gateway error or an unparseable response is never proof of non-payment.
export function toss({mid,secret,transport}){
  ready(mid && secret && typeof transport==='function')
  const authorization='Basic '+Buffer.from(secret+':').toString('base64')
  async function request(path,order,body){
    const headers={Authorization:authorization}
    if(body)Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':order.action})
    try{
      const res=await transport('https://api.tosspayments.com/v1/payments/'+path,{
        method:body?'POST':'GET',headers,body:body && JSON.stringify(body),
        redirect:'error',signal:AbortSignal.timeout(60000)})
      const data=await res.json()
      if(res.status===403 && body && (body.orderId?declined:refundDenied).has(data.code))
        return {denied:true}
      if(res.status===200)return {data}
    }catch{ /* Recovery uses the same order, amount and action key. */ }
    return {}
  }
  return {
    mid,
    lookup:o=>request('orders/'+o.id,o),
    approve:o=>request('confirm',o,{orderId:o.id,paymentKey:o.payment,amount:o.amount}),
    refund:o=>request(encodeURIComponent(o.payment)+'/cancel',o,{cancelReason:'미사용 포인트 충전 전액 취소'})
  }
}
function verified(o,p,mid){
  if(!p || p.mId!==mid || p.orderId!==o.id || p.orderName!==o.product ||
     p.paymentKey!==o.payment || p.type!=='NORMAL' || p.currency!=='KRW' ||
     p.totalAmount!==o.amount || !['카드','간편결제'].includes(p.method) ||
     (o.method && p.method!==o.method))return
  if(p.status==='DONE' && p.balanceAmount===o.amount &&
    (p.cancels==null || (Array.isArray(p.cancels) && !p.cancels.length)))return 'paid'
  if(p.status==='CANCELED' && p.balanceAmount===0 && Array.isArray(p.cancels) && p.cancels.length===1){
    const c=p.cancels[0]
    if(c?.cancelStatus==='DONE' && c.cancelAmount===o.amount && validKey(c.transactionKey))return 'canceled'
  }
  if(['ABORTED','EXPIRED'].includes(p.status))return 'failed'
}

export class Payments {
  constructor(db,processor){
    this.db=db
    this.pg=processor
    db.exec('CREATE TABLE IF NOT EXISTS toss_buyers(uid TEXT PRIMARY KEY, customer_key TEXT UNIQUE NOT NULL) STRICT')
  }
  create(uid,input){
    exact(input,['requestId'])
    check(uuid(input.requestId))
    return this.db.atomic(()=>{
      this.db.run(`INSERT INTO orders (id,uid,request,created,state) VALUES(?,?,?,?,'created')
        ON CONFLICT(uid,request) DO NOTHING`,randomUUID(),uid,input.requestId,this.db.now())
      const o=this.db.one('SELECT * FROM orders WHERE uid=? AND request=?',uid,input.requestId)
      conflict(o.state==='created')
      this.db.run('INSERT INTO toss_buyers VALUES(?,?) ON CONFLICT(uid) DO NOTHING',uid,randomUUID())
      const buyer=this.db.one('SELECT customer_key FROM toss_buyers WHERE uid=?',uid)
      return {orderId:o.id,orderName:o.product,amount:o.amount,currency:'KRW',customerKey:buyer.customer_key}
    })
  }
  #order(uid,id){
    check(uuid(id))
    const order=this.db.one('SELECT * FROM orders WHERE uid=? AND id=?',uid,id)
    check(order,404,'not_found')
    return order
  }
  async confirm(uid,input){
    exact(input,['orderId','paymentKey','amount'])
    const {orderId,paymentKey,amount}=input
    check(validKey(paymentKey))
    const o=this.db.atomic(()=>{
      const row=this.#order(uid,orderId)
      check(amount===row.amount)
      conflict(!row.payment || row.payment===paymentKey)
      if(row.state==='created'){
        conflict(!this.db.one('SELECT 1 FROM orders WHERE payment=?',paymentKey))
        this.db.run(`UPDATE orders SET payment=?,state='confirming',action=?,started=?,retry_after=0 WHERE id=?`,
          paymentKey,randomUUID(),this.db.now(),orderId)
        return this.#order(uid,orderId)
      }
      return row
    })
    if(o.state==='confirming')await this.#process(o)
    return {state:this.#order(uid,orderId).state}
  }
  async cancel(uid,input){
    exact(input,['orderId','requestId'])
    const {orderId,requestId}=input
    check(uuid(requestId))
    const o=this.db.atomic(()=>{
      const row=this.#order(uid,orderId)
      const prior=this.db.one('SELECT order_id FROM cancel_requests WHERE uid=? AND request=?',uid,requestId)
      if(prior){
        conflict(prior.order_id===orderId)
        return row
      }
      if(row.state==='canceled')return row
      conflict(row.state==='canceling' || (row.state==='paid' && !row.used && !row.held))
      this.db.run('INSERT INTO cancel_requests VALUES(?,?,?)',uid,requestId,orderId)
      if(row.state==='canceling')return row
      this.db.run("UPDATE orders SET state='canceling',action=?,started=?,retry_after=0 WHERE id=?",
        randomUUID(),this.db.now(),orderId)
      return this.#order(uid,orderId)
    })
    if(o.state==='canceling')await this.#process(o)
    return {state:this.#order(uid,orderId).state}
  }
  #apply(o,data,denied=false){
    const result=verified(o,data,this.pg.mid)
    this.db.atomic(()=>{
      const current=this.#order(o.uid,o.id)
      if(current.action!==o.action || current.state!==o.state)return
      if(o.state==='confirming'){
        if(result==='paid'){
          this.db.run("UPDATE orders SET state='paid',method=? WHERE id=?",data.method,o.id)
          const seq=this.db.log(o.uid,o.id,'moony01',o.product,'credit',100)
          this.db.run('UPDATE orders SET credited=? WHERE id=?',seq,o.id)
        }else if(denied || result==='failed' || result==='canceled'){
          this.db.run("UPDATE orders SET state='failed' WHERE id=?",o.id)
        }
      }else if(o.state==='canceling' || o.state==='paid'){
        if(result==='canceled' && !current.used && !current.held){
          this.db.run("UPDATE orders SET state='canceled',reversal=? WHERE id=?",data.cancels[0].transactionKey,o.id)
          this.db.log(o.uid,o.id,'moony01',o.product,'refund',-100)
        }else if(o.state==='canceling' && denied && result==='paid'){
          this.db.run("UPDATE orders SET state='paid' WHERE id=?",o.id)
          this.db.log(o.uid,o.action,'moony01',o.product,'refund_failed',0)
        }
      }
    })
  }
  async #process(o){
    const age=this.db.now()-o.started
    const approval=o.state==='confirming'
    // Beyond the authentication or idempotency window only reconcile.
    if(age<0 || age>=(approval?600000:15*86400000)){
      this.#apply(o,(await this.pg.lookup(o)).data)
      return
    }
    const now=this.db.now()
    const claim=this.db.run(`UPDATE orders SET retry_after=? WHERE id=? AND state=? AND action=?
      AND retry_after<=?`,now+65000,o.id,o.state,o.action,now)
    if(!claim.changes){
      this.#apply(o,(await this.pg.lookup(o)).data)
      return
    }
    const {data,denied}=await (approval?this.pg.approve(o):this.pg.refund(o))
    if(verified(o,data,this.pg.mid))this.#apply(o,data)
    else this.#apply(o,(await this.pg.lookup(o)).data,denied)
  }
  async notice(event){
    // This server-to-server entry point is lookup-only. Never act on an
    // amount, status, customer identifier or payment key in the event.
    if(event?.eventType!=='PAYMENT_STATUS_CHANGED' || !uuid(event.data?.orderId))return
    const o=this.db.one("SELECT * FROM orders WHERE id=? AND state IN ('confirming','paid','canceling')",event.data.orderId)
    if(o)this.#apply(o,(await this.pg.lookup(o)).data)
  }
  async recover(){
    for(const o of this.db.all("SELECT * FROM orders WHERE state IN ('confirming','canceling')")){
      this.#apply(o,(await this.pg.lookup(o)).data)
      const current=this.#order(o.uid,o.id)
      if(current.state===o.state && current.action===o.action && current.retry_after<=this.db.now())await this.#process(o)
    }
  }
}
