import express from 'express'
import { createApi } from '../backend/app.js'

const app = express()
const api = createApi()
app.disable('x-powered-by')
app.use('/api', api)
app.use('/', api)

export default app
