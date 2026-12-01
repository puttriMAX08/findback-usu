import express from 'express'
import { createStore } from './store.js'

export function createApi(store = createStore()) {
  const api = express()
  api.disable('x-powered-by')
  api.use((req,res,next)=>{
    res.set('Cache-Control','no-store')
    req.token=req.get('authorization')?.replace(/^Bearer /,'')
    req.actor=store.user(req.token)
    next()
  })
  api.use(express.json({limit:'220kb'}))
  api.get('/state',(req,res)=>res.json(store.snapshot(req.actor)))
  api.post('/sessions/:mode',(req,res)=>{
    if(!['demo','login','register'].includes(req.params.mode))return res.sendStatus(404)
    res.json(store.auth(req.params.mode,req.body || {}))
  })
  api.use((req,res,next)=>req.actor?next():res.status(401).json({error:'Masuk kembali untuk melanjutkan.'}))
  api.delete('/session',(req,res)=>{store.logout(req.token);res.sendStatus(204)})
  api.post('/items',(req,res)=>res.status(201).json(store.create(req.actor,req.body || {})))
  api.post('/items/:id/:action',(req,res)=>{store.act(req.actor,req.params.id,req.params.action,req.body || {});res.sendStatus(204)})
  api.post('/staff/:id/activate',(req,res)=>{store.activate(req.actor,req.params.id);res.sendStatus(204)})
  api.use((req,res)=>res.status(404).json({error:'Endpoint tidak ditemukan.'}))
  api.use((err,req,res,next)=>res.status(err.status || 500).json({error:err.status?err.message:'Terjadi kesalahan pada server.'}))
  return api
}
