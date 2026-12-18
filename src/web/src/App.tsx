import { useEffect, useState } from 'react';
import { BookingPage } from './pages/BookingPage';
import { ManageBookingPage } from './pages/ManageBookingPage';
import { AdminShell } from './pages/admin/AdminShell';

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (to: string) => {
    if (to === pathname) return;
    window.history.pushState({}, '', to);
    setPathname(to.split('?')[0]);
    window.scrollTo({ top: 0 });
  };

  if (pathname.startsWith('/admin')) {
    return <AdminShell onNavigate={navigate} />;
  }

  const bookingMatch = /^\/wizyta\/([a-zA-Z0-9_-]+)\/?$/.exec(pathname);
  if (bookingMatch) {
    return <ManageBookingPage token={bookingMatch[1]} onNavigate={navigate} />;
  }

  return <BookingPage onNavigate={navigate} />;
}
