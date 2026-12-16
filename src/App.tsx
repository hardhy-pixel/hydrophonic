import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { BatchDetail } from './pages/BatchDetail'
import { Batches } from './pages/Batches'
import { CustomerDetail } from './pages/CustomerDetail'
import { Customers } from './pages/Customers'
import { Home } from './pages/Home'
import { OrderDetail } from './pages/OrderDetail'
import { OrderEdit } from './pages/OrderEdit'
import { Orders } from './pages/Orders'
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
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/new" element={<OrderEdit />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/orders/:id/edit" element={<OrderEdit />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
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
        <NavLink to="/orders">Orders</NavLink>
      </nav>
    </HashRouter>
  )
}
