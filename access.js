'use strict'
const form=document.querySelector('form'),password=document.querySelector('#password')
const mode=document.documentElement.dataset.mode
if(mode==='setup')password.autocomplete='new-password'
form.addEventListener('submit',async event=>{
  event.preventDefault()
  const button=form.querySelector('button'),message=document.querySelector('#message')
  if(mode!=='login'&&mode!=='setup')return
  if(mode==='setup'&&password.value!==document.querySelector('#repeat').value){
    message.textContent='两次密码输入不一致'
    return
  }
  button.disabled=true
  message.textContent=''
  try{
    const r=await fetch('/'+mode,{method:'POST',headers:{'Content-Type':'application/json','X-Boundless':'1'},
      body:JSON.stringify({password:password.value,remember:document.querySelector('#remember').checked})})
    if(r.ok){form.reset();location.reload();return}
    message.textContent=r.status===429?'请稍后再试':(await r.json()).error||'请重新尝试'
  }catch{message.textContent='暂时无法连接，请重试'}
  finally{button.disabled=false}
})
