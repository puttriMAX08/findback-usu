// Entry point React: memasang BrowserRouter, stylesheet global, dan komponen App ke DOM
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import './styles/admin.css'
import './styles/messaging.css'
createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>)
