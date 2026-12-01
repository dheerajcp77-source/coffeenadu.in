import React, { useState } from 'react';
import { Calendar, Image as ImageIcon, Plus, Save, Trash2, X } from 'lucide-react';
import type {
  AdvancedContestAdditionalPrize,
  AdvancedContestRecord,
  AdvancedContestStatus,
  CreateOrUpdateAdvancedContestInput,
} from '../../../types/advancedContest';
import {
  CONTEST_CATEGORIES,
  DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
} from '../../../utils/advancedContestHelpers';

interface CreateEditContestModalProps {
  existingContest?: AdvancedContestRecord | null;
  darkMode: boolean;
  busy?: boolean;
  onClose: () => void;
  onSave: (
    input: CreateOrUpdateAdvancedContestInput,
    existingId?: string
  ) => Promise<void>;
}

function toIstDatetimeLocal(iso: string): string {
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 16);
  } catch {
    return '';
  }
}

function fromIstDatetimeLocal(val: string): string {
  if (!val) return new Date().toISOString();
  return `${val}:00+05:30`;
}

export const CreateEditContestModal: React.FC<CreateEditContestModalProps> = ({
  existingContest = null,
  darkMode,
  busy = false,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(existingContest);
  const nowIso = new Date().toISOString();
  const defaultEndIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const [contestName, setContestName] = useState(existingContest?.contestName || '');
  const [contestNameEn, setContestNameEn] = useState(existingContest?.contestNameEn || '');
  const [description, setDescription] = useState(existingContest?.description || '');
  const [category, setCategory] = useState<string>(
    existingContest?.category || CONTEST_CATEGORIES[0]
  );
  const [startsLocal, setStartsLocal] = useState(() =>
    toIstDatetimeLocal(existingContest?.startsAtIso || nowIso)
  );
  const [endsLocal, setEndsLocal] = useState(() =>
    toIstDatetimeLocal(existingContest?.endsAtIso || defaultEndIso)
  );
  const [totalPrizeAmountInr, setTotalPrizeAmountInr] = useState<number>(
    existingContest?.totalPrizeAmountInr ?? 1500
  );
  const [firstPrizeAmountInr, setFirstPrizeAmountInr] = useState<number>(
    existingContest?.firstPrizeAmountInr ?? 800
  );
  const [secondPrizeAmountInr, setSecondPrizeAmountInr] = useState<number>(
    existingContest?.secondPrizeAmountInr ?? 400
  );
  const [thirdPrizeAmountInr, setThirdPrizeAmountInr] = useState<number>(
    existingContest?.thirdPrizeAmountInr ?? 200
  );
  const [additionalPrizes, setAdditionalPrizes] = useState<AdvancedContestAdditionalPrize[]>(
    existingContest?.additionalPrizes || []
  );
  const [numberOfWinners, setNumberOfWinners] = useState<number>(
    existingContest?.numberOfWinners ?? 3
  );
  const [rulesAndConditions, setRulesAndConditions] = useState(
    existingContest?.rulesAndConditions ||
      '1. ಉಚಿತ ಭಾಗವಹಿಸುವಿಕೆ (No Entry Fee).\n2. ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿಗಳಿಗೆ ಮಾತ್ರ ಅವಕಾಶ.\n3. ಸಂಪಾದಕೀಯ ಮಾರ್ಗಸೂಚಿಗಳನ್ನು ಪಾಲಿಸಬೇಕು.'
  );
  const [eligibilityRequirements, setEligibilityRequirements] = useState(
    existingContest?.eligibilityRequirements ||
      'ಕೊಪ್ಪ, ಶೃಂಗೇರಿ, ಜಯಪುರ, ಬಾಳೆಹೊನ್ನೂರು ಮತ್ತು ಸುತ್ತಮುತ್ತಲಿನ ಮಲೆನಾಡು ಭಾಗದ ಮೂಲ ಸ್ಥಳೀಯ ವರದಿಗಳು.'
  );
  const [submissionGuidelines, setSubmissionGuidelines] = useState(
    existingContest?.submissionGuidelines ||
      'ಸ್ಪಷ್ಟ ಶೀರ್ಷಿಕೆ, ಸ್ಥಳ, ವಿವರಣೆ ಮತ್ತು ಮೂಲ ಫೋಟೋ (ಐಚ್ಛಿಕ) ಸೇರಿಸಿ ಸುದ್ದಿಯನ್ನು ಸಲ್ಲಿಸಿ.'
  );
  const [maxSubmissionsPerUser, setMaxSubmissionsPerUser] = useState<number>(
    existingContest?.maxSubmissionsPerUser ?? 0
  );
  const [bannerImageUrl, setBannerImageUrl] = useState(existingContest?.bannerImageUrl || '');
  const [contactInfo, setContactInfo] = useState(
    existingContest?.contactInfo || 'ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಸಂಪಾದಕೀಯ ತಂಡ (coffeenadu.in)'
  );
  const [customAnnouncement, setCustomAnnouncement] = useState(
    existingContest?.customAnnouncement || ''
  );
  const [status, setStatus] = useState<AdvancedContestStatus>(
    existingContest?.status || 'upcoming'
  );
  const [error, setError] = useState('');

  const handleAddPrizeRow = () => {
    setAdditionalPrizes((prev) => [
      ...prev,
      {
        id: `aprize_${Date.now().toString(36)}`,
        title: 'ವಿಶೇಷ ಬಹುಮಾನ',
        amountInr: 100,
        description: '',
      },
    ]);
  };

  const handleUpdatePrizeRow = (
    id: string,
    patch: Partial<AdvancedContestAdditionalPrize>
  ) => {
    setAdditionalPrizes((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleRemovePrizeRow = (id: string) => {
    setAdditionalPrizes((prev) => prev.filter((p) => p.id !== id));
  };

  const handleAutoSumTotal = () => {
    const sum =
      (Number(firstPrizeAmountInr) || 0) +
      (Number(secondPrizeAmountInr) || 0) +
      (Number(thirdPrizeAmountInr) || 0) +
      additionalPrizes.reduce((acc, p) => acc + (Number(p.amountInr) || 0), 0);
    setTotalPrizeAmountInr(sum);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (contestName.trim().length < 2) {
      setError('Please enter a contest name (at least 2 characters).');
      return;
    }
    const startsAtIso = fromIstDatetimeLocal(startsLocal);
    const endsAtIso = fromIstDatetimeLocal(endsLocal);
    if (Date.parse(endsAtIso) <= Date.parse(startsAtIso)) {
      setError('End date & time must be after start date & time.');
      return;
    }

    try {
      await onSave(
        {
          contestName: contestName.trim(),
          contestNameEn: contestNameEn.trim() || undefined,
          description: description.trim(),
          category: category.trim(),
          startsAtIso,
          endsAtIso,
          totalPrizeAmountInr: Math.max(0, Number(totalPrizeAmountInr) || 0),
          firstPrizeAmountInr: Math.max(0, Number(firstPrizeAmountInr) || 0),
          secondPrizeAmountInr: Math.max(0, Number(secondPrizeAmountInr) || 0),
          thirdPrizeAmountInr: Math.max(0, Number(thirdPrizeAmountInr) || 0),
          additionalPrizes,
          numberOfWinners: Math.max(1, Number(numberOfWinners) || 3),
          rulesAndConditions: rulesAndConditions.trim(),
          eligibilityRequirements: eligibilityRequirements.trim(),
          submissionGuidelines: submissionGuidelines.trim(),
          maxSubmissionsPerUser: Math.max(0, Number(maxSubmissionsPerUser) || 0),
          bannerImageUrl: bannerImageUrl.trim(),
          contactInfo: contactInfo.trim(),
          customAnnouncement: customAnnouncement.trim(),
          endAnnouncementKn:
            existingContest?.endAnnouncementKn || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
          status,
        },
        existingContest?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save contest.');
    }
  };

  const panelBg = darkMode
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';
  const subCardBg = darkMode
    ? 'bg-slate-950/60 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-contest-modal-title"
      data-testid="create-edit-contest-modal"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className={`my-6 w-full max-w-4xl rounded-2xl border shadow-2xl ${panelBg}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/70 px-5 py-4 dark:border-slate-800">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Full Admin Control · Any Duration & Format
            </p>
            <h3 id="create-contest-modal-title" className="mt-0.5 font-serif text-xl font-bold">
              {isEditing ? '✏️ Edit Contest' : '➕ Create New Contest'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[76vh] overflow-y-auto px-5 py-4 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-400 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* Section 1: Identity & Status */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold mb-1">
                1. Contest Name (Kannada / Primary) *
              </label>
              <input
                type="text"
                required
                value={contestName}
                onChange={(e) => setContestName(e.target.value)}
                placeholder="ಉದಾ: ಮಲೆನಾಡು ವಾರದ ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ"
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                data-testid="create-contest-name-input"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                English Subtitle / Reference Name (Optional)
              </label>
              <input
                type="text"
                value={contestNameEn}
                onChange={(e) => setContestNameEn(e.target.value)}
                placeholder="e.g. Malnad Weekly Reporting Challenge"
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">3. Contest Category</label>
              <input
                list="advanced-contest-categories"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
              <datalist id="advanced-contest-categories">
                {CONTEST_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                19. Status {isEditing ? '(Draft / Upcoming / Active / Ended)' : '(Draft or Upcoming — Admin Starts Later)'}
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AdvancedContestStatus)}
                className={`w-full rounded-lg border px-3 py-2 text-sm font-bold ${inputBg}`}
                data-testid="create-contest-status-select"
              >
                <option value="upcoming">Upcoming (🎉 ಹೊಸ ಸ್ಪರ್ಧೆ ಶೀಘ್ರದಲ್ಲೇ ಆರಂಭವಾಗಲಿದೆ!)</option>
                <option value="draft">Draft (Admin Only — Hidden from Public)</option>
                {isEditing && (
                  <>
                    <option value="active">Active (🏆 ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ನಡೆಯುತ್ತಿದೆ!)</option>
                    <option value="ended">Ended (🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ!)</option>
                  </>
                )}
              </select>
              {!isEditing && (
                <p className={`mt-1 text-[11px] ${muted}`}>
                  Creation never auto-opens submissions. Click <strong>▶ Start Contest</strong> after creating to allow participation.
                </p>
              )}
            </div>
          </div>

          {/* Section 2: Description */}
          <div>
            <label className="block text-xs font-bold mb-1">2. Contest Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="ಸ್ಪರ್ಧೆಯ ಉದ್ದೇಶ ಮತ್ತು ವಿವರಣೆ..."
              className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
            />
          </div>

          {/* Section 3: Dates & Times */}
          <div className={`rounded-xl border p-4 space-y-3 ${subCardBg}`}>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Calendar className="h-4 w-4" />
              <span>4 & 5. Schedule (IST — Weekly, Special, Rural, Annual, or Any Duration)</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1">Start Date & Time (IST) *</label>
                <input
                  type="datetime-local"
                  required
                  value={startsLocal}
                  onChange={(e) => setStartsLocal(e.target.value)}
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">End Date & Time (IST) *</label>
                <input
                  type="datetime-local"
                  required
                  value={endsLocal}
                  onChange={(e) => setEndsLocal(e.target.value)}
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                />
              </div>
            </div>
          </div>

          {/* Section 4: Prize Structure */}
          <div className={`rounded-xl border p-4 space-y-3 ${subCardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                6–11. Prize Pool & Winners Configuration
              </span>
              <button
                type="button"
                onClick={handleAutoSumTotal}
                className="rounded-lg border border-amber-500/40 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-200"
              >
                Auto-Calculate Total Prize
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="block text-[11px] font-bold mb-1">6. Total Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={totalPrizeAmountInr}
                  onChange={(e) => setTotalPrizeAmountInr(Math.max(0, Number(e.target.value) || 0))}
                  className={`w-full rounded-lg border px-3 py-2 text-sm font-bold ${inputBg}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold mb-1">7. 1st Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={firstPrizeAmountInr}
                  onChange={(e) => setFirstPrizeAmountInr(Math.max(0, Number(e.target.value) || 0))}
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold mb-1">8. 2nd Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={secondPrizeAmountInr}
                  onChange={(e) =>
                    setSecondPrizeAmountInr(Math.max(0, Number(e.target.value) || 0))
                  }
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold mb-1">9. 3rd Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={thirdPrizeAmountInr}
                  onChange={(e) => setThirdPrizeAmountInr(Math.max(0, Number(e.target.value) || 0))}
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold mb-1">11. No. of Winners</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={numberOfWinners}
                  onChange={(e) => setNumberOfWinners(Math.max(1, Number(e.target.value) || 1))}
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                />
              </div>
            </div>

            {/* 10. Additional Prizes */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className={`text-xs font-semibold ${muted}`}>
                  10. Additional / Special Prizes ({additionalPrizes.length})
                </span>
                <button
                  type="button"
                  onClick={handleAddPrizeRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Additional Prize</span>
                </button>
              </div>
              {additionalPrizes.map((p) => (
                <div key={p.id} className="grid gap-2 sm:grid-cols-[1.5fr_0.7fr_1.5fr_auto]">
                  <input
                    type="text"
                    value={p.title}
                    onChange={(e) => handleUpdatePrizeRow(p.id, { title: e.target.value })}
                    placeholder="Prize title (e.g. 4th Quality Award)"
                    className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                  />
                  <input
                    type="number"
                    min={0}
                    value={p.amountInr}
                    onChange={(e) =>
                      handleUpdatePrizeRow(p.id, {
                        amountInr: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    placeholder="₹ Amount"
                    className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                  />
                  <input
                    type="text"
                    value={p.description || ''}
                    onChange={(e) => handleUpdatePrizeRow(p.id, { description: e.target.value })}
                    placeholder="Optional description"
                    className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                  />
                  <button
                    type="button"
                    onClick={() => handleRemovePrizeRow(p.id)}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    aria-label="Remove additional prize"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Section 5: Rules, Eligibility, Guidelines */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold mb-1">12. Rules and Conditions</label>
              <textarea
                rows={3}
                value={rulesAndConditions}
                onChange={(e) => setRulesAndConditions(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">13. Eligibility Requirements</label>
              <textarea
                rows={3}
                value={eligibilityRequirements}
                onChange={(e) => setEligibilityRequirements(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">14. Submission Guidelines</label>
              <textarea
                rows={3}
                value={submissionGuidelines}
                onChange={(e) => setSubmissionGuidelines(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>
          </div>

          {/* Section 6: Limits, Banner, Contact, Custom Announcement */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold mb-1">
                15. Maximum Submissions per User (0 = Unlimited)
              </label>
              <input
                type="number"
                min={0}
                max={500}
                value={maxSubmissionsPerUser}
                onChange={(e) =>
                  setMaxSubmissionsPerUser(Math.max(0, Number(e.target.value) || 0))
                }
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">17. Contact Information</label>
              <input
                type="text"
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder="Editorial team contact / WhatsApp / Website"
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold mb-1 flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5" />
                <span>16. Optional Contest Banner Image URL</span>
              </label>
              <input
                type="url"
                value={bannerImageUrl}
                onChange={(e) => setBannerImageUrl(e.target.value)}
                placeholder="https://... or /api/media/..."
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
              {bannerImageUrl && (
                <img
                  src={bannerImageUrl}
                  alt="Contest banner preview"
                  className="mt-2 h-28 w-full rounded-lg object-cover border border-slate-300 dark:border-slate-700"
                />
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold mb-1">
                18. Custom Public Announcement (Optional)
              </label>
              <textarea
                rows={2}
                value={customAnnouncement}
                onChange={(e) => setCustomAnnouncement(e.target.value)}
                placeholder="ವಿಶೇಷ ಪ್ರಕಟಣೆ ಅಥವಾ ಸೂಚನೆ (Kannada / English)"
                className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-5 py-4 dark:border-slate-800">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="save-new-contest-btn"
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>{busy ? 'Saving...' : isEditing ? 'Save Contest Changes' : 'Create Contest'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
