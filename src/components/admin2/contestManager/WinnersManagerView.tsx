import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Eye, Plus, Save, Trash2 } from 'lucide-react';
import type {
  AdvancedContestRecord,
  AdvancedContestWinnerItem,
  AdvancedWinnerPlace,
  SaveAdvancedWinnersInput,
} from '../../../types/advancedContest';
import type { AdminContestEntryView } from '../../../types/contest';
import {
  PUBLIC_WINNERS_HEADING_KN,
  PUBLIC_WINNERS_THANKYOU_KN,
  WINNER_PLACE_LABELS,
  formatWinnerLineKannada,
} from '../../../utils/advancedContestHelpers';

interface WinnersManagerViewProps {
  contests: AdvancedContestRecord[];
  initialContestId?: string;
  entries?: AdminContestEntryView[];
  darkMode: boolean;
  busy?: boolean;
  onSaveWinners: (contestId: string, input: SaveAdvancedWinnersInput) => Promise<void>;
}

interface WinnerRowDraft {
  id: string;
  place: AdvancedWinnerPlace;
  labelKn: string;
  winnerName: string;
  prizeAmountInr: number;
  views: string;
  description: string;
  entryId: string;
}

function buildRowsForContest(contest: AdvancedContestRecord | undefined): WinnerRowDraft[] {
  if (!contest) return [];
  const existing = contest.winners || [];
  const first = existing.find((w) => w.place === 'first');
  const second = existing.find((w) => w.place === 'second');
  const third = existing.find((w) => w.place === 'third');
  const specials = existing.filter((w) => w.place === 'special');

  return [
    {
      id: first?.id || 'win_first',
      place: 'first',
      labelKn: first?.labelKn || WINNER_PLACE_LABELS.first.labelKn,
      winnerName: first?.winnerName || '',
      prizeAmountInr: first?.prizeAmountInr ?? contest.firstPrizeAmountInr ?? 800,
      views: typeof first?.views === 'number' ? String(first.views) : '',
      description: first?.description || '',
      entryId: first?.entryId || '',
    },
    {
      id: second?.id || 'win_second',
      place: 'second',
      labelKn: second?.labelKn || WINNER_PLACE_LABELS.second.labelKn,
      winnerName: second?.winnerName || '',
      prizeAmountInr: second?.prizeAmountInr ?? contest.secondPrizeAmountInr ?? 400,
      views: typeof second?.views === 'number' ? String(second.views) : '',
      description: second?.description || '',
      entryId: second?.entryId || '',
    },
    {
      id: third?.id || 'win_third',
      place: 'third',
      labelKn: third?.labelKn || WINNER_PLACE_LABELS.third.labelKn,
      winnerName: third?.winnerName || '',
      prizeAmountInr: third?.prizeAmountInr ?? contest.thirdPrizeAmountInr ?? 200,
      views: typeof third?.views === 'number' ? String(third.views) : '',
      description: third?.description || '',
      entryId: third?.entryId || '',
    },
    ...specials.map((sp, i) => ({
      id: sp.id || `win_special_${i + 1}`,
      place: 'special' as const,
      labelKn: sp.labelKn || WINNER_PLACE_LABELS.special.labelKn,
      winnerName: sp.winnerName,
      prizeAmountInr: sp.prizeAmountInr,
      views: typeof sp.views === 'number' ? String(sp.views) : '',
      description: sp.description || '',
      entryId: sp.entryId || '',
    })),
  ];
}

export const WinnersManagerView: React.FC<WinnersManagerViewProps> = ({
  contests,
  initialContestId,
  entries = [],
  darkMode,
  busy = false,
  onSaveWinners,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    initialContestId || contests[0]?.id || ''
  );

  useEffect(() => {
    if (initialContestId && contests.some((c) => c.id === initialContestId)) {
      setSelectedId(initialContestId);
    } else if (!contests.some((c) => c.id === selectedId) && contests[0]) {
      setSelectedId(contests[0].id);
    }
  }, [initialContestId, contests, selectedId]);

  const selectedContest = useMemo(
    () => contests.find((c) => c.id === selectedId) || contests[0],
    [contests, selectedId]
  );

  const [rows, setRows] = useState<WinnerRowDraft[]>(() => buildRowsForContest(selectedContest));
  const [showPreview, setShowPreview] = useState<boolean>(true);

  useEffect(() => {
    setRows(buildRowsForContest(selectedContest));
  }, [selectedContest?.id, selectedContest?.updatedAt]);

  const preparedWinners = useMemo<AdvancedContestWinnerItem[]>(() => {
    return rows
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
  }, [rows, entries]);

  const updateRow = (id: string, patch: Partial<WinnerRowDraft>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const pickEntry = (rowId: string, entryId: string) => {
    const found = entries.find((e) => e.id === entryId);
    if (!found) {
      updateRow(rowId, { entryId: '' });
      return;
    }
    const resolvedViews = found.competitionDisplayScore ?? found.eligibleViews ?? 0;
    updateRow(rowId, {
      entryId: found.id,
      winnerName: found.contributorName,
      views: String(resolvedViews),
      description: found.title,
    });
  };

  const addSpecial = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `win_special_${Date.now().toString(36)}`,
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

  const cardBg = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  if (!selectedContest) {
    return (
      <div className={`rounded-xl border p-5 text-sm ${cardBg}`}>
        No contests available yet. Create a contest first.
      </div>
    );
  }

  return (
    <div className={`rounded-xl border p-5 space-y-5 ${cardBg}`} data-testid="winners-manager-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-bold flex items-center gap-2">
            <Award className="h-5 w-5 text-[#3B82F6]" />
            <span>🏆 Manage Contest Winners</span>
          </h3>
          <p className={`text-xs ${muted}`}>
            Manually select 1st, 2nd, 3rd & special award winners, preview public Kannada layout,
            and publish without altering leaderboard rankings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedContest.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className={`rounded-lg border px-3 py-2 text-xs font-bold ${inputBg}`}
            aria-label="Select contest for winners"
          >
            {contests.map((c) => (
              <option key={c.id} value={c.id}>
                {c.contestName} ({c.status.toUpperCase()})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={addSpecial}
            className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs font-bold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Special Award</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{showPreview ? 'Hide Preview' : 'Preview'}</span>
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {rows.map((row) => {
          const meta = WINNER_PLACE_LABELS[row.place];
          return (
            <div
              key={row.id}
              className={`rounded-xl border p-3.5 ${
                darkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold">
                  {meta.emoji} {row.labelKn} ({meta.labelEn})
                </span>
                {row.place === 'special' && (
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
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
                      Optional Entry Picker
                    </label>
                    <select
                      value={row.entryId}
                      onChange={(e) => pickEntry(row.id, e.target.value)}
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
                    onChange={(e) => updateRow(row.id, { winnerName: e.target.value })}
                    placeholder="ವಿಜೇತರ ಹೆಸರು"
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
                      updateRow(row.id, {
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
                    onChange={(e) => updateRow(row.id, { views: e.target.value })}
                    placeholder="ಉದಾ: 139"
                    className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                  />
                </div>

                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${muted}`}>
                    {row.place === 'special' ? 'Special Award Label (Kn)' : 'Optional Description'}
                  </label>
                  {row.place === 'special' ? (
                    <input
                      type="text"
                      value={row.labelKn}
                      onChange={(e) => updateRow(row.id, { labelKn: e.target.value })}
                      className={`w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                    />
                  ) : (
                    <input
                      type="text"
                      value={row.description}
                      onChange={(e) => updateRow(row.id, { description: e.target.value })}
                      placeholder="Optional note / article title"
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
                    onChange={(e) => updateRow(row.id, { description: e.target.value })}
                    placeholder="Optional description for special award winner"
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Live Public Preview */}
      {showPreview && (
        <div className="rounded-xl border-2 border-[#BFDBFE] bg-[#EFF6FF] p-4 text-[#0F172A] space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
            Public Website Kannada Display Preview
          </p>
          <h4 className="font-serif text-lg font-extrabold text-[#0F172A]">
            {PUBLIC_WINNERS_HEADING_KN}
          </h4>
          {preparedWinners.length === 0 ? (
            <p className="text-xs italic text-slate-600">
              Enter winner names above to preview the Kannada winners list.
            </p>
          ) : (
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
          )}
          <p className="pt-1 text-xs font-semibold text-[#2563EB]">
            {PUBLIC_WINNERS_THANKYOU_KN}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
        <div className={`text-xs ${muted}`}>
          Status:{' '}
          <strong>
            {selectedContest.winnersPublished
              ? 'PUBLISHED PUBLICLY'
              : 'DRAFT / NOT YET PUBLISHED'}
          </strong>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void onSaveWinners(selectedContest.id, {
                winners: preparedWinners,
                publish: false,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save Winners Privately</span>
          </button>
          <button
            type="button"
            disabled={busy || preparedWinners.length === 0}
            onClick={() =>
              void onSaveWinners(selectedContest.id, {
                winners: preparedWinners,
                publish: true,
              })
            }
            data-testid="publish-winners-publicly-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Publish Winners Publicly</span>
          </button>
        </div>
      </div>
    </div>
  );
};
