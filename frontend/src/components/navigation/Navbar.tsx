import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { mainNavigation } from '../../data/navigation';

export function Navbar() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const location = useLocation();

  const toggleMobileMenu = () => setIsMobileMenuOpen(!isMobileMenuOpen);

  return (
    <nav className="fixed w-full bg-white/95 backdrop-blur-md z-50 border-b border-brand-light/30 shadow-sm transition-all">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-20 items-center">
          {/* Logo */}
          <div className="flex-shrink-0 flex items-center">
            <Link to="/" className="text-2xl font-bold text-brand-dark tracking-tight">
              GoodEnough <span className="text-brand-dark font-extrabold">Energy</span>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <div className="hidden md:flex md:items-center md:space-x-8">
            {mainNavigation.map((item) => {
              const isActive = location.pathname === item.href || location.pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  className={`text-sm font-semibold transition-colors ${
                    isActive ? 'text-brand-dark' : 'text-text-secondary hover:text-brand-dark'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
            
            {/* Login Button */}
            <Link
              to="/login"
              className="ml-4 inline-flex items-center justify-center px-6 py-2.5 rounded-lg shadow-sm text-sm font-semibold text-brand-dark bg-brand-green hover:bg-brand-green-hover transition-colors focus-visible:outline-2 focus-visible:outline-brand-dark"
            >
              Login
            </Link>
          </div>

          {/* Mobile menu button */}
          <div className="flex items-center md:hidden">
            <button
              type="button"
              onClick={toggleMobileMenu}
              className="inline-flex items-center justify-center p-2 rounded-md text-text-secondary hover:text-brand-dark hover:bg-surface-subtle focus:outline-none focus-visible:outline-2 focus-visible:outline-brand-dark"
            >
              <span className="sr-only">Open main menu</span>
              {isMobileMenuOpen ? (
                <X className="block h-6 w-6" aria-hidden="true" />
              ) : (
                <Menu className="block h-6 w-6" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation */}
      {isMobileMenuOpen && (
        <div className="md:hidden bg-white border-t border-brand-light/30">
          <div className="px-2 pt-2 pb-3 space-y-1 sm:px-3">
            {mainNavigation.map((item) => {
              const isActive = location.pathname === item.href || location.pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  onClick={() => setIsMobileMenuOpen(false)}
                  className={`block px-3 py-2 rounded-md text-base font-medium ${
                    isActive
                      ? 'bg-surface-subtle text-brand-dark'
                      : 'text-brand-dark hover:bg-brand-surface'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
            <Link
              to="/login"
              onClick={() => setIsMobileMenuOpen(false)}
              className="block w-full text-center mt-4 px-4 py-3 rounded-lg shadow-sm text-base font-semibold text-brand-dark bg-brand-green hover:bg-brand-green-hover focus-visible:outline-2 focus-visible:outline-brand-dark"
            >
              Login
            </Link>
          </div>
        </div>
      )}
    </nav>
  );
}
