// The existing profile editor owns the session and the lifetime of this view.
// Keep results out of profile/open so a read failure never blocks nickname edits.
function profileResults({root,request,session,language,invalidate,active}){
  const section=document.createElement('section')
  section.id='test-results'
  section.setAttribute('aria-labelledby','test-results-title')
  section.hidden=true
  const style=document.createElement('style')
  style.textContent=`
    #test-results{margin-top:28px;padding-top:24px;border-top:1px solid #d6d4cd}
    #test-results h3{font-size:15px;margin:0;font-weight:600}
    #test-results h2{scroll-margin-top:24px}
    #test-results article{display:flex;align-items:center;justify-content:space-between;gap:12px;
      padding:16px 0;border-bottom:1px solid #dfddd6}
    #test-results article p{margin:4px 0 0}
    #test-results .saved-result{flex:1;min-width:0;display:grid;align-items:center;
      grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:8px}
    #test-results .saved-result p{grid-area:1/2/3/3;margin:0;text-align:right}
    #test-results time{display:block;color:#535b68;font-size:13px}
    #test-results button,#test-results a{color:#163f9f;text-decoration:underline;
      font-size:14px;background:none;min-height:44px;padding:0 4px;min-width:44px;flex-shrink:0;
      display:inline-flex;align-items:center;justify-content:center}
    #test-results [data-delete]{color:#942237}
    #test-results [role=alert]{color:#942237}
  `
  root.append(style)
  root.querySelector('form').after(section)
  let epoch=0, deleting=false
  const element=(tag,text)=>{
    const node=document.createElement(tag)
    node.textContent=text
    return node
  }
  function clear(){
    epoch++
    section.hidden=true
    section.replaceChildren()
  }
  const t=(ko,en)=>language()==='ko'?ko:en
  async function remove(row,turn,button){
    if(deleting||!active()||turn!==epoch)return
    if(!window.confirm(t('이 테스트 결과를 삭제하시겠어요?','Delete this test result?')))return
    if(turn!==epoch||!active())return
    deleting=true
    button.disabled=true
    try{
      const {version,data}=await request('face-results/delete',{testId:row.testId,completionId:row.completionId},session())
      if(version!==session())return invalidate()
      if(data.status!=='deleted')throw Error()
      clear()
    }catch(e){
      if([401,403].includes(e.status))return invalidate()
      if(turn===epoch&&e.status!==409){
        button.disabled=false
        const message=element('p',t('삭제하지 못했습니다. 다시 시도하세요.','Could not delete the result. Try again.'))
        message.setAttribute('role','alert')
        section.querySelector('[role=alert]')?.remove()
        section.append(message)
        button.focus()
        return
      }
    }finally{deleting=false}
    refresh(true)
  }
  function render(rows,focus,turn){
    const heading=element('h2',t('내 테스트 결과','My test results'))
    heading.id='test-results-title'
    heading.tabIndex=-1
    const nodes=[heading]
    for(const [id,title] of [['kpopface',t('케이팝 얼굴상','K-Pop Face Test')],
      ['sanggyeonrye-test',t('상견례 얼굴상','In-Laws Face Test')]]){
      const row=rows.find(item=>item.testId===id)
      const article=document.createElement('article'), summary=document.createElement('div')
      summary.append(element('h3',title))
      article.append(summary)
      if(row){
        summary.className='saved-result'
        const date=new Date(row.savedAt)
        const time=element('time',new Intl.DateTimeFormat(language()==='ko'?'ko-KR':'en-US',{
          timeZone:'Asia/Seoul',year:'numeric',month:'short',day:'numeric'
        }).format(date))
        time.dateTime=date.toISOString()
        summary.append(element('p',row.displayName),time)
        const button=element('button',t('삭제','Delete'))
        button.type='button'
        button.dataset.delete=id
        button.setAttribute('aria-label',title+t(' 결과 삭제',' — delete result'))
        button.onclick=()=>remove(row,turn,button)
        article.append(button)
      }else{
        summary.append(element('p',t('아직 결과가 없어요','No result yet')))
        const link=element('a',t('테스트하기','Take test'))
        link.href='/'+id+'/'+(language()==='ko'?'':'en/')
        link.setAttribute('aria-label',title+t(' 테스트하기',' — take test'))
        article.append(link)
      }
      nodes.push(article)
    }
    nodes.push(element('p',t('결과 유형과 표시명, 저장 날짜를 계정에 보관합니다. 사진은 전송하거나 저장하지 않습니다.',
      'Your account keeps the result type, display name and save date. Photos are never sent or saved.')))
    display(nodes,focus)
  }
  function display(nodes,focus){
    const previous=section.contains(root.activeElement)?root.activeElement:null
    const index=[...section.querySelectorAll('button,a')].indexOf(previous)
    section.replaceChildren(...nodes)
    section.hidden=false
    if(focus)nodes[0].focus()
    else if(previous)(section.querySelectorAll('button,a')[index]||nodes[0]).focus({preventScroll:true})
  }
  async function refresh(focus=false){
    if(!active()||deleting)return
    const turn=++epoch
    try{
      const {data,version}=await request('face-results',undefined,session())
      if(!active()||turn!==epoch)return
      if(version!==session())return invalidate()
      render(data.results,focus,turn)
    }catch(e){
      if(!active()||turn!==epoch)return
      if([401,403].includes(e.status))return invalidate()
      const heading=element('h2',t('내 테스트 결과','My test results'))
      heading.id='test-results-title'
      heading.tabIndex=-1
      const message=element('p',t('결과를 불러오지 못했습니다.','Could not load your results.'))
      message.setAttribute('role','alert')
      const retry=element('button',t('다시 시도','Try again'))
      retry.onclick=()=>refresh(true)
      display([heading,message,retry],focus)
    }
  }
  return {clear,refresh}
}
