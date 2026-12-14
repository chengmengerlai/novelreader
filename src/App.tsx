import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { LibraryPage } from './pages/LibraryPage'
import { ReaderPage } from './pages/ReaderPage'
import { useToastActions } from './components/ui/Toast'

function RouteToastCleanup() {
  const location = useLocation()
  const { clear } = useToastActions()
  useEffect(() => {
    clear()
  }, [clear, location.pathname])
  return null
}

export default function App() {
  return (
    <HashRouter>
      <RouteToastCleanup />
      <Routes>
        <Route path="/" element={<LibraryPage />} />
        <Route path="/read/:id" element={<ReaderPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
