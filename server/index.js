import express from 'express'
import { fileURLToPath } from 'node:url'
import { createApi } from './api.js'
const app=express()
const dist=fileURLToPath(new URL('../dist/',import.meta.url))
app.use('/api',createApi())
app.use(express.static(dist))
app.get('/{*path}',(req,res)=>res.sendFile('index.html',{root:dist}))
app.listen(Number(process.env.PORT || 3000),'127.0.0.1',()=>console.log('FindBack demo berjalan di http://127.0.0.1:'+(process.env.PORT || 3000)))
