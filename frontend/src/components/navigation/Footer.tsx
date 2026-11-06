import { Link } from 'react-router-dom';
import { footerNavigation } from '../../data/navigation';

export function Footer() {
  return (
    <footer className="bg-brand-dark border-t border-white/10 text-brand-white/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-8">
          <div className="col-span-2 lg:col-span-1">
            <Link to="/" className="text-2xl font-bold text-brand-white tracking-tight block mb-4">
              GoodEnough <span className="text-brand-green">Energy</span>
            </Link>
            <p className="text-sm text-brand-white/70 mt-2">
              Intelligent energy management and battery energy storage systems for a reliable, optimized future.
            </p>
          </div>
          
          <div>
            <h3 className="text-sm font-semibold text-brand-white tracking-wider uppercase mb-4">Products</h3>
            <ul className="space-y-3">
              {footerNavigation.products.map((item) => (
                <li key={item.name}>
                  <Link to={item.href} className="text-sm hover:text-brand-green transition-colors">
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          
          <div>
            <h3 className="text-sm font-semibold text-brand-white tracking-wider uppercase mb-4">Solutions</h3>
            <ul className="space-y-3">
              {footerNavigation.solutions.map((item) => (
                <li key={item.name}>
                  <Link to={item.href} className="text-sm hover:text-brand-green transition-colors">
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-brand-white tracking-wider uppercase mb-4">Resources</h3>
            <ul className="space-y-3">
              {footerNavigation.resources.map((item) => (
                <li key={item.name}>
                  <Link to={item.href} className="text-sm hover:text-brand-green transition-colors">
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-brand-white tracking-wider uppercase mb-4">Company</h3>
            <ul className="space-y-3">
              {footerNavigation.company.map((item) => (
                <li key={item.name}>
                  <Link to={item.href} className="text-sm hover:text-brand-green transition-colors">
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-12 pt-8 border-t border-white/10 flex flex-col md:flex-row justify-between items-center">
          <p className="text-sm text-brand-white/70">
            &copy; {new Date().getFullYear()} GoodEnough Energy. All rights reserved.
          </p>
          <div className="mt-4 md:mt-0 flex space-x-6">
            <Link to="/login" className="text-sm text-brand-white/70 hover:text-brand-green transition-colors">
              Distributor Login
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
