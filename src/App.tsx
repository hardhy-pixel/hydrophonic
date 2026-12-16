import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { BatchDetail } from './pages/BatchDetail'
import { Batches } from './pages/Batches'
import { Home } from './pages/Home'
import { ReservoirDetail } from './pages/ReservoirDetail'
import { Reservoirs } from './pages/Reservoirs'
import { Setup } from './pages/Setup'
import { Stock } from './pages/Stock'

// HashRouter: works on any static host and when installed as a PWA, no server rewrites needed.
export default function App() {
  return (
    <HashRouter>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/batches" element={<Batches />} />
          <Route path="/batches/:id" element={<BatchDetail />} />
          <Route path="/reservoirs" element={<Reservoirs />} />
          <Route path="/reservoirs/:id" element={<ReservoirDetail />} />
          <Route path="/stock" element={<Stock />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
      <nav className="tabbar" aria-label="Main">
        <NavLink to="/" end>
          Today
        </NavLink>
        <NavLink to="/batches">Batches</NavLink>
        <NavLink to="/reservoirs">Tanks</NavLink>
        <NavLink to="/stock">Stock</NavLink>
        <NavLink to="/setup">Setup</NavLink>
      </nav>
    </HashRouter>
  )
}
