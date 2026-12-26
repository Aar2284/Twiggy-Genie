import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { missingApiBaseUrl } from './config'
import Layout from './components/Layout'
import ProtectedRoute from './components/ProtectedRoute'
import ErrorBanner from './components/ui/ErrorBanner'
import LoginPage from './components/auth/LoginPage'
import ProfilePage from './components/auth/ProfilePage'
import SignupPage from './components/auth/SignupPage'
import ChatPage from './components/chat/ChatPage'
import OrdersPage from './components/orders/OrdersPage'
import { AuthProvider } from './state/AuthContext'
import { CartProvider } from './state/CartContext'
import { ChatProvider } from './state/ChatContext'
import { ThemeProvider } from './state/ThemeContext'
import { ToastProvider } from './state/ToastContext'

function App() {
  if (missingApiBaseUrl) {
    return (
      <main className="main-content">
        <ErrorBanner message="Configuration error: VITE_API_BASE_URL is not set. Set it in Vercel and redeploy." />
      </main>
    )
  }

  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <CartProvider>
              <ChatProvider>
              <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route element={<ProtectedRoute />}>
                <Route element={<Layout />}>
                  <Route path="/chat" element={<ChatPage />} />
                  <Route path="/orders" element={<OrdersPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                </Route>
              </Route>
              <Route path="/" element={<Navigate to="/chat" replace />} />
              <Route path="*" element={<Navigate to="/chat" replace />} />
              </Routes>
              </ChatProvider>
            </CartProvider>
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  )
}

export default App
