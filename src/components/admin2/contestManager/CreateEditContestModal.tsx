import React, { useRef, useState } from 'react';
import {
  Calendar,
  Eye,
  Image as ImageIcon,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { compressCommunityImageFile } from '../../../services/communityClient';
import { fetchContestOverview, getCachedContestOverview } from '../../../services/contestClient';
import type {
  AdvancedContestAdditionalPrize,
  AdvancedContestRecord,
  AdvancedContestStatus,
  CreateOrUpdateAdvancedContestInput,
} from '../../../types/advancedContest';
import type { ContestPublicOverview } from '../../../types/contest';
import {
  CONTEST_CATEGORIES,
  DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
} from '../../../utils/advancedContestHelpers';
import { CompleteContestView } from '../../contest/CompleteContestView';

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
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const bannerFileRef = useRef<HTMLInputElement | null>(null);
  const [contactInfo, setContactInfo] = useState(
    existingContest?.contactInfo || 'ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಸಂಪಾದಕೀಯ ತಂಡ (coffeenadu.in)'
  );
  const [customAnnouncement, setCustomAnnouncement] = useState(
    existingContest?.customAnnouncement || ''
  );
  const [status, setStatus] = useState<AdvancedContestStatus>(
    existingContest?.status || 'upcoming'
  );
  const [archived, setArchived] = useState<boolean>(Boolean(existingContest?.archived));
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [previewOverview, setPreviewOverview] = useState<ContestPublicOverview | null>(() =>
    existingContest?.linkedMonthKey
      ? getCachedContestOverview(existingContest.linkedMonthKey)
      : null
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

  const handleUploadBannerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingBanner(true);
    try {
      const dataUrl = await compressCommunityImageFile(file);
      setBannerImageUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload banner image.');
    } finally {
      setUploadingBanner(false);
      if (bannerFileRef.current) bannerFileRef.current.value = '';
    }
  };

  const buildPayloadFromForm = (): CreateOrUpdateAdvancedContestInput => ({
    contestName: contestName.trim() || 'ಹೊಸ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
    contestNameEn: contestNameEn.trim() || undefined,
    description: description.trim(),
    category: category.trim(),
    startsAtIso: fromIstDatetimeLocal(startsLocal),
    endsAtIso: fromIstDatetimeLocal(endsLocal),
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
    archived,
  });

  const buildPreviewContestRecord = (): AdvancedContestRecord => {
    const payload = buildPayloadFromForm();
    const now = new Date().toISOString();
    return {
      id: existingContest?.id || 'preview_contest',
      linkedMonthKey: existingContest?.linkedMonthKey || 'preview_period',
      contestName: payload.contestName,
      contestNameEn: payload.contestNameEn,
      description: payload.description || '',
      category: payload.category || CONTEST_CATEGORIES[0],
      startsAtIso: payload.startsAtIso,
      endsAtIso: payload.endsAtIso,
      totalPrizeAmountInr: payload.totalPrizeAmountInr,
      firstPrizeAmountInr: payload.firstPrizeAmountInr,
      secondPrizeAmountInr: payload.secondPrizeAmountInr,
      thirdPrizeAmountInr: payload.thirdPrizeAmountInr,
      additionalPrizes: payload.additionalPrizes || [],
      numberOfWinners: payload.numberOfWinners ?? 3,
      rulesAndConditions: payload.rulesAndConditions || '',
      eligibilityRequirements: payload.eligibilityRequirements || '',
      submissionGuidelines: payload.submissionGuidelines || '',
      maxSubmissionsPerUser: payload.maxSubmissionsPerUser ?? 0,
      bannerImageUrl: payload.bannerImageUrl || undefined,
      contactInfo: payload.contactInfo || '',
      customAnnouncement: payload.customAnnouncement || '',
      endAnnouncementKn: payload.endAnnouncementKn || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
      endAnnouncementPublished: Boolean(existingContest?.endAnnouncementPublished),
      endAnnouncementPublishedAt: existingContest?.endAnnouncementPublishedAt,
      status: payload.status,
      archived: Boolean(payload.archived),
      winners: existingContest?.winners || [],
      winnersPublished: Boolean(existingContest?.winnersPublished),
      winnersPublishedAt: existingContest?.winnersPublishedAt,
      startedAt: existingContest?.startedAt,
      startedBy: existingContest?.startedBy,
      endedAt: existingContest?.endedAt,
      endedBy: existingContest?.endedBy,
      autoFinalized: existingContest?.autoFinalized,
      finalLeaderboardSnapshot: existingContest?.finalLeaderboardSnapshot,
      createdAt: existingContest?.createdAt || now,
      updatedAt: now,
      createdBy: existingContest?.createdBy || 'admin',
      updatedBy: 'admin',
    };
  };

  const handleOpenPreview = () => {
    setPreviewOpen(true);
    if (existingContest?.linkedMonthKey) {
      void fetchContestOverview(existingContest.linkedMonthKey)
        .then((ov) => setPreviewOverview(ov))
        .catch(() => {});
    }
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
          ...buildPayloadFromForm(),
          contestName: contestName.trim(),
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
    <>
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
              <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                Full Admin Control · Weekly, Monthly &amp; Custom Contests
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
            {isEditing && existingContest?.status === 'active' && (
              <div
                data-testid="active-contest-edit-safeguard-notice"
                className="flex items-start gap-2.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-xs font-semibold text-[#0F172A] dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200"
              >
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#2563EB] dark:text-[#60A5FA] mt-0.5" />
                <span>
                  Editing this active contest updates details safely without resetting existing participants, news submissions, verified views, leaderboard rankings, or contest ID (
                  <code className="font-mono">{existingContest.id}</code>).
                </span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-400 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                {error}
              </div>
            )}

            {/* Section 1: Identity, Status & Visibility */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1">
                  1. Contest Title (Kannada / Primary) *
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
                  English Subtitle / Reference Title (Optional)
                </label>
                <input
                  type="text"
                  value={contestNameEn}
                  onChange={(e) => setContestNameEn(e.target.value)}
                  placeholder="e.g. Malnad Weekly Reporting Challenge"
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                  data-testid="create-contest-subtitle-input"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">3. Contest Category / Duration Type</label>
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

              {isEditing && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    20. Public Visibility
                  </label>
                  <select
                    value={archived ? 'archived' : 'visible'}
                    onChange={(e) => setArchived(e.target.value === 'archived')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm font-semibold ${inputBg}`}
                    data-testid="edit-contest-visibility-select"
                  >
                    <option value="visible">Publicly Visible (Follows Status — Draft remains hidden)</option>
                    <option value="archived">Hidden / Archived (Preserves all submissions &amp; history)</option>
                  </select>
                </div>
              )}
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
                data-testid="create-contest-description-input"
              />
            </div>

            {/* Section 3: Dates & Times */}
            <div className={`rounded-xl border p-4 space-y-3 ${subCardBg}`}>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                <Calendar className="h-4 w-4" />
                <span>4 &amp; 5. Schedule (IST — Weekly, Monthly, or Any Custom Duration)</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold mb-1">Start Date &amp; Time (IST) *</label>
                  <input
                    type="datetime-local"
                    required
                    value={startsLocal}
                    onChange={(e) => setStartsLocal(e.target.value)}
                    className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">End Date &amp; Time (IST) *</label>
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
                <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                  6–11. Prize Pool &amp; Winners Configuration (1st, 2nd, 3rd &amp; 4th Special Prize)
                </span>
                <button
                  type="button"
                  onClick={handleAutoSumTotal}
                  className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 text-xs font-bold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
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
                    10. 4th Special / Additional Prizes ({additionalPrizes.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddPrizeRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add 4th / Special Prize</span>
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
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                      aria-label="Remove additional prize"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Section 5: Rules, Eligibility, Participation Instructions */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">12. Rules and Guidelines</label>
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
                <label className="block text-xs font-bold mb-1">
                  14. Participation Instructions / Submission Guidelines
                </label>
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
                  15. Submission Limits per User (0 = Unlimited)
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

              <div className="sm:col-span-2 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>16. Contest Banner Image (URL or Upload)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={bannerFileRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleUploadBannerFile(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingBanner}
                      onClick={() => bannerFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingBanner ? 'Processing...' : 'Upload Image'}</span>
                    </button>
                    {bannerImageUrl && (
                      <button
                        type="button"
                        onClick={() => setBannerImageUrl('')}
                        className="rounded-lg border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 cursor-pointer"
                      >
                        Clear Banner
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="text"
                  value={bannerImageUrl}
                  onChange={(e) => setBannerImageUrl(e.target.value)}
                  placeholder="https://... or /api/media/..."
                  className={`w-full rounded-lg border px-3 py-2 text-sm ${inputBg}`}
                  data-testid="create-contest-banner-input"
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="preview-contest-changes-btn"
                onClick={handleOpenPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2 text-xs font-extrabold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
              >
                <Eye className="h-4 w-4" />
                <span>Preview Changes</span>
              </button>
            </div>
            <button
              type="submit"
              disabled={busy}
              data-testid="save-new-contest-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{busy ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Contest'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Live Complete Public Contest Page Preview Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-[#F8FAFC] text-[#0F172A] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          data-testid="admin-contest-full-preview-modal"
        >
          <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#BFDBFE] bg-white px-4 py-3 shadow-sm sm:px-6">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#2563EB]" />
              <span className="text-xs sm:text-sm font-extrabold text-[#0F172A]">
                Complete Public Contest Page Preview — {contestName.trim() || 'Untitled Contest'}
              </span>
            </div>
            <button
              type="button"
              data-testid="close-contest-preview-btn"
              onClick={() => setPreviewOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#1E293B] cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>Close Preview &amp; Continue Editing</span>
            </button>
          </div>

          <CompleteContestView
            contest={buildPreviewContestRecord()}
            overview={previewOverview}
            fallbackRankings={existingContest?.finalLeaderboardSnapshot || []}
            previewMode
            onOpenSubmitModal={() => {}}
            onOpenCommunityPost={() => {}}
          />
        </div>
      )}
    </>
  );
};
