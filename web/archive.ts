// ZIP interchange for Markdown, CSV and media. Files are read as blobs, never extracted to paths.
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const limit=0xffffffff
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1
  return n>>>0
})
function update(crc,data){
  for(let i=0;i<data.length;i++)crc=(crc>>>8)^crcTable[(crc^data[i])&255]
  return crc
}
function ensure(ok,reason='ZIP 文件不完整或格式不支持'){
  if(!ok)throw Error(reason)
}
function stopIfCancelled(signal){
  if(signal?.aborted)throw new DOMException('已取消','AbortError')
}
export function filePath(name){
  const path=String(name).replaceAll('\\','/').normalize('NFC')
  const items=path.split('/')
  ensure(path.length<=4096&&items.length<=128&&!/^[\w+-]+:|[\u0000-\u001f]/.test(path)&&
    items.every(x=>x!==''&&x!=='.'&&x!=='..'),'压缩包中有无效路径')
  return path
}
const visible=name=>!name.split('/').some(x=>x[0]==='.'||x==='__MACOSX')
const readView=async(blob,position,len)=>{
  ensure(position>=0&&len>=0&&position+len<=blob.size)
  return new DataView(await blob.slice(position,position+len).arrayBuffer())
}
function validatePaths(sources){
  const names=new Set()
  for(const source of sources){
    ensure(!names.has(source.path),'有重复文件路径 '+source.path)
    names.add(source.path)
  }
  return sources
}
export function directoryFiles(files){
  const sources=[]
  for(const file of files){
    const path=filePath(file.webkitRelativePath||file.name)
    if(visible(path))sources.push({path,size:file.size,read:async()=>file})
  }
  return validatePaths(sources)
}
export async function readZip(file){
  const offset=Math.max(0,file.size-65557)
  const tail=await readView(file,offset,file.size-offset)
  let end=tail.byteLength-22
  while(end>=0&&(tail.getUint32(end,true)!==0x06054b50||end+22+tail.getUint16(end+20,true)!==tail.byteLength))end--
  ensure(end>=0)
  const n=tail.getUint16(end+10,true),len=tail.getUint32(end+12,true),start=tail.getUint32(end+16,true)
  ensure(tail.getUint32(end+4,true)===0&&tail.getUint16(end+8,true)===n,'多卷压缩包请先解压，再导入文件夹')
  ensure(n<65535&&start<limit&&len<limit,'ZIP64 请先解压，再选择导入文件夹')
  ensure(len<=64*1024*1024&&start+len<=offset+end)
  const dir=await readView(file,start,len),files=[]
  for(let index=0,cursor=0;index<n;index++){
    ensure(cursor+46<=len&&dir.getUint32(cursor,true)===0x02014b50)
    const u16=i=>dir.getUint16(cursor+i,true),u32=i=>dir.getUint32(cursor+i,true)
    const flags=u16(8),method=u16(10),crc=u32(16),packed=u32(20),size=u32(24)
    const nameLen=u16(28),step=46+nameLen+u16(30)+u16(32),local=u32(42)
    ensure(cursor+step<=len&&local+30<=start)
    ensure(size<limit&&packed<limit,'ZIP64 请先解压，再选择导入文件夹')
    ensure(!(flags&1),'请先自行解压加密文件，再选择导入文件夹')
    const name=dec.decode(new Uint8Array(dir.buffer,cursor+46,nameLen))
    cursor+=step
    if(name.endsWith('/'))continue
    const path=filePath(name)
    if(!visible(path))continue
    async function read(signal){
      stopIfCancelled(signal)
      const header=await readView(file,local,30)
      ensure(header.getUint32(0,true)===0x04034b50&&header.getUint16(8,true)===method)
      const first=local+30+header.getUint16(26,true)+header.getUint16(28,true)
      ensure(first+packed<=start)
      const bytes=file.slice(first,first+packed)
      let stream=bytes.stream()
      if(method===8){
        try{stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))}
        catch{throw Error('此浏览器无法解压。可以解压后导入文件夹。')}
      }else ensure(method===0&&size===packed,'请先解压，再选择导入文件夹')
      let checksum=0xffffffff,total=0
      const checked=stream.pipeThrough(new TransformStream({
        transform(chunk,controller){
          stopIfCancelled(signal)
          total+=chunk.byteLength
          ensure(total<=size)
          checksum=update(checksum,chunk)
          if(method!==0)controller.enqueue(chunk)
        }
      }))
      const data=await new Response(checked).blob()
      ensure(total===size&&((checksum^0xffffffff)>>>0)===crc,'文件校验失败 '+path)
      return method===0?bytes:data
    }
    files.push({path,size,read})
  }
  return validatePaths(files)
}
async function checksum(blob,signal){
  const reader=blob.stream().getReader()
  let crc=0xffffffff
  try{
    while(true){
      stopIfCancelled(signal)
      const {done,value}=await reader.read()
      if(done)return (crc^0xffffffff)>>>0
      crc=update(crc,value)
    }
  }finally{reader.releaseLock()}
}
// Use ZIP Store so media stays as zero-copy blob slices in supporting browsers.
export async function writeZip(entries,progress,signal){
  const files=[],central=[],seen=new Set()
  let offset=0,dirSize=0
  const large='ZIP 超过 4 GiB 或文件数量过多。请使用完整 .ink 备份。'
  ensure(entries.length<65535,large)
  const date=new Date()
  const dateBits=((Math.max(1980,date.getFullYear())-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate()
  const timeBits=(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1)
  for(const [i,entry] of entries.entries()){
    stopIfCancelled(signal)
    const path=filePath(entry.path),name=enc.encode(path)
    ensure(name.length<65535&&!seen.has(path),'重复或无效的文件名 '+path)
    seen.add(path)
    progress?.(i,entries.length,path)
    const blob=typeof entry.data==='function'?await entry.data():entry.data instanceof Blob?entry.data:new Blob([entry.data])
    ensure(blob instanceof Blob&&offset+30+name.length+blob.size<limit,large)
    const crc=await checksum(blob,signal)
    const local=new DataView(new ArrayBuffer(30)),record=new DataView(new ArrayBuffer(46))
    local.setUint32(0,0x04034b50,true)
    local.setUint16(4,20,true)
    local.setUint16(6,0x800,true)
    local.setUint16(10,timeBits,true)
    local.setUint16(12,dateBits,true)
    local.setUint32(14,crc,true)
    local.setUint32(18,blob.size,true)
    local.setUint32(22,blob.size,true)
    local.setUint16(26,name.length,true)
    record.setUint32(0,0x02014b50,true)
    record.setUint16(4,20,true)
    new Uint8Array(record.buffer,6,26).set(new Uint8Array(local.buffer,4,26))
    record.setUint32(42,offset,true)
    files.push(local,name,blob)
    central.push(record,name)
    offset+=30+name.length+blob.size
    dirSize+=46+name.length
  }
  ensure(offset+dirSize+22<limit,large)
  const end=new DataView(new ArrayBuffer(22))
  end.setUint32(0,0x06054b50,true)
  end.setUint16(8,entries.length,true)
  end.setUint16(10,entries.length,true)
  end.setUint32(12,dirSize,true)
  end.setUint32(16,offset,true)
  return new Blob([...files,...central,end],{type:'application/zip'})
}
