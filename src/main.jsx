import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import AprobarOC from './components/obras/AprobarOC.jsx'

// /?oc=<token>: página pública donde el cliente aprueba una orden de compra de
// Obras externas (sin iniciar sesión).
const tokenOC = new URLSearchParams(window.location.search).get('oc')

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {tokenOC ? <AprobarOC token={tokenOC} /> : <App />}
  </React.StrictMode>,
)
