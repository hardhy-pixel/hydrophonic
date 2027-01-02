import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Logo } from './Logo'
import { ErrorBoundary } from './ErrorBoundary'
import { useIsAdmin, useIsHelper } from './sync'
import { TopBar } from './TopBar'
import { Home } from './pages/Home'

// Today opens first; every other page is its own small file, loaded when needed. All of them are
// fetched in the background right after the first screen shows, so switching pages stays instant.
const pages: (() => Promise<unknown>)[] = []
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  pages.push(load)
  return lazy(() => load().then((m) => ({ default: m[name] })))
}
const Batches = page(() => import('./pages/Batches'), 'Batches')
const BatchDetail = page(() => import('./pages/BatchDetail'), 'BatchDetail')
const Reservoirs = page(() => import('./pages/Reservoirs'), 'Reservoirs')
const ReservoirDetail = page(() => import('./pages/ReservoirDetail'), 'ReservoirDetail')
const Ready = page(() => import('./pages/Ready'), 'Ready')
const Orders = page(() => import('./pages/Orders'), 'Orders')
const OrderEdit = page(() => import('./pages/OrderEdit'), 'OrderEdit')
const OrderDetail = page(() => import('./pages/OrderDetail'), 'OrderDetail')
const Customers = page(() => import('./pages/Customers'), 'Customers')
const CustomerDetail = page(() => import('./pages/CustomerDetail'), 'CustomerDetail')
const Report = page(() => import('./pages/Report'), 'Report')
const Expenses = page(() => import('./pages/Expenses'), 'Expenses')
const Cloud = page(() => import('./pages/Cloud'), 'Cloud')
const Setup = page(() => import('./pages/Setup'), 'Setup')
const Gallery = page(() => import('./pages/Gallery'), 'Gallery')
const Invoice = page(() => import('./pages/Invoice'), 'Invoice')

function usePrefetchPages() {
  useEffect(() => {
    const run = () => pages.forEach((load) => load().catch(() => {}))
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500))
    idle(run)
  }, [])
}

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
  usePrefetchPages()
  return (
    <HashRouter>
      <main>
        <TopBar />
        <RouteBoundary>
        <Suspense fallback={<div className="page" aria-busy="true" />}>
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
          <Route
            path="/orders/:id/invoice"
            element={
              <OwnerOnly>
                <Invoice />
              </OwnerOnly>
            }
          />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/report" element={<OwnerOnly><Report /></OwnerOnly>} />
          <Route path="/expenses" element={<OwnerOnly><Expenses /></OwnerOnly>} />
          <Route path="/cloud" element={<Cloud />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="*" element={<Home />} />
        </Routes>
        </Suspense>
        </RouteBoundary>
      </main>
      {/* Bottom tab bar on phones; a left side menu on wide screens (see index.css). */}
      <nav className="tabbar" aria-label="Main">
        <span className="nav-brand">
          <Logo tagline={false} />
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
          <NavLink to="/gallery">Gallery</NavLink>
          {!helper && <NavLink to="/report">Report</NavLink>}
          {!helper && <NavLink to="/expenses">Expenses</NavLink>}
          <NavLink to="/setup">Setup</NavLink>
          <NavLink to="/cloud">{admin ? 'Manage access' : 'Cloud & team'}</NavLink>
        </span>
      </nav>
    </HashRouter>
  )
}
