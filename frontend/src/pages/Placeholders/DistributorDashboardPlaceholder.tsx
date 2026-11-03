import { useAuth } from '../../hooks/useAuth';

export default function DistributorDashboardPlaceholder() {
  const { logout, user } = useAuth();
  
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-brand-surface text-brand-dark p-6 text-center">
      <h1 className="text-4xl font-bold mb-4 text-brand-dark">Distributor Portal</h1>
      <p className="text-text-secondary mb-8 max-w-md">
        Welcome {user?.name}. This is a temporary placeholder for the Distributor Dashboard. Role-based routing is working correctly!
      </p>
      <button 
        onClick={logout}
        className="px-6 py-2 bg-brand-green hover:bg-brand-green-hover text-brand-dark rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-brand-dark shadow-sm"
      >
        Sign Out
      </button>
    </div>
  );
}
