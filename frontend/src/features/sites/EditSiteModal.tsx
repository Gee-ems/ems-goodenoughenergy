import { useState, useEffect, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import { siteService } from './site.service';
import type { Site } from './site.types';

interface EditSiteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  site: Site | null;
}

export function EditSiteModal({ isOpen, onClose, onSuccess, site }: EditSiteModalProps) {
  const [name, setName] = useState('');
  const [businessIdentifier, setBusinessIdentifier] = useState('');
  const [timezone, setTimezone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (site && isOpen) {
      setName(site.name);
      setBusinessIdentifier(site.businessIdentifier || '');
      setTimezone(site.timezone || '');
      setError(null);
    }
  }, [site, isOpen]);

  if (!isOpen || !site) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    
    const trimmedName = name.trim();
    const trimmedBusinessId = businessIdentifier.trim();
    const selectedTimezone = timezone.trim() || undefined;
    
    if (!trimmedName || !trimmedBusinessId) {
      setError('Site Name and Business Identifier are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      await siteService.updateSite(site.id, trimmedName, trimmedBusinessId, selectedTimezone);
      onSuccess();
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred while updating the site.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-brand-light/30 flex items-center justify-between">
          <h2 className="text-xl font-bold text-brand-dark">Edit Site</h2>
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
            <label htmlFor="edit-site-name" className="block text-sm font-medium text-slate-700 mb-1">
              Site Name *
            </label>
            <input
              id="edit-site-name"
              type="text"
              required
              disabled={isSubmitting}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="edit-site-businessIdentifier" className="block text-sm font-medium text-slate-700 mb-1">
              Business Identifier *
            </label>
            <input
              id="edit-site-businessIdentifier"
              type="text"
              required
              disabled={isSubmitting}
              value={businessIdentifier}
              onChange={(e) => setBusinessIdentifier(e.target.value)}
              className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="edit-site-timezone" className="block text-sm font-medium text-slate-700 mb-1">
              Timezone (Optional)
            </label>
            <select
              id="edit-site-timezone"
              disabled={isSubmitting}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
            >
              <option value="">Not specified</option>
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="Asia/Dubai">Asia/Dubai (GST)</option>
              <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
              <option value="Europe/London">Europe/London (GMT/BST)</option>
              <option value="America/New_York">America/New_York (EST/EDT)</option>
              <option value="America/Los_Angeles">America/Los_Angeles (PST/PDT)</option>
            </select>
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
              disabled={isSubmitting || !name.trim() || !businessIdentifier.trim()}
              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-brand-dark bg-brand-green border border-transparent rounded-lg hover:bg-brand-green-hover font-semibold shadow-xs transition-colors duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-green disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
