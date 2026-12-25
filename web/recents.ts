// Defer only clicks in Recents. A later navigation always supersedes the pending visit.
export function recentTracker(preferences,isCurrent,onPromoted){
  let timer
  return (id,fromRecents=false)=>{
    clearTimeout(timer)
    if(!id||preferences.recent[0]===id)return
    const promote=()=>{
      if(fromRecents&&!isCurrent(id))return
      preferences.recent=[id,...preferences.recent.filter(other=>other!==id)].slice(0,35)
      onPromoted(id,fromRecents)
    }
    if(fromRecents)timer=setTimeout(promote,3000)
    else promote()
  }
}

// Move existing elements instead of rendering the editor or the rest of the sidebar.
export function moveRecent(list,id){
  if(!list)return
  const rows=Array.from(list.children) as HTMLElement[]
  const index=rows.findIndex(row=>row.dataset.page===id)
  if(index<=0)return
  const item=rows[index],affected=rows.slice(0,index+1)
  const animate=typeof item.animate==='function'&&!document.hidden&&
    !document.documentElement?.hasAttribute('data-still')&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&item.getClientRects().length>0
  const positions=animate?affected.map(row=>row.getBoundingClientRect().top):[]
  const focused=document.activeElement
  const scroller=list.closest('.side-list'),top=scroller?.scrollTop
  list.prepend(item)
  if(scroller)scroller.scrollTop=top
  if(item.contains(focused)&&focused!==document.activeElement)(focused as HTMLElement).focus({preventScroll:true})
  if(!animate)return
  const offsets=affected.map((row,i)=>positions[i]-row.getBoundingClientRect().top)
  const timing={duration:360,easing:'cubic-bezier(.24,.72,.25,1)'}
  affected.forEach((row,i)=>{
    if(!offsets[i])return
    row.animate([{transform:'translateY('+offsets[i]+'px)'},{transform:'translateY(0)'}],timing)
  })
}
