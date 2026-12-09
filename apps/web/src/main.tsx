import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configureApi, configureAuth, configureMutations } from '@lofit/api'
import './index.css'
import App from './App.tsx'
import { About } from './components/about.tsx'
import { SharedTrip } from './components/sharedTrip.tsx'

configureApi(window.location.origin)
configureAuth(window.location.origin)

const queryClient = new QueryClient()
const about = /^\/about\/?$/.test(window.location.pathname)
const shared = /^\/t\/([\w-]+)\/?$/.exec(window.location.pathname)
configureMutations(queryClient)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {about ? <About /> : shared ? <SharedTrip token={shared[1]!} /> : <App />}
    </QueryClientProvider>
  </StrictMode>,
)
