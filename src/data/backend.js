import { useCallback, useEffect, useRef, useState } from 'react'

export function useBackend() {
  const [data,setData]=useState(null), [error,setError]=useState('')
  const revision=useRef(0)
  async function request(path,method='GET',body) {
    const token=sessionStorage.getItem('findback-session')
    const res=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)})
    if(!res.ok)throw new Error((await res.json()).error || 'Permintaan gagal.')
    return res.status===204?null:res.json()
  }
  const refresh=useCallback(async()=>{
    const current=++revision.current
    const result=await request('/state')
    if(current===revision.current){setData(result);setError(previous=>previous==='Server belum terhubung. Mencoba kembali.'?'':previous)}
  },[])
  useEffect(()=>{
    const sync=()=>refresh().catch(()=>setError('Server belum terhubung. Mencoba kembali.'))
    sync();const timer=setInterval(sync,4000);return ()=>{clearInterval(timer);revision.current++}
  },[refresh])
  async function mutate(fn){
    try{setError('');const value=await fn();await refresh();return value ?? true}
    catch(e){setError(e.message);await refresh().catch(()=>{});return false}
  }
  const login=(mode,body)=>mutate(async()=>{
    const result=await request('/sessions/'+mode,'POST',body)
    sessionStorage.setItem('findback-session',result.token)
    return result.user
  })
  const logout=()=>mutate(async()=>{await request('/session','DELETE');sessionStorage.removeItem('findback-session')})
  return {...data,items:data?.items || [],role:data?.user?.role,ready:!!data,error,setError,login,logout,
    create:body=>mutate(()=>request('/items','POST',body)),
    act:(id,action,body={})=>mutate(()=>request('/items/'+id+'/'+action,'POST',body)),
    activate:id=>mutate(()=>request('/staff/'+id+'/activate','POST',{}))}
}
