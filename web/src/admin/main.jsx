import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles/tokens.css'
import '../styles/global.css'
import '../merch/merch.css'
import './admin.css'
import Admin from './Admin.jsx'

createRoot(document.getElementById('root')).render(<StrictMode><Admin /></StrictMode>)
