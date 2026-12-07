import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Megaphone, RotateCcw } from 'lucide-react';
import type { AdvancedContestRecord } from '../../../types/advancedContest';
import { DEFAULT_CONTEST_END_ANNOUNCEMENT_KN } from '../../../utils/advancedContestHelpers';

interface ContestAnnouncementsViewProps {
  contests: AdvancedContestRecord[];
  initialContestId?: string;
  darkMode: boolean;
  busy?: boolean;
  onSaveAnnouncement: (
    contestId: string,
    payload: {
      customAnnouncement: string;
      endAnnouncementKn: string;
      endAnnouncementPublished: boolean;
    }
  ) => Promise<void>;
}

export const ContestAnnouncementsView: React.FC<ContestAnnouncementsViewProps> = ({
  contests,
  initialContestId,
  darkMode,
  busy = false,
  onSaveAnnouncement,
}) => {
  const [selectedId, setSelectedId] = useState<string>(initialContestId || contests[0]?.id || '');

  useEffect(() => {
    if (initialContestId && contests.some((c) => c.id === initialContestId)) {
      setSelectedId(initialContestId);
    } else if (!contests.some((c) => c.id === selectedId) && contests[0]) {
      setSelectedId(contests[0].id);
    }
  }, [initialContestId, contests, selectedId]);

  const contest = useMemo(
    () => contests.find((c) => c.id === selectedId) || contests[0],
    [contests, selectedId]
  );

  const [customAnnouncement, setCustomAnnouncement] = useState(contest?.customAnnouncement || '');
  const [endAnnouncementKn, setEndAnnouncementKn] = useState(
    contest?.endAnnouncementKn || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
  );
  const [endAnnouncementPublished, setEndAnnouncementPublished] = useState(
    Boolean(contest?.endAnnouncementPublished)
  );

  useEffect(() => {
    if (!contest) return;
    setCustomAnnouncement(contest.customAnnouncement || '');
    setEndAnnouncementKn(contest.endAnnouncementKn || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN);
    setEndAnnouncementPublished(Boolean(contest.endAnnouncementPublished));
  }, [contest?.id, contest?.updatedAt]);

  const cardBg = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  if (!contest) {
    return (
      <div className={`rounded-xl border p-5 text-sm ${cardBg}`}>
        No contests available yet.
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border p-5 space-y-4 ${cardBg}`}
      data-testid="contest-announcements-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-bold flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-[#3B82F6]" />
            <span>📢 Contest Announcements</span>
          </h3>
          <p className={`text-xs ${muted}`}>
            Publish live Kannada or bilingual notices visible immediately to all public website
            visitors.
          </p>
        </div>

        <select
          value={contest.id}
          onChange={(e) => setSelectedId(e.target.value)}
          className={`rounded-lg border px-3 py-2 text-xs font-bold ${inputBg}`}
          aria-label="Select contest for announcements"
        >
          {contests.map((c) => (
            <option key={c.id} value={c.id}>
              {c.contestName} ({c.status.toUpperCase()})
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-3">
        <div>
          <label className="block text-xs font-bold mb-1">
            Active / Upcoming Custom Announcement Banner
          </label>
          <textarea
            rows={3}
            value={customAnnouncement}
            onChange={(e) => setCustomAnnouncement(e.target.value)}
            placeholder="ಉದಾ: ಹೊಸ ಸುದ್ದಿ ಸ್ಪರ್ಧೆಯ ವಿಶೇಷ ಪ್ರಕಟಣೆ..."
            className={`w-full rounded-xl border px-3 py-2 text-sm ${inputBg}`}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-xs font-bold">Contest End Announcement (Kannada)</label>
            <button
              type="button"
              onClick={() => setEndAnnouncementKn(DEFAULT_CONTEST_END_ANNOUNCEMENT_KN)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Use Official Default</span>
            </button>
          </div>
          <textarea
            rows={4}
            value={endAnnouncementKn}
            onChange={(e) => setEndAnnouncementKn(e.target.value)}
            className={`w-full rounded-xl border px-3 py-2 text-sm ${inputBg}`}
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={endAnnouncementPublished}
            onChange={(e) => setEndAnnouncementPublished(e.target.checked)}
            className="h-4 w-4 rounded border-[#2563EB] accent-[#2563EB]"
          />
          <span>Display Contest End Announcement publicly when contest status is ENDED</span>
        </label>
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-200/70 dark:border-slate-800">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void onSaveAnnouncement(contest.id, {
              customAnnouncement: customAnnouncement.trim(),
              endAnnouncementKn: endAnnouncementKn.trim() || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
              endAnnouncementPublished,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>{busy ? 'Publishing...' : 'Save & Publish Announcement'}</span>
        </button>
      </div>
    </div>
  );
};
