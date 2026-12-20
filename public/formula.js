// A small expression interpreter. No scripting or access to host objects.
const reference=Symbol('page')
export const pageReference=(id,name)=>({[reference]:true,id,name})
const scalar=x=>x==null?'':Array.isArray(x)?x.map(scalar).join(', '):typeof x==='object'?
  (x.start?[x.start,x.end].filter(Boolean).join(' → '):x.name||''):String(x)
const compareValue=x=>x?.[reference]?x.name:x?.start??x
const equal=(x,y)=>x?.[reference]&&y?.[reference]?x.id===y.id:compareValue(x)===compareValue(y)
const number = x => {
  let n = Number(x)
  if (!Number.isFinite(n)) throw Error('需要数字')
  return n
}
const asList = v => Array.isArray(v) ? v : [v]
const dateOnly=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)
const dateValue = v => {
  v=v?.start??v
  const d = new Date(dateOnly(v)?v+'T00:00:00':v)
  if (!Number.isFinite(+d)) throw Error('日期无效')
  return d
}
function calendarDate(d) {
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map((x,i)=>i?String(x).padStart(2,'0'):x).join('-')
}
function dateShift(raw,n,unit='days') {
  const d=dateValue(raw),kind=String(unit).replace(/s$/,'')
  n=number(n)
  if(['year','quarter','month'].includes(kind)){
    const day=d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth()+n*(kind==='year'?12:kind==='quarter'?3:1))
    d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
  }else if(kind==='week'||kind==='day')d.setDate(d.getDate()+n*(kind==='week'?7:1))
  else if(kind==='hour')d.setHours(d.getHours()+n)
  else if(kind==='minute')d.setMinutes(d.getMinutes()+n)
  else if(kind==='second')d.setSeconds(d.getSeconds()+n)
  else throw Error('日期单位无效')
  if(!Number.isFinite(+d))throw Error('日期无效')
  if(dateOnly(raw?.start??raw)&&!['hour','minute','second'].includes(kind))return calendarDate(d)
  return d.toISOString()
}
function weekNumber(v){
  const x=dateValue(v),d=new Date(Date.UTC(x.getFullYear(),x.getMonth(),x.getDate()))
  d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7))
  return Math.ceil(((d-Date.UTC(d.getUTCFullYear(),0,1))/86400000+1)/7)
}
function joinValues(a,sep=','){
  sep=scalar(sep)
  const list=asList(a)
  if(Math.max(list.length-1,0)*sep.length>30000)throw Error('结果过长')
  return list.map(scalar).join(sep)
}
const sortList=a=>[...asList(a)].sort((x,y)=>typeof x==='number'&&typeof y==='number'?x-y:scalar(x).localeCompare(scalar(y),'zh-CN',{numeric:true}))
const fns = {
  if:(cond,yes,no)=>cond?yes:no,
  ifs:(...a)=>{for(let i=0;i<a.length;i+=2)if(i===a.length-1||a[i]) return i===a.length-1?a[i]:a[i+1];return ''},
  and:(...a)=>a.every(Boolean), or:(...a)=>a.some(Boolean), not:v=>!v,
  empty:x=>x==null||x===0||x===false||x===''||(Array.isArray(x)&&!x.length),
  format:scalar, toNumber:number, length:x=>Array.isArray(x)?x.length:[...scalar(x)].length,
  lower:x=>scalar(x).toLowerCase(),upper:x=>scalar(x).toUpperCase(),trim:x=>scalar(x).trim(),
  substring:(x,a,b)=>scalar(x).substring(a,b),slice:(x,a,b)=>(x??'').slice(a,b),
  replace:(x,a,b)=>scalar(x).replace(scalar(a),()=>scalar(b)),
  replaceAll:(x,a,b)=>{if(scalar(x).length*scalar(b).length>1000000)throw Error('结果过长');return scalar(x).replaceAll(scalar(a),()=>scalar(b))},
  contains:(x,a)=>scalar(x).includes(scalar(a)),includes:(x,a)=>Array.isArray(x)?x.some(y=>equal(y,a)):scalar(x).includes(scalar(a)),
  equal,unequal:(x,y)=>!equal(x,y),
  repeat:(x,n)=>{x=scalar(x);n=Math.trunc(number(n));if(n<0||n>30000||n*x.length>30000)throw Error('结果过长');return x.repeat(n)},
  concat:(...a)=>a.some(Array.isArray)?a.flat():a.map(scalar).join(''),
  split:(x,sep)=>scalar(x).split(sep),join:joinValues,
  at:(a,n)=>asList(a).at(number(n)),sort:sortList,reverse:a=>[...asList(a)].reverse(),flat:a=>asList(a).flat(),
  first:a=>asList(a)[0], last:a=>asList(a).at(-1),unique:a=>[...new Map(asList(a).map(x=>[x?.[reference]?x.id:x,x])).values()],
  sign:x=>Math.sign(number(x)),cbrt:x=>Math.cbrt(number(x)),pi:()=>Math.PI,exp:x=>Math.exp(number(x)),
  log10:x=>Math.log10(number(x)),log2:x=>Math.log2(number(x)),ln:x=>Math.log(number(x)),
  median:(...a)=>{const list=a.flat().map(number).sort((x,y)=>x-y),mid=Math.floor(list.length/2)
    return !list.length?'':list.length%2?list[mid]:(list[mid-1]+list[mid])/2},
  abs:x=>Math.abs(number(x)),round:(x,n=0)=>{const p=10**Math.min(12,Math.max(-12,n));return Math.round(number(x)*p)/p},
  floor:x=>Math.floor(number(x)),ceil:x=>Math.ceil(number(x)),sqrt:x=>Math.sqrt(number(x)),
  pow:(a,b)=>number(a)**number(b),mod:(a,b)=>number(a)%number(b),
  min:(...a)=>Math.min(...a.flat().map(number)),max:(...a)=>Math.max(...a.flat().map(number)),
  sum:(...a)=>a.flat().reduce((prev,curr)=>prev+number(curr),0),
  mean:(...a)=>fns.sum(...a)/a.flat().length,add:(a,b)=>number(a)+number(b),
  subtract:(a,b)=>number(a)-number(b),multiply:(a,b)=>number(a)*number(b),divide:(a,b)=>number(a)/number(b),
  now:()=>new Date().toISOString(),today:()=>calendarDate(new Date()),
  dateRange:(start,end)=>({start:start?.start??start,end:end?.end??end?.start??end}),
  dateStart:x=>x?.start??x,dateEnd:x=>x?.end||x?.start||x,
  fromTimestamp:x=>new Date(Math.floor(number(x)/60000)*60000).toISOString(),
  week:weekNumber,hour:x=>dateValue(x).getHours(),minute:x=>dateValue(x).getMinutes(),
  year:x=>dateValue(x).getFullYear(),month:x=>dateValue(x).getMonth()+1,
  date:x=>dateValue(x).getDate(),day:x=>dateValue(x).getDay()||7,
  timestamp:x=>dateValue(x).getTime(),parseDate:x=>dateOnly(x)?calendarDate(dateValue(x)):dateValue(x).toISOString(),
  dateAdd:dateShift,dateSubtract:(d,n,u)=>dateShift(d,-number(n),u),
  dateBetween:(x,y,u='days')=>{
    const a=dateValue(x),b=dateValue(y)
    const delta=(a.getFullYear()-b.getFullYear())*12+a.getMonth()-b.getMonth()
    if(['years','quarters','months'].includes(u)){
      const shifted=dateValue(dateShift(b,delta,'months'))
      const months=delta-(delta>0&&a<shifted?1:delta<0&&a>shifted?-1:0)
      return Math.trunc(months/(u==='years'?12:u==='quarters'?3:1))||0
    }
    const ms=a-b+(['weeks','days'].includes(u)?(b.getTimezoneOffset()-a.getTimezoneOffset())*60000:0)
    return Math.trunc(ms/({seconds:1000,minutes:60000,hours:3600000,days:86400000,weeks:604800000}[u]||86400000))||0
  },
  formatDate:(x,fmt='YYYY-MM-DD')=>{
    const d=dateValue(x),pad=n=>String(n).padStart(2,'0')
    const p={YYYY:d.getFullYear(),MM:pad(d.getMonth()+1),DD:pad(d.getDate()),HH:pad(d.getHours()),mm:pad(d.getMinutes()),ss:pad(d.getSeconds()),M:d.getMonth()+1,D:d.getDate()}
    p.Y=p.YYYY;p.YY=String(p.YYYY).slice(-2);p.H=d.getHours();p.h=p.H%12||12;p.hh=pad(p.h);p.A=p.H<12?'AM':'PM'
    p.d=d.getDay();p.W=weekNumber(d)
    return String(fmt).replace(/\[([^\]]*)\]|YYYY|YY|Y|MMMM|MMM|MM|DD|HH|hh|mm|ss|dddd|ddd|M|D|H|h|A|d|W/g,(k,quoted)=>{
      if(quoted!==undefined)return quoted
      if(k.length>=3&&/^[Md]/.test(k))return d.toLocaleDateString('en-US',{[k[0]==='M'?'month':'weekday']:k.length===4?'long':'short'})
      return p[k]
    })
  },
  formatNumber:(x,format='number',digits=2)=>{
    const fmt=String(format).toUpperCase(),n=Math.max(0,Math.min(12,Math.floor(number(digits))))
    const opts={minimumFractionDigits:n,maximumFractionDigits:n}
    if(/^[A-Z]{3}$/.test(fmt)){opts.style='currency';opts.currency=fmt}
    else if(fmt==='PERCENT')opts.style='percent'
    return number(x).toLocaleString('en-US',opts)
  }
}
const levels={'or':1,'||':1,'and':2,'&&':2,'==':3,'!=':3,'===':3,'!==':3,'=':3,'>':4,'<':4,'>=':4,'<=':4,
  '+':5,'-':5,'*':6,'/':6,'%':6,'^':7,'**':7}
function binary(op,a,b){
  switch(op){
    case '+': return Array.isArray(a)&&Array.isArray(b)?[...a,...b]:typeof a==='string'||typeof b==='string'?scalar(a)+scalar(b):number(a)+number(b)
    case '-': return number(a)-number(b)
    case '*': return number(a)*number(b)
    case '/': return number(a)/number(b)
    case '%': return number(a)%number(b)
    case '^':case '**': return number(a)**number(b)
    case '=':case '==':case '===':return equal(a,b)
    case '!=':case '!==':return !equal(a,b)
    case '>':return compareValue(a)>compareValue(b)
    case '<':return compareValue(a)<compareValue(b)
    case '>=':return compareValue(a)>=compareValue(b)
    case '<=':return compareValue(a)<=compareValue(b)
  }
  throw Error('运算符无效')
}
const iterators=['map','filter','find','findIndex','every','some']
const cache=new Map()
export const functionNames=[...new Set(['if','ifs','empty','prop','let','lets','map','filter','sum','length','id',...iterators,...Object.keys(fns)])]
function check(result){
  let capacity=30000
  function measure(v){
    if(typeof v==='number'&&!Number.isFinite(v))throw Error('计算结果无效')
    capacity-=typeof v==='string'?v.length+1:1
    if(capacity<0)throw Error('结果过长')
    if(Array.isArray(v))v.forEach(measure)
    else if(v?.[reference])measure(v.name)
    else if(v&&typeof v==='object'){
      if(v.start!=null)measure(v.start)
      if(v.end!=null)measure(v.end)
    }
  }
  measure(result)
  return result
}
function lookup(env,key){
  for(let scope=env;scope;scope=scope.parent)if(Object.hasOwn(scope.vars,key))return scope.vars[key]
  return check(env.get(key))
}
function scope(env,vars){
  return {get:env.get,vars,parent:env,id:env.id,budget:env.budget}
}
function tick(env){
  if(--env.budget.left<0)throw Error('公式计算量过大')
}
export function compileFormula(source){
  source=String(source||'').trim().replace(/^=/,'').trim()
  if(cache.has(source))return cache.get(source)
  if(!source)return ()=>''
  if(source.length>2000)throw Error('公式过长')
  const token=/\s*(?:(\d*\.?\d+(?:[eE][+-]?\d+)?)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|([\p{L}_][\p{L}_\d]*)|(>=|<=|===|!==|==|!=|&&|\|\||\*\*|[+\-*/%^=<>!?:.,()[\]]))/uy
  const tokens=[]
  let pos=0
  while(pos<source.length){
    token.lastIndex=pos
    let m=token.exec(source)
    if(!m)throw Error('无法识别 '+source.slice(pos,pos+10))
    tokens.push(m[1]?{literal:+m[1]}:m[2]?{literal:m[2].slice(1,-1).replace(/\\(.)/g,(_,c)=>c==='n'?'\n':c==='t'?'\t':c)}:m[3]||m[4])
    pos=token.lastIndex
    if(tokens.length>440)throw Error('公式过长')
  }
  let i=0
  const eat=t=>tokens[i]===t&&++i
  function need(t){if(!eat(t))throw Error('缺少 '+t)}
  function args(end){
    const list=[]
    if(!eat(end)){
      do{list.push(expr())}while(eat(','))
      need(end)
    }
    return list
  }
  function call(name,list) {
    const arity=n=>{if(list.length!==n)throw Error(name+' 需要 '+n+' 个参数')}
    if(name==='id'){
      if(list.length>1)throw Error('id 最多接受一个页面')
      return env=>list.length?list[0](env)?.id||'':env.id||''
    }
    if(name==='prop'){
      if(list.length===1)return env=>check(env.get(scalar(list[0](env))))
      arity(2)
      return env=>{
        const page=list[0](env)
        if(!page?.[reference])throw Error('需要关联页面')
        return check(env.get(scalar(list[1](env)),page.id))
      }
    }
    if(name==='if'){arity(3);return env=>list[0](env)?list[1](env):list[2](env)}
    if(name==='ifs')return env=>{
      for(let i=0;i<list.length;i+=2){
        if(i===list.length-1)return list[i](env)
        if(list[i](env))return list[i+1](env)
      }
      return ''
    }
    if(name==='and'||name==='or')return env=>name==='and'?list.every(fn=>fn(env)):list.some(fn=>fn(env))
    if(name==='let'||name==='lets'){
      if(name==='let')arity(3)
      if(list.length<3||list.length%2!==1)throw Error('按变量名、值、最终表达式的顺序填写')
      for(let i=0;i<list.length-1;i+=2)if(!list[i].identifier)throw Error('需要变量名')
      return env=>{
        const local=scope(env,Object.create(null))
        for(let i=0;i<list.length-1;i+=2)local.vars[list[i].identifier]=list[i+1](local)
        return list.at(-1)(local)
      }
    }
    if(iterators.includes(name)){
      arity(2)
      return env=>{
        const values=list[0](env)
        if(!Array.isArray(values))throw Error(name+' 需要列表')
        let size=0
        const result=values[name]((current,index)=>{
          tick(env)
          const v=list[1](scope(env,{current,index}))
          if(name==='map'&&(size+=typeof v==='string'||Array.isArray(v)?v.length+1:1)>30000)throw Error('结果过长')
          return v
        })
        return check(result)
      }
    }
    if(!Object.hasOwn(fns,name))throw Error('未知函数 '+name)
    return env=>{tick(env);return check(fns[name](...list.map(x=>x(env))))}
  }
  function expr(min=0){
    const t=tokens[i++]
    let left
    if(t===undefined)throw Error('表达式不完整')
    if(typeof t==='object')left=()=>check(t.literal)
    else if(t==='('){left=expr();need(')')}
    else if(t==='['){const list=args(']');left=get=>check(list.map(f=>f(get)))}
    else if(t==='true'||t==='false')left=()=>t==='true'
    else if(t==='!'||t==='-'||t==='+'||t==='not'&&tokens[i]!=='('){
      const val=expr(8);left=get=>t==='-'?-number(val(get)):t==='+'?number(val(get)):!val(get)
    }
    else if(/^[\p{L}_]/u.test(t))left=eat('(')?call(t,args(')')):Object.assign(env=>lookup(env,t),{identifier:t})
    else throw Error('无法识别 '+t)
    while(eat('.')){const fn=tokens[i++];need('(');left=call(fn,[left,...args(')')])}
    while(Object.hasOwn(levels,tokens[i])&&levels[tokens[i]]>=min){
      const op=tokens[i++],a=left,b=expr(levels[op]+(op==='^'||op==='**'?0:1))
      left=get=>op==='&&'||op==='and'?a(get)&&b(get):op==='||'||op==='or'?a(get)||b(get):check(binary(op,a(get),b(get)))
    }
    if(!min&&eat('?')){
      let cond=left,yes=expr();need(':');const no=expr()
      left=get=>cond(get)?yes(get):no(get)
    }
    return left
  }
  const expression=expr()
  const runner=(get,id,budget={left:30000})=>check(expression({get,id,vars:Object.create(null),budget}))
  if(i!==tokens.length)throw Error('公式末尾多余内容')
  if(cache.size>200)cache.clear()
  cache.set(source,runner)
  return runner
}
