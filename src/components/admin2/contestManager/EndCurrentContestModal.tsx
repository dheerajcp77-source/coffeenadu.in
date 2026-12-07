import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Eye,
  Flag,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdvancedContestRecord,
  AdvancedContestWinnerItem,
  AdvancedWinnerPlace,
  EndCurrentContestInput,
} from '../../../types/advancedContest';
import type { AdminContestEntryView } from '../../../types/contest';
import {
  DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
  PUBLIC_CONTEST_ENDED_HEADING_KN,
  PUBLIC_WINNERS_HEADING_KN,
  PUBLIC_WINNERS_THANKYOU_KN,
  WINNER_PLACE_LABELS,
  formatWinnerLineKannada,
} from '../../../utils/advancedContestHelpers';

interface EndCurrentContestModalProps {
  contest: AdvancedContestRecord;
  entries?: AdminContestEntryView[];
  darkMode: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirmPublishEnd: (contestId: string, input: EndCurrentContestInput) => Promise<void>;
}

interface WinnerFormRow {
  id: string;
  place: AdvancedWinnerPlace;
  labelKn: string;
  winnerName: string;
  prizeAmountInr: number;
  views: string;
  description: string;
  entryId: string;
}

function buildInitialWinnerRows(contest: AdvancedContestRecord): WinnerFormRow[] {
  const existing = Array.isArray(contest.winners) ? contest.winners : [];
  const findByPlace = (place: AdvancedWinnerPlace) => existing.find((w) => w.place === place);

  const first = findByPlace('first');
  const second = findByPlace('second');
  const third = findByPlace('third');
  const specials = existing.filter((w) => w.place === 'special');

  const rows: WinnerFormRow[] = [
    {
      id: first?.id || 'row_first',
      place: 'first',
      labelKn: first?.labelKn || WINNER_PLACE_LABELS.first.labelKn,
      winnerName: first?.winnerName || '',
      prizeAmountInr: first?.prizeAmountInr ?? contest.firstPrizeAmountInr ?? 800,
      views: typeof first?.views === 'number' ? String(first.views) : '',
      description: first?.description || '',
      entryId: first?.entryId || '',
    },
    {
      id: second?.id || 'row_second',
      place: 'second',
      labelKn: second?.labelKn || WINNER_PLACE_LABELS.second.labelKn,
      winnerName: second?.winnerName || '',
      prizeAmountInr: second?.prizeAmountInr ?? contest.secondPrizeAmountInr ?? 400,
      views: typeof second?.views === 'number' ? String(second.views) : '',
      description: second?.description || '',
      entryId: second?.entryId || '',
    },
    {
      id: third?.id || 'row_third',
      place: 'third',
      labelKn: third?.labelKn || WINNER_PLACE_LABELS.third.labelKn,
      winnerName: third?.winnerName || '',
      prizeAmountInr: third?.prizeAmountInr ?? contest.thirdPrizeAmountInr ?? 200,
      views: typeof third?.views === 'number' ? String(third.views) : '',
      description: third?.description || '',
      entryId: third?.entryId || '',
    },
    ...specials.map((sp, i) => ({
      id: sp.id || `row_special_${i + 1}`,
      place: 'special' as const,
      labelKn: sp.labelKn || WINNER_PLACE_LABELS.special.labelKn,
      winnerName: sp.winnerName,
      prizeAmountInr: sp.prizeAmountInr,
      views: typeof sp.views === 'number' ? String(sp.views) : '',
      description: sp.description || '',
      entryId: sp.entryId || '',
    })),
  ];

  return rows;
}

export const EndCurrentContestModal: React.FC<EndCurrentContestModalProps> = ({
  contest,
  entries = [],
  darkMode,
  busy = false,
  onClose,
  onConfirmPublishEnd,
}) => {
  const alreadyEnded = contest.status === 'ended' && contest.endAnnouncementPublished;
  const [allowEditEnded, setAllowEditEnded] = useState(false);
  const [announcementKn, setAnnouncementKn] = useState<string>(
    contest.endAnnouncementKn?.trim() || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
  );
  const [winnerRows, setWinnerRows] = useState<WinnerFormRow[]>(() =>
    buildInitialWinnerRows(contest)
  );
  const [publishWinners, setPublishWinners] = useState<boolean>(true);
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [finalConfirmStep, setFinalConfirmStep] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string>('');

  const preparedWinners = useMemo<AdvancedContestWinnerItem[]>(() => {
    return winnerRows
      .filter((r) => r.winnerName.trim().length > 0)
      .map((r, idx) => {
        const meta = WINNER_PLACE_LABELS[r.place];
        const linked = entries.find((e) => e.id === r.entryId);
        const parsedViews =
          r.views.trim() !== '' && Number.isFinite(Number(r.views))
            ? Math.max(0, Math.round(Number(r.views)))
            : linked
            ? Math.max(0, Math.round(linked.competitionDisplayScore ?? linked.eligibleViews ?? 0))
            : undefined;
        return {
          id: r.id,
          place: r.place,
          rankOrder: r.place === 'special' ? 4 + idx : meta.defaultOrder,
          labelKn: r.labelKn.trim() || meta.labelKn,
          labelEn: meta.labelEn,
          winnerName: r.winnerName.trim(),
          prizeAmountInr: Math.max(0, Number(r.prizeAmountInr) || 0),
          ...(parsedViews !== undefined ? { views: parsedViews } : {}),
          description: r.description.trim() || undefined,
          entryId: linked?.id || (r.entryId || undefined),
          articleTitle: linked?.title,
          articleSlug: linked?.slug,
        };
      });
  }, [winnerRows, entries]);

  const handleUpdateRow = (id: string, patch: Partial<WinnerFormRow>) => {
    setWinnerRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handlePickEntryForRow = (rowId: string, entryId: string) => {
    const found = entries.find((e) => e.id === entryId);
    if (!found) {
      handleUpdateRow(rowId, { entryId: '' });
      return;
    }
    const resolvedViews = found.competitionDisplayScore ?? found.eligibleViews ?? 0;
    handleUpdateRow(rowId, {
      entryId: found.id,
      winnerName: found.contributorName,
      views: String(resolvedViews),
      description: found.title,
    });
  };

  const handleAddSpecialWinner = () => {
    setWinnerRows((prev) => [
      ...prev,
      {
        id: `row_special_${Date.now().toString(36)}`,
        place: 'special',
        labelKn: 'ವಿಶೇಷ ಬಹುಮಾನ',
        winnerName: '',
        prizeAmountInr: 100,
        views: '',
        description: '',
        entryId: '',
      },
    ]);
  };

  const handleRemoveSpecialWinner = (id: string) => {
    setWinnerRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleOpenFinalConfirm = () => {
    if (alreadyEnded && !allowEditEnded) {
      setLocalError(
        'This contest has already been ended. Enable "Update Already-Ended Announcement" only if you intentionally want to revise the published text.'
      );
      return;
    }
    if (announcementKn.trim().length < 5) {
      setLocalError('Please enter a valid Kannada end announcement before publishing.');
      return;
    }
    setLocalError('');
    setFinalConfirmStep(true);
  };

  const handleFinalPublish = async () => {
    setLocalError('');
    try {
      await onConfirmPublishEnd(contest.id, {
        announcementKn: announcementKn.trim(),
        winners: preparedWinners,
        publishWinners: publishWinners && preparedWinners.length > 0,
        allowUpdateIfAlreadyEnded: alreadyEnded && allowEditEnded,
      });
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to publish contest end.');
      setFinalConfirmStep(false);
    }
  };

  const panelBg = darkMode
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const subCardBg = darkMode
    ? 'bg-slate-950/70 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const inputBg = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="end-contest-modal-title"
      data-testid="end-current-contest-modal"
    >
      <div className={`my-6 w-full max-w-4xl rounded-2xl border shadow-2xl ${panelBg}`}>
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/70 px-5 py-4 dark:border-slate-800">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              <Flag className="h-4 w-4" />
              <span>End Current Contest · Confirmation & Announcement</span>
            </div>
            <h3 id="end-contest-modal-title" className="mt-1 font-serif text-xl font-bold">
              🏁 End Current Contest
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

        {/* Body */}
        <div className="max-h-[78vh] overflow-y-auto px-5 py-4 space-y-5">
          {/* Contest Summary Card */}
          <div className={`rounded-xl border p-4 ${subCardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className={`text-[11px] font-bold uppercase tracking-wider ${muted}`}>
                  Current Contest Being Managed
                </p>
                <h4 className="mt-0.5 text-base font-bold sm:text-lg">{contest.contestName}</h4>
                {contest.contestNameEn && (
                  <p className={`text-xs ${muted}`}>{contest.contestNameEn}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1.5 text-sm font-extrabold text-[#2563EB] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-[#60A5FA]">
                  Prize: ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')}
                </span>
                <span
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase ${
                    contest.status === 'ended'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                  }`}
                >
                  Status: {contest.status.toUpperCase()}
                </span>
              </div>
            </div>
          </div>

          {/* Duplicate End Protection Notice */}
          {alreadyEnded && (
            <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-4 text-sm text-[#0F172A] dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB] dark:text-[#60A5FA]" />
                <div className="space-y-2">
                  <p className="font-bold">
                    This contest is already marked ENDED and its announcement is published.
                  </p>
                  <p className="text-xs">
                    Duplicate contest-ending operations are prevented automatically. If you want to
                    update the published announcement or winners list, check the box below.
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowEditEnded}
                      onChange={(e) => setAllowEditEnded(e.target.checked)}
                      className="h-4 w-4 rounded border-[#2563EB] accent-[#2563EB]"
                    />
                    <span>I want to update the already-ended announcement / winners</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {localError && (
            <div className="rounded-xl border border-rose-400 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {localError}
            </div>
          )}

          {!finalConfirmStep ? (
            <>
              {/* Step 1A: Editable Kannada Announcement */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="end-announcement-kn"
                    className="text-sm font-bold flex items-center gap-1.5"
                  >
                    <span>📢 Contest End Announcement (Kannada — Editable before publishing)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setAnnouncementKn(DEFAULT_CONTEST_END_ANNOUNCEMENT_KN)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Official Kannada Default</span>
                  </button>
                </div>
                <textarea
                  id="end-announcement-kn"
                  rows={4}
                  value={announcementKn}
                  onChange={(e) => setAnnouncementKn(e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2563EB] ${inputBg}`}
                  placeholder={DEFAULT_CONTEST_END_ANNOUNCEMENT_KN}
                  data-testid="end-announcement-textarea"
                />
                <p className={`text-xs ${muted}`}>
                  Tip: Uses generic wording (“ಮುಂದಿನ ಸ್ಪರ್ಧೆ”) so future contests can be weekly,
                  special, rural, or any duration.
                </p>
              </div>

              {/* Step 1B: Integrated Winners Management */}
              <div className={`rounded-xl border p-4 space-y-4 ${subCardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold flex items-center gap-1.5">
                      <Award className="h-4 w-4 text-[#3B82F6]" />
                      <span>🏆 Winners Management (Manual Admin Selection Only)</span>
                    </h4>
                    <p className={`text-xs ${muted}`}>
                      Enter winner names, prize amounts, and optional descriptions. Never auto-selects
                      or alters leaderboard rankings.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPreview((p) => !p)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
                      data-testid="toggle-winners-preview-btn"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                      <span>{showPreview ? 'Hide Public Preview' : 'Preview Winners List'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddSpecialWinner}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Special Award</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {winnerRows.map((row) => {
                    const meta = WINNER_PLACE_LABELS[row.place];
                    return (
                      <div
                        key={row.id}
                        className={`rounded-xl border p-3 ${
                          darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <span className="text-xs font-extrabold">
                            {meta.emoji} {row.labelKn} ({meta.labelEn})
                          </span>
                          {row.place === 'special' && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSpecialWinner(row.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                          {entries.length > 0 && (
                            <div>
                              <label className={`block text-[11px] font-semibold mb-1 ${muted}`}>
                                Pick Participant (Optional)
                              </label>
                              <select
                                value={row.entryId}
                                onChange={(e) => handlePickEntryForRow(row.id, e.target.value)}
                                className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                              >
                                <option value="">-- Enter Manually --</option>
                                {entries.map((entry) => (
                                  <option key={entry.id} value={entry.id}>
                                    {entry.contributorName} — {entry.title.slice(0, 38)} (
                                    {entry.competitionDisplayScore ?? entry.eligibleViews} views)
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div>
                            <label className={`block text-[11px] font-semibold mb-1 ${muted}`}>
                              Winner Name
                            </label>
                            <input
                              type="text"
                              value={row.winnerName}
                              onChange={(e) =>
                                handleUpdateRow(row.id, { winnerName: e.target.value })
                              }
                              placeholder="ವಿಜೇತರ ಹೆಸರು (Winner Name)"
                              className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                            />
                          </div>

                          <div>
                            <label className={`block text-[11px] font-semibold mb-1 ${muted}`}>
                              Prize Amount (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={row.prizeAmountInr}
                              onChange={(e) =>
                                handleUpdateRow(row.id, {
                                  prizeAmountInr: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                            />
                          </div>

                          <div>
                            <label className={`block text-[11px] font-semibold mb-1 ${muted}`}>
                              Views (ವೀಕ್ಷಣೆಗಳು)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={row.views}
                              onChange={(e) =>
                                handleUpdateRow(row.id, { views: e.target.value })
                              }
                              placeholder="ಉದಾ: 139"
                              className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                            />
                          </div>

                          <div>
                            <label className={`block text-[11px] font-semibold mb-1 ${muted}`}>
                              {row.place === 'special'
                                ? 'Award Title (Kannada)'
                                : 'Optional Description'}
                            </label>
                            {row.place === 'special' ? (
                              <input
                                type="text"
                                value={row.labelKn}
                                onChange={(e) =>
                                  handleUpdateRow(row.id, { labelKn: e.target.value })
                                }
                                placeholder="ವಿಶೇಷ ಬಹುಮಾನ / 4ನೇ ಬಹುಮಾನ"
                                className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                              />
                            ) : (
                              <input
                                type="text"
                                value={row.description}
                                onChange={(e) =>
                                  handleUpdateRow(row.id, { description: e.target.value })
                                }
                                placeholder="ಸುದ್ದಿ ಶೀರ್ಷಿಕೆ / ಟಿಪ್ಪಣಿ (Optional)"
                                className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                              />
                            )}
                          </div>
                        </div>

                        {row.place === 'special' && (
                          <div className="mt-2">
                            <input
                              type="text"
                              value={row.description}
                              onChange={(e) =>
                                handleUpdateRow(row.id, { description: e.target.value })
                              }
                              placeholder="Optional description / article note for special award winner"
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishWinners}
                    onChange={(e) => setPublishWinners(e.target.checked)}
                    className="h-4 w-4 rounded border-[#2563EB] accent-[#2563EB]"
                  />
                  <span>Publish entered winners list publicly along with the Contest End Announcement</span>
                </label>

                {/* Live Public Kannada Preview */}
                {showPreview && (
                  <div
                    data-testid="end-contest-public-preview"
                    className="rounded-xl border-2 border-[#BFDBFE] bg-[#F8FAFC] p-4 text-[#0F172A] space-y-3"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-rose-700">
                      Live Public Kannada Preview
                    </div>
                    <h5 className="font-serif text-lg font-extrabold text-rose-900">
                      {PUBLIC_CONTEST_ENDED_HEADING_KN}
                    </h5>
                    <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-line">
                      {announcementKn}
                    </p>

                    {preparedWinners.length > 0 && publishWinners && (
                      <div className="mt-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 space-y-2">
                        <p className="font-serif text-base font-extrabold text-[#0F172A]">
                          {PUBLIC_WINNERS_HEADING_KN}
                        </p>
                        <ul className="space-y-1.5 text-sm font-bold text-[#0F172A]">
                          {preparedWinners.map((w) => (
                            <li key={w.id}>
                              {formatWinnerLineKannada(w)}
                              {w.description && (
                                <span className="block text-xs font-normal text-slate-600 ml-6">
                                  {w.description}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                        <p className="pt-1 text-xs font-semibold text-[#2563EB]">
                          {PUBLIC_WINNERS_THANKYOU_KN}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Preservation Guarantee */}
              <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 text-xs text-[#0F172A] dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-200 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#2563EB] dark:text-[#60A5FA] mt-0.5" />
                <div>
                  <strong>Data Preservation Guarantee:</strong> Publishing Contest End will set this
                  contest to <strong>ENDED</strong>, prevent new submissions for this contest, and
                  display your announcement to all website users. All previously submitted news,
                  user records, views, points, and leaderboard history remain 100% preserved.
                </div>
              </div>
            </>
          ) : (
            /* Step 2: Final Confirmation Screen */
            <div
              data-testid="end-contest-final-confirm-panel"
              className="rounded-xl border-2 border-rose-500/60 bg-rose-50/80 p-5 text-slate-900 dark:bg-rose-950/40 dark:text-slate-100 space-y-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <h4 className="font-serif text-lg font-extrabold text-rose-900 dark:text-rose-200">
                    Final Confirmation Required
                  </h4>
                  <p className="mt-1 text-sm">
                    Are you sure you want to end <strong>{contest.contestName}</strong> and publish
                    this announcement to ALL website visitors right now?
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-rose-200 bg-white p-3.5 text-slate-900 space-y-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                <p className="text-xs font-bold uppercase text-rose-700 dark:text-rose-300">
                  {PUBLIC_CONTEST_ENDED_HEADING_KN}
                </p>
                <p className="text-sm whitespace-pre-line">{announcementKn}</p>
                {preparedWinners.length > 0 && publishWinners ? (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                    <p className="font-bold">{PUBLIC_WINNERS_HEADING_KN}</p>
                    {preparedWinners.map((w) => (
                      <p key={w.id}>{formatWinnerLineKannada(w)}</p>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-slate-500">
                    (No winners entered yet — you can add & publish winners anytime from Manage
                    Winners.)
                  </p>
                )}
              </div>

              <ul className="space-y-1 text-xs list-disc pl-5">
                <li>Contest status will immediately change to <strong>ENDED</strong>.</li>
                <li>New submissions for this contest will be blocked.</li>
                <li>All existing articles, users, points, and records will remain safely preserved.</li>
                <li>Public visitors will see the announcement and published winners immediately.</li>
              </ul>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-5 py-4 dark:border-slate-800">
          <button
            type="button"
            disabled={busy}
            onClick={() => (finalConfirmStep ? setFinalConfirmStep(false) : onClose())}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {finalConfirmStep ? '← Back to Edit' : 'Cancel'}
          </button>

          {!finalConfirmStep ? (
            <button
              type="button"
              disabled={busy || (alreadyEnded && !allowEditEnded)}
              onClick={handleOpenFinalConfirm}
              data-testid="publish-contest-end-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <Flag className="h-4 w-4" />
              <span>Publish Contest End Announcement</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFinalPublish()}
              data-testid="confirm-final-publish-end-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{busy ? 'Publishing...' : 'Confirm & End Contest Now'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
