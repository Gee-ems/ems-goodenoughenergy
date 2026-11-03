import { useState, useEffect, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import { bessService } from './bess.service';
import type { BessAsset } from './bess.types';

interface EditBessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  asset: BessAsset | null;
}

export function EditBessModal({ isOpen, onClose, onSuccess, asset }: EditBessModalProps) {
  const [name, setName] = useState('');
  const [assetIdentifier, setAssetIdentifier] = useState('');
  const [emuId, setEmuId] = useState('');
  const [mqttTopic, setMqttTopic] = useState('');
  const [model, setModel] = useState('');
  const [energyCapacity, setEnergyCapacity] = useState('');
  const [powerRating, setPowerRating] = useState('');
  const [reportIntervalMinutes, setReportIntervalMinutes] = useState(15);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (asset && isOpen) {
      setName(asset.name);
      setAssetIdentifier(asset.assetIdentifier);
      setEmuId(asset.emuId || '');
      setMqttTopic(asset.mqttTopic || '');
      setModel(asset.model || '');
      setEnergyCapacity(asset.energyCapacity?.toString() ?? '');
      setPowerRating(asset.powerRating?.toString() ?? '');
      setReportIntervalMinutes(asset.reportIntervalMinutes ?? 15);
      setError(null);
    }
  }, [asset, isOpen]);

  if (!isOpen || !asset) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    
    const trimmedName = name.trim();
    const trimmedAssetId = assetIdentifier.trim();
    const trimmedEmuId = emuId.trim();
    const trimmedMqttTopic = mqttTopic.trim();
    
    if (!trimmedName || !trimmedAssetId || !trimmedMqttTopic || !trimmedEmuId) {
      setError('Asset Name, Asset Identifier, MQTT Topic, and EMU ID are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      await bessService.updateBess(
        asset.id, 
        trimmedName, 
        trimmedAssetId,
        emuId.trim() || null,
        model.trim() || undefined,
        energyCapacity,
        powerRating,
        mqttTopic.trim() || null,
        reportIntervalMinutes
      );
      onSuccess();
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred while updating the BESS asset.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl max-h-[calc(100vh-1.5rem)] sm:max-h-[calc(100vh-3rem)] flex flex-col overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-brand-light/30 flex items-center justify-between shrink-0">
          <h2 className="text-xl font-bold text-brand-dark">Edit BESS Asset</h2>
          <button 
            onClick={onClose}
            disabled={isSubmitting}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1 overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
            {error && (
              <div className="p-3 bg-red-50 border border-red-100 rounded-lg text-sm text-red-600">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="edit-bess-name" className="block text-sm font-medium text-slate-700 mb-1">
                  BESS Name *
                </label>
                <input
                  id="edit-bess-name"
                  type="text"
                  required
                  disabled={isSubmitting}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="edit-bess-identifier" className="block text-sm font-medium text-slate-700 mb-1">
                  Asset Identifier *
                </label>
                <input
                  id="edit-bess-identifier"
                  type="text"
                  required
                  disabled={isSubmitting}
                  value={assetIdentifier}
                  onChange={(e) => setAssetIdentifier(e.target.value)}
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="edit-bess-emu-id" className="block text-sm font-medium text-slate-700 mb-1">
                  EMU ID *
                </label>
                <input
                  id="edit-bess-emu-id"
                  type="text"
                  required
                  disabled={isSubmitting}
                  value={emuId}
                  onChange={(e) => setEmuId(e.target.value)}
                  placeholder="e.g. EMU-998877"
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Matches the sn field in the MQTT payload.
                </p>
              </div>

              <div>
                <label htmlFor="edit-bess-model" className="block text-sm font-medium text-slate-700 mb-1">
                  Model (Optional)
                </label>
                <input
                  id="edit-bess-model"
                  type="text"
                  disabled={isSubmitting}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="e.g. StorEDGE 5.0"
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="edit-bess-mqtt-topic" className="block text-sm font-medium text-slate-700 mb-1">
                  MQTT Topic *
                </label>
                <input
                  id="edit-bess-mqtt-topic"
                  type="text"
                  required
                  disabled={isSubmitting}
                  value={mqttTopic}
                  onChange={(e) => setMqttTopic(e.target.value)}
                  placeholder="e.g. /gw50hadarsh/0QQSB03PY21106F680100009/user"
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Unique MQTT topic assigned to this BESS by R&D.
                </p>
              </div>

              <div>
                <label htmlFor="edit-bess-energy" className="block text-sm font-medium text-slate-700 mb-1">
                  Energy Capacity (kWh)
                </label>
                <input
                  id="edit-bess-energy"
                  type="number"
                  min="0"
                  step="0.1"
                  disabled={isSubmitting}
                  value={energyCapacity}
                  onChange={(e) => setEnergyCapacity(e.target.value)}
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="edit-bess-power" className="block text-sm font-medium text-slate-700 mb-1">
                  Power Rating (kW)
                </label>
                <input
                  id="edit-bess-power"
                  type="number"
                  min="0"
                  step="0.1"
                  disabled={isSubmitting}
                  value={powerRating}
                  onChange={(e) => setPowerRating(e.target.value)}
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="edit-bess-interval" className="block text-sm font-medium text-slate-700 mb-1">
                  Reporting Interval (Minutes)
                </label>
                <select
                  id="edit-bess-interval"
                  disabled={isSubmitting}
                  value={reportIntervalMinutes}
                  onChange={(e) => setReportIntervalMinutes(parseInt(e.target.value, 10))}
                  className="w-full px-4 py-2 border border-border-control rounded-lg shadow-xs focus:ring-2 focus:ring-brand-dark focus:border-brand-dark text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                >
                  {[...Array(20)].map((_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {i + 1} minute{i > 0 ? 's' : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  Applies to all BESS assets in this site for synchronized reporting.
                </p>
              </div>
            </div>
          </div>

          <div className="px-5 sm:px-6 py-3.5 border-t border-brand-light/30 bg-slate-50/50 flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-sm font-medium text-brand-dark bg-white border border-brand-light/60 rounded-lg hover:bg-surface-subtle font-medium disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name.trim() || !assetIdentifier.trim() || !mqttTopic.trim() || !emuId.trim()}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-brand-dark bg-brand-green border border-transparent rounded-lg hover:bg-brand-green-hover font-semibold shadow-xs focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 disabled:opacity-50 disabled:cursor-not-allowed"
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
