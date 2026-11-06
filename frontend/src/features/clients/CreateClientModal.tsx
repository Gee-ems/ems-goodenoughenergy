import { useState, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import { clientService } from './client.service';
import type { Client } from './client.types';

interface CreateClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (client: Client) => void;
}

export function CreateClientModal({ isOpen, onClose, onSuccess }: CreateClientModalProps) {
  const [name, setName] = useState('');
  const [businessIdentifier, setBusinessIdentifier] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Client Name is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const newClient = await clientService.createClient(
        trimmedName,
        businessIdentifier.trim()
      );
      onSuccess(newClient);
      
      // Reset form
      setName('');
      setBusinessIdentifier('');
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred while creating the client.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-brand-light/30 flex items-center justify-between">
          <h2 className="text-xl font-bold text-brand-dark">Create Client</h2>
          <button 
            onClick={onClose}
            disabled={isSubmitting}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-green disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-100 rounded-lg text-sm text-red-600">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="name" className="block text-sm font-medium text-slate-700 mb-1">
              Client Name *
            </label>
            <input
              id="name"
              type="text"
              required
              disabled={isSubmitting}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme Corp"
              className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="businessIdentifier" className="block text-sm font-medium text-slate-700 mb-1">
              Business Identifier <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <input
              id="businessIdentifier"
              type="text"
              disabled={isSubmitting}
              value={businessIdentifier}
              onChange={(e) => setBusinessIdentifier(e.target.value)}
              placeholder="e.g. ACME-001"
              className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div className="pt-4 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-sm font-medium text-brand-dark bg-white border border-brand-light/60 rounded-lg hover:bg-surface-subtle font-medium transition-colors duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-brand-dark bg-brand-green border border-transparent rounded-lg hover:bg-brand-green-hover font-semibold shadow-xs transition-colors duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-green disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating...
                </>
              ) : (
                'Create Client'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
