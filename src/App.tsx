import type { ReactNode } from 'react'
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './ErrorBoundary'
import { Cloud } from './pages/Cloud'
import { useIsAdmin, useIsHelper } from './sync'
import { TopBar } from './TopBar'
import { BatchDetail } from './pages/BatchDetail'
import { Batches } from './pages/Batches'
import { CustomerDetail } from './pages/CustomerDetail'
import { Customers } from './pages/Customers'
import { Expenses } from './pages/Expenses'
import { Home } from './pages/Home'
import { Report } from './pages/Report'
import { OrderDetail } from './pages/OrderDetail'
import { OrderEdit } from './pages/OrderEdit'
import { Orders } from './pages/Orders'
import { ReservoirDetail } from './pages/ReservoirDetail'
import { Reservoirs } from './pages/Reservoirs'
import { Setup } from './pages/Setup'
import { Ready } from './pages/Ready'

/** Money screens: hidden from helpers (the server doesn't send them money records either). */
function OwnerOnly({ children }: { children: ReactNode }) {
  return useIsHelper() ? (
    <div className="page">
      <p className="empty">Only farm owners can see money screens.</p>
    </div>
  ) : (
    children
  )
}

/** Resets the error screen whenever the user navigates to another page. */
function RouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>
}

// HashRouter: works on any static host and when installed as a PWA, no server rewrites needed.
export default function App() {
  const helper = useIsHelper()
  const admin = useIsAdmin()
  return (
    <HashRouter>
      <main>
        <TopBar />
        <RouteBoundary>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/batches" element={<Batches />} />
          <Route path="/batches/:id" element={<BatchDetail />} />
          <Route path="/reservoirs" element={<Reservoirs />} />
          <Route path="/reservoirs/:id" element={<ReservoirDetail />} />
          <Route path="/ready" element={<Ready />} />
          <Route path="/stock" element={<Ready />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/new" element={<OrderEdit />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/orders/:id/edit" element={<OrderEdit />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/report" element={<OwnerOnly><Report /></OwnerOnly>} />
          <Route path="/expenses" element={<OwnerOnly><Expenses /></OwnerOnly>} />
          <Route path="/cloud" element={<Cloud />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="*" element={<Home />} />
        </Routes>
        </RouteBoundary>
      </main>
      {/* Bottom tab bar on phones; a left side menu on wide screens (see index.css). */}
      <nav className="tabbar" aria-label="Main">
        <span className="nav-brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="28" height="28" />
          LeafLog
        </span>
        <NavLink to="/" end>
          Today
        </NavLink>
        <NavLink to="/batches">Batches</NavLink>
        <NavLink to="/reservoirs">Tanks</NavLink>
        <NavLink to="/ready">Ready</NavLink>
        <NavLink to="/orders">Orders</NavLink>
        <span className="nav-extra">
          <NavLink to="/customers">Customers</NavLink>
          {!helper && <NavLink to="/report">Report</NavLink>}
          {!helper && <NavLink to="/expenses">Expenses</NavLink>}
          <NavLink to="/setup">Setup</NavLink>
          <NavLink to="/cloud">{admin ? 'Manage access' : 'Cloud & team'}</NavLink>
        </span>
      </nav>
    </HashRouter>
  )
}
