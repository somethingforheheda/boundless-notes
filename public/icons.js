// Single-stroke, currentColor icons on a 24-pixel grid.
const paths={
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',x:'M6 6l12 12M18 6L6 18',check:'M4 12l5 5L20 6',
  right:'M9 5l7 7-7 7',left:'M15 5l-7 7 7 7',up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
  arrowUpRight:'M5 19 19 5M6 5h13v13',arrow:'M4 12h16m-6-6 6 6-6 6',back:'M20 12H4m6 6-6-6 6-6',
  both:'M6 3v18m12 0V3M2 7l4-4 4 4m4 10 4 4 4-4',
  panel:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM9 4v16',
  collapse:'M12 6l-6 6 6 6m7-12-6 6 6 6',expand:'M12 6l6 6-6 6M5 6l6 6-6 6',
  home:'M3 10 11 3.8a1.7 1.7 0 0 1 2 0l8 6.2v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z',
  inbox:'M2 12 6 5h12l4 7v6q0 2-2 2H4q-2 0-2-2Zm0 0h6l2 3h4l2-3h6',
  edit:'M12 3H6q-3 0-3 3v12q0 3 3 3h12q3 0 3-3v-6M10 14l1-4L19 2l3 3-8 8Z',
  pen:'M4 16 17 3l4 4L8 20l-5 1Zm10-10 4 4',
  library:'M3 4v16M7 4v16m3-15 4-1 6 15-4 1Z',
  book:'M12 6c-2-2-6-3-10-2v15c4-1 8 0 10 2 2-2 6-3 10-2V4c-4-1-8 0-10 2Zm0 0v15',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  star:'m12 2 3 6.6 7 .8-5.2 4.8 1.4 7-6.2-3.5-6.2 3.5 1.4-7L2 9.4l7-.8Z',
  link:'M10 14l4-4m-2-4 2-2a4.3 4.3 0 1 1 6 6l-4 4a4 4 0 0 1-5 1m1 3-2 2a4.3 4.3 0 1 1-6-6l4-4a4 4 0 0 1 5-1',
  unlink:'M9 5l1 2M5 9l2 1m8 9-1-2m5-2-2-1m-4-7 3-3a3 3 0 1 1 4 4l-3 3M7 13l-3 3a3 3 0 1 0 4 4l3-3',
  lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',
  unlock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0m-4 8v2',
  page:'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm7 0v6h6M8 13h7m-7 4h7',
  blank:'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm7 0v6h6',
  addPage:'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm7 0v6h6m-7 4v6m-3-3h6',
  duplicate:'M9 8h10q2 0 2 2v10H9ZM16 8V4H4v12h5',
  trash:'M3 6h18m-15 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2',
  history:'M3 10a9 9 0 1 1 1.5 7m-2-13v6h6m3.5-4v6l4 2',
  undo:'M3 10h12a6 6 0 0 1 0 12h-4M9 4l-6 6 6 6',
  redo:'M21 10H9a6 6 0 0 0 0 12h4M15 4l6 6-6 6',
  upload:'M12 16V3m-5 5 5-5 5 5M3 15v6h18v-6',
  download:'M12 3v13m-5-5 5 5 5-5M3 16v5h18v-5',
  external:'M11 4H4v16h16v-7M13 3h8v8m0-8L10 14',
  maximize:'M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7',
  minimize:'M20 4l-6 6m6 0h-6V4M4 20l6-6m-6 0h6v6',
  panelRight:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm10 0v16',
  table:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM2 9h20M2 14.5h20M11 4v16',
  board:'M3 4h5v16H3zm7 0h5v10h-5zm7 0h5v13h-5z',
  gallery:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  list:'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
  calendar:'M4 5h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V6q0-1 1-1ZM7 2v5m10-5v5M3 10h18M7 14h1m4 0h1m4 0h.2M7 17.5h1m4 0h1',
  timeline:'M3 3v18M7 5h9v3H7zm3 7h11v3H10zm-3 6h6v3H7z',
  chart:'M3 3v18h18M8 15v-5m5 5V4m5 11V8',
  form:'M6 5H3v16h18V5h-4M8 3h8v4H8zm0 9h8m-8 4h5',
  filter:'M3 6.5h18M6 12h12M9 17.5h6',
  sort:'M7 4v16m-4-5 4 5 4-5M17 20V4m-4 5 4-5 4 5',
  asc:'M5 4v16m-3-4 3 4 3-4m3-11h10m-10 6h7m-7 6h4',
  desc:'M5 20V4M2 8l3-4 3 4m3 1h10m-10 6h7m-7 5h4',
  settings:'M2 7h11m5 0h4m-20 10h4m5 0h11M18 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM11 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  group:'M3 4h18v6H3zm0 10h18v6H3z',
  freeze:'M12 2v20M3.5 7l17 10m-17 0 17-10M9 4l3 3 3-3M9 20l3-3 3 3M3 11l4-2-1-4m12 14-1-4 4-2',
  wrap:'M3 6h18M3 12h14a3 3 0 1 1 0 6h-4m2-2-2 2 2 2M3 18h5',
  eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hidden:'M3 3l18 18M10 5q7-1 12 7l-3 4M6 7l-4 5q6 9 14 6',
  sigma:'M19 6V4H5l7 8-7 8h14v-2',
  hash:'M10 3 6 21M18 3l-4 18M4 9h17M3 15h17',
  select:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-13-2h8l-4 5Z',
  multi:'M10 6h11M10 12h11M10 18h11M3 5l1.5 1.5L7 4M3 11l1.5 1.5L7 10M3 17l1.5 1.5L7 16',
  status:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7a5 5 0 0 1 0 10Z',
  text:'M3 5h18M3 10h18M3 15h18M3 20h11',
  checkSquare:'M4 4h16v16H4zM8 12l3 3 5-6',
  mail:'M3 5h18v14H3ZM3 6l9 7 9-7',
  phone:'M4 3h5l2 5-3 2q2 4 6 6l2-3 5 2v5C12 23 1 12 4 3Z',
  clip:'M9 14l7-7a2 2 0 1 1 3 3L9 20a4 4 0 1 1-6-6L14 3a5 5 0 0 1 7 7L11 20',
  image:'M3 4h18v16H3ZM3 16l5-5 5 5 3-3 5 5M16 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z',
  video:'M3 5h12v14H3zm12 5 6-4v12l-6-4',
  audio:'M9 17V6l11-3v12M9 17a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0Zm11-2a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0Z',
  play:'M6 4v16l14-8Z',code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 4l-4 16',
  quote:'M4 6h6v7q0 5-6 5l3-5H4zm10 0h6v7q0 5-6 5l3-5h-3z',
  divider:'M2 12h20',
  smile:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM8 14q4 5 8 0M9 9v1m6-1v1',
  comment:'M4 17a9 8 0 1 1 5 3L3 21ZM8 10h8m-8 4h5',
  bulb:'M9 17c0-5-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9ZM10 21h4',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 3l-1 2m0 3v.2',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6m0-10v.1',
  moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Zm-5-9V1m0 22v-2M3 12H1m22 0h-2M5 5 4 4m16 16-1-1M5 19l-1 1M20 4l-1 1',
  monitor:'M3 4h18v13H3zM8 21h8m-4 0v-4',
  server:'M3 4h18v6H3Zm0 10h18v6H3ZM7 7h1m-1 10h1',
  palette:'M4 17a10 10 0 0 1 11-15c7 2 9 12 3 12h-4q-3 0-1 4c1 5-6 3-9-1ZM7 9v.5m4-4v.5m5 1v.5M7 14v.5',
  language:'M2 6h13M8 3v3M4 9q2 5 8 8m0-11Q10 15 3 18m9 3 5-13 5 13m-8-4h6',
  refresh:'M20 11a8 8 0 0 0-15-3M4 3v6h6m-6 4a8 8 0 0 0 15 3m1 5v-6h-6',
  alert:'M12 3 2 21h20ZM12 9v5m0 3v.5',
  corner:'M5 4v12h14m-5-5 5 5-5 5',
  alignLeft:'M3 5h18M3 12h12M3 19h16',alignCenter:'M3 5h18M6 12h12M4 19h16',alignRight:'M3 5h18M9 12h12M5 19h16',
  archive:'M2 3h20v5H2Zm2 5v12h16V8m-11 4h6',
  grid:'M4 3h5v5H4zm11 0h5v5h-5zM4 15h5v5H4zm11 0h5v5h-5z',
  sortDown:'M12 3v18m-6-6 6 6 6-6',sortUp:'M12 21V3M6 9l6-6 6 6'
}
const symbols={type:'Aa',id:'ID',h1:'H₁',h2:'H₂',h3:'H₃',number:'1.',at:'@',bold:'B',italic:'I',underline:'U',strikeThrough:'S',font:'A',paragraph:'T'}
export function icon(name,size=18){
  if(name instanceof Node)return name
  if(symbols[name]&&Object.hasOwn(symbols,name)){
    const span=document.createElement('span')
    span.className='symbol sym-'+name
    span.style.fontSize=(size*(name==='type'?.8:.88))+'px'
    span.textContent=symbols[name];span.setAttribute('aria-hidden','true')
    return span
  }
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  for(const [k,v] of Object.entries({width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'ic i-'+name}))svg.setAttribute(k,v)
  if(['more','grip','bullet'].includes(name)){
    for(const x of name==='grip'?[9,15]:name==='bullet'?[12]:[4,12,20])for(const y of name==='grip'?[5,12,19]:[12]){
      const c=document.createElementNS(svg.namespaceURI,'circle')
      c.setAttribute('cx',x);c.setAttribute('cy',y);c.setAttribute('r',name==='bullet'?3:name==='more'?2:1.85)
      c.setAttribute('stroke','none');c.setAttribute('fill','currentColor');svg.append(c)
    }
  }else{
    const path=document.createElementNS(svg.namespaceURI,'path')
    path.setAttribute('d',paths[name]||paths.blank)
    if(name==='select')path.setAttribute('fill-rule','evenodd')
    svg.append(path)
    if(name==='select') {
      const tri=document.createElementNS(svg.namespaceURI,'path');tri.setAttribute('d','M8 10h8l-4 5Z');tri.setAttribute('fill','currentColor');svg.append(tri)
    }
  }
  return svg
}
