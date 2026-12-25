import {block,uid,trashed} from './model.js'

// File objects, blob URLs and changing percentages stay in memory, outside the notebook.
export function placeUploads(page: any, at: any, entries: any, {target,before=false}: any = {}){
  const blocks=page.blocks
  const anchor=blocks[at]
  if(target&&(!anchor||anchor.id!==target||entries.length!==1))throw Error('上传位置已改变')
  const style: any={depth:anchor?.depth||0}
  if(anchor?.columns)Object.assign(style,{columns:anchor.columns,side:anchor.side})
  const blank=b=>b?.type==='text'&&(!b.html||b.html==='<br>')
  let cursor=at+Number(!before&&!blank(anchor))
  if(target){
    const resuming=!!anchor.upload
    anchor.upload=entries[0].marker
    cursor=at+1
    if(anchor.media||resuming)return null
  }else{
    cursor=Math.max(0,Math.min(blocks.length,cursor))
    const slots=entries.map(({kind,marker})=>block(kind,'',{...style,upload:marker}))
    blocks.splice(cursor,0,...slots)
    cursor+=slots.length
  }
  const next=blocks[cursor]
  if(blank(next)&&next.columns===style.columns&&next.side===style.side&&(next.depth||0)===style.depth)return next
  const line=block('text','',style)
  blocks.splice(cursor,0,line)
  return line
}

export function uploadEntry(file,kind){
  return {kind,marker:{id:uid(),name:file.name,size:file.size}}
}

// Look up the current block by transfer ID. Its page, object identity or index may have changed.
export function findUploads(doc,includeTrash=false){
  const found=[]
  for(const p of Object.values<any>(doc.pages)){
    for(const b of p.blocks){
      if(b.upload?.id&&(includeTrash||!trashed(doc,p)))found.push({p,b})
    }
  }
  return found
}
export function applyUploads(doc,results){
  if(!results.size)return []
  const updated=[]
  for(const {p,b} of findUploads(doc,true)){
    const result=results.get(b.upload.id)
    if(!result)continue
    b.media=result.media
    b.type=result.kind
    delete b.upload
    updated.push({p,b})
  }
  return updated
}
