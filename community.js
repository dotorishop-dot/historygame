// Only the Supabase publishable key belongs in the browser.
const community = (() => {
  const api = 'https://lejgmuglztgmatpagsls.supabase.co';
  const apikey = 'sb_publishable_6vQGTjTJKXPcE_YqIQraFQ_8sUIsplg';
  const names = {image:'이미지 수정',event:'사건 추가',request:'연상어 수정',direct_report:'직접 수정 보고'};
  const states = {pending:'대기', approved:'승인', rejected:'반려', completed:'완료'};
  const byId = id => document.getElementById(id);
  let token = '', timer, revision = 0, words = {};
  const pending = new Set();

  async function call(path, body, jwt) {
    const headers = {apikey, 'Content-Type':'application/json'};
    if (jwt) headers.Authorization = 'Bearer ' + jwt;
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),15000);
    try {
      const res = await fetch(api + path, {method:'POST',headers,body:JSON.stringify(body),
        signal:controller.signal,cache:'no-store',redirect:'error'});
      if (!res.ok) throw Object.assign(new Error('Request failed'),{status:res.status});
      const result = await res.text();
      return result ? JSON.parse(result) : null;
    } finally { clearTimeout(timeout); }
  }
  const rpc = (name,args={},jwt) => call('/rest/v1/rpc/hg_'+name,args,jwt);

  async function send(kind, item) {
    if (pending.has(kind)) return false;
    const q = item.target || (currentQuestion?.year === item.year ? currentQuestion : {});
    const payload = {kind, yr:item.year || q.year, category:item.category || q.category || appState.category,
      region:item.region || q.region, event:item.event || q.event, image:kind==='image'?q.image:'',
      original:item.oldMnemonic || item.mnemonic || q.mnemonic, suggestion:item.newMnemonic, detail:item.detail};
    pending.add(kind);
    try {
      await rpc('submit',{payload});
      return true;
    } catch {
      showToast('요청을 저장하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.');
      return false;
    } finally { pending.delete(kind); }
  }

  async function sync() {
    const result = await rpc('changes');
    words = result.words;
    questions = questions.filter(q=>!q.shared);
    for (const q of result.events) questions.push({...q,shared:true});
    for (const q of questions) {
      const base = DEFAULT_QUESTIONS[q.id-2];
      q.mnemonic = appState.customMnemonics?.[q.year] || words[q.year] ||
        (base?.event===q.event ? base.mnemonic : q.mnemonic);
    }
    if (currentQuestion && !byId('card-front').classList.contains('illustrated')) {
      byId('feedback-left').textContent = currentQuestion.mnemonic || '-';
    }
  }

  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function button(label, handler, cls) {
    const b=node('button',label,cls);
    b.type='button';
    b.onclick=handler;
    return b;
  }
  function logout() {
    const old=token;
    token='';
    clearTimeout(timer);
    revision++;
    const panel=byId('shared-inbox');
    if (panel) { panel.close(); panel.remove(); }
    if (old) call('/auth/v1/logout?scope=local',{},old).catch(()=>{});
  }
  window.addEventListener('pagehide',logout);

  async function login(email,password) {
    const session=await call('/auth/v1/token?grant_type=password',{email,password});
    const jwt=session.access_token;
    const expires=Date.now()+900000;
    let first;
    try {
      first=await rpc('inbox',{bucket:'pending'},jwt);
      if (!byId('admin-login').open) throw Error('Closed');
    } catch(e) {
      call('/auth/v1/logout?scope=local',{},jwt).catch(()=>{});
      throw e;
    }
    token=jwt;
    timer=setTimeout(()=>{logout();showToast('15분이 지나 로그아웃되었습니다.');},expires-Date.now());
    byId('admin-login').close();
    openInbox(first);
  }
  function openInbox(first) {
    const dialog=node('dialog');
    dialog.id='shared-inbox';
    dialog.setAttribute('aria-label','통합 요청함');
    const head=node('div',undefined,'hg-row');
    head.append(node('h2','통합 요청함'),button('로그아웃',logout));
    const tabs=node('div',undefined,'hg-row');
    const list=node('div',undefined,'hg-list');
    const status=node('p');
    status.setAttribute('role','status');
    let bucket='pending';
    const wait=button('처리 대기',()=>load('pending'));
    const done=button('처리 기록',()=>load('history'));
    tabs.append(wait,done,button('새로고침',()=>load(bucket)));
    dialog.append(head,tabs,status,list);
    document.body.append(dialog);
    dialog.oncancel=e=>{e.preventDefault();logout()};
    dialog.showModal();
    function fail(err) {
      if ([401,403].includes(err.status)) { logout(); showToast('관리자 로그인이 필요합니다.'); }
      else status.textContent='처리하지 못했습니다. 새로고침 후 다시 시도해 주세요.';
    }
    async function load(next,before=null) {
      const stamp=++revision;
      status.textContent='불러오는 중…';
      try {
        const rows=await rpc('inbox',{bucket:next,before_id:before},token);
        if (stamp!==revision) return;
        bucket=next;
        render(rows,!!before);
      } catch(e) { if(stamp===revision) fail(e); }
    }
    function render(rows,append=false) {
      wait.setAttribute('aria-pressed',String(bucket==='pending'));
      done.setAttribute('aria-pressed',String(bucket==='history'));
      if(!append) {list.replaceChildren();list.scrollTop=0;}
      list.querySelector('.hg-more')?.remove();
      status.textContent='';
      if (!rows.length && !append) status.textContent='표시할 요청이 없습니다.';
      for (const r of rows) {
        const card=node('article');
        const title=node('div',undefined,'hg-row');
        title.append(node('strong',names[r.kind]+' · '+states[r.status]),
          node('small',new Date(r.created_at).toLocaleDateString('ko-KR')));
        card.append(title,node('b',[formatQuizYear(r.yr),r.region,r.event].filter(Boolean).join(' · ')));
        if (r.kind==='image') {
          if(availableImages.has(r.image)) {
            const img=node('img'); img.alt='수정 대상';img.loading='lazy';
            img.src='images/'+encodeURIComponent(r.image);card.append(img);
          }
          card.append(node('small',r.image),node('p',r.detail || '요청 내용 미입력'));
        } else card.append(node('p','연상어  '+(r.original||'-')+(r.suggestion?' → '+r.suggestion:'')));
        const input=node('input');
        const word=['request','direct_report'].includes(r.kind);
        if(word && r.status==='pending') {
          input.value=r.suggestion;input.placeholder='승인할 연상어';input.maxLength=20;
          input.setAttribute('aria-label','승인할 연상어');card.append(input);
        }
        async function review(decision) {
          if (word && decision==='approved' && !input.value.trim()) {input.focus();return;}
          if (decision==='delete' && !confirm('이 요청을 삭제할까요? 승인된 변경 사항도 철회됩니다.')) return;
          if (decision==='approved' && !confirm('검토한 내용을 모든 사용자에게 공개할까요?')) return;
          if (card.inert) return;
          card.inert=true;
          try {
            await rpc('review',{request_id:r.id,decision,replacement:word?input.value.trim():null},token);
            if(!token)return;
            await load(bucket);
            sync().catch(()=>{status.textContent='처리되었습니다. 변경 사항은 다음 접속 시 반영됩니다.'});
          } catch(e){fail(e);} finally {card.inert=false;}
        }
        const actions=node('div',undefined,'hg-row');
        if(r.status==='pending') {
          actions.append(r.kind==='image'?button('처리 완료',()=>review('completed'),'primary'):
            button('승인',()=>review('approved'),'primary'),button('반려',()=>review('rejected')));
        }
        actions.append(button('삭제',()=>review('delete'),'danger'));
        card.append(actions);
        list.append(card);
      }
      if(rows.length===50)list.append(button('더 보기',()=>load(bucket,rows.at(-1).id),'hg-more'));
    }
    render(first);
  }
  return {send,sync,login,word:year=>words[year]};
})();
