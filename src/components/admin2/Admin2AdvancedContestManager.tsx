import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  Flag,
  History,
  Lock,
  Megaphone,
  PauseCircle,
  PlayCircle,
  Plus,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { ContestAdminOverview } from '../../types/contest';
import {
  DEFAULT_KANNADA_END_ANNOUNCEMENT,
  DEFAULT_KANNADA_WINNERS_CLOSING,
  type ManagedContestAdditionalPrize,
  type ManagedContestCreateInput,
  type ManagedContestEntry,
  type ManagedContestParticipantContact,
  type ManagedContestRecord,
  type ManagedContestStatus,
  type ManagedContestWinner,
} from '../../types/managedContest';
import { buildFormattedKannadaWinners } from '../../utils/managedContestSanitizer';
import {
  activateManagedContest,
  archiveManagedContest,
  createNewManagedContest,
  deactivateManagedContest,
  endManagedContestAtomic,
  ensureLegacyMonthlyContestSeeded,
  fetchAdminContestContacts,
  publishManagedAnnouncement,
  saveAndPublishManagedWinners,
  subscribeToAdminManagedContests,
  subscribeToManagedContestEntries,
  toggleManagedAnnouncementActive,
  updateManagedContestEntryStatus,
  updateManagedContestFields,
} from '../../services/managedContestStore';

type AdvancedContestPanel =
  | 'overview'
  | 'end-contest'
  | 'create-contest'
  | 'manage-contests'
  | 'manage-winners'
  | 'announcements'
  | 'history';

interface Admin2AdvancedContestManagerProps {
  darkMode?: boolean;
  legacyOverview?: ContestAdminOverview | null;
  onLegacyStateChanged?: () => Promise<void> | void;
  onOpenLegacyTab?: (tab: 'participants' | 'entries' | 'winners' | 'settings') => void;
}

function toDatetimeLocalValue(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function fromDatetimeLocalValue(val: string, fallbackIso: string): string {
  if (!val) return fallbackIso;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallbackIso;
}

function formatReadableDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

function buildEmptyCreateDraft(): ManagedContestCreateInput {
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    name: '',
    nameKn: '',
    description: '',
    category: 'Special News Contest',
    startDateIso: now.toISOString(),
    endDateIso: nextWeek.toISOString(),
    totalPrizeAmount: 5000,
    firstPrizeAmount: 2500,
    secondPrizeAmount: 1500,
    thirdPrizeAmount: 1000,
    additionalPrizes: [],
    winnerCount: 3,
    rulesAndConditions:
      '1. ಸುದ್ದಿ ಸಂಪೂರ್ಣವಾಗಿ ಮೂಲ ಮತ್ತು ಸತ್ಯಾಸತ್ಯತೆಯಿಂದ ಕೂಡಿರಬೇಕು.\n2. ಸ್ಥಳೀಯ ಘಟನೆಗಳು, ಅಭಿವೃದ್ಧಿ, ಕೃಷಿ ಅಥವಾ ಸಾರ್ವಜನಿಕ ಹಿತಾಸಕ್ತಿ ವರದಿಗಳಿಗೆ ಆದ್ಯತೆ.\n3. ನಕಲಿ ವೀಕ್ಷಣೆಗಳು ಅಥವಾ ಸ್ಪ್ಯಾಮ್ ಅನುಮತಿಸಲಾಗುವುದಿಲ್ಲ.',
    eligibilityRequirements:
      'ಕೊಪ್ಪ, ಶೃಂಗೇರಿ, ಜಯಪುರ, ಬಾಳೆಹೊನ್ನೂರು ಹಾಗೂ ಮಲೆನಾಡು ಭಾಗದ ಎಲ್ಲಾ ನೋಂದಾಯಿತ ಓದುಗರು ಭಾಗವಹಿಸಬಹುದು.',
    submissionGuidelines:
      'ಕನಿಷ್ಠ 100 ಪದಗಳ ಕನ್ನಡ ವರದಿ, ನಿಖರ ಸ್ಥಳ ಮತ್ತು ಲಭ್ಯವಿದ್ದರೆ ಮೂಲ ಫೋಟೋದೊಂದಿಗೆ ಸಲ್ಲಿಸಿ.',
    maxSubmissionsPerUser: 5,
    bannerImageUrl: '',
    contactInfo: 'editor@coffeenadu.in',
    customAnnouncement: '',
    status: 'active',
  };
}

export const Admin2AdvancedContestManager: React.FC<Admin2AdvancedContestManagerProps> = ({
  darkMode = false,
  legacyOverview,
  onLegacyStateChanged,
  onOpenLegacyTab,
}) => {
  const [contests, setContests] = useState<ManagedContestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [activePanel, setActivePanel] = useState<AdvancedContestPanel>('overview');

  // End Current Contest state
  const [selectedEndContestId, setSelectedEndContestId] = useState<string>('');
  const [endAnnouncementText, setEndAnnouncementText] = useState<string>(
    DEFAULT_KANNADA_END_ANNOUNCEMENT
  );
  const [showEndFinalConfirm, setShowEndFinalConfirm] = useState(false);
  const [includeWinnersWithEnd, setIncludeWinnersWithEnd] = useState(false);
  const [endFirstWinnerName, setEndFirstWinnerName] = useState('');
  const [endSecondWinnerName, setEndSecondWinnerName] = useState('');
  const [endThirdWinnerName, setEndThirdWinnerName] = useState('');

  // Create / Edit Contest state
  const [editingContestId, setEditingContestId] = useState<string | null>(null);
  const [contestDraft, setContestDraft] = useState<ManagedContestCreateInput>(buildEmptyCreateDraft);

  // Manage All Contests state
  const [manageGroupTab, setManageGroupTab] = useState<'active' | 'upcoming' | 'ended' | 'draft'>(
    'active'
  );
  const [inspectContestId, setInspectContestId] = useState<string | null>(null);
  const [inspectMode, setInspectMode] = useState<'details' | 'submissions' | 'participants'>(
    'details'
  );
  const [inspectedEntries, setInspectedEntries] = useState<ManagedContestEntry[]>([]);
  const [inspectedContacts, setInspectedContacts] = useState<ManagedContestParticipantContact[]>(
    []
  );

  // Manage Winners state
  const [winnerContestId, setWinnerContestId] = useState<string>('');
  const [firstWinner, setFirstWinner] = useState({ name: '', amountInr: 800, description: '' });
  const [secondWinner, setSecondWinner] = useState({ name: '', amountInr: 400, description: '' });
  const [thirdWinner, setThirdWinner] = useState({ name: '', amountInr: 200, description: '' });
  const [specialWinners, setSpecialWinners] = useState<
    Array<{ id: string; prizeLabelKn: string; winnerName: string; amountInr: number; description: string }>
  >([]);

  // Announcements state
  const [annContestId, setAnnContestId] = useState<string>('');
  const [annTitle, setAnnTitle] = useState('');
  const [annKind, setAnnKind] = useState<'general' | 'upcoming' | 'end' | 'winner'>('general');
  const [annMessage, setAnnMessage] = useState('');

  useEffect(() => {
    const unsub = subscribeToAdminManagedContests((state) => {
      setContests(state.contests);
      setLoading(state.loading);
      if (state.error) setError(state.error);
    });
    return unsub;
  }, []);

  // Ensure the initial ₹1,500 monthly contest is bridged cleanly in `/contests/legacy-monthly-1500`
  useEffect(() => {
    void ensureLegacyMonthlyContestSeeded({
      selectedMonth: legacyOverview?.selectedMonth || null,
      submissionCount: legacyOverview?.summary?.totalEntries ?? 0,
      participantCount: legacyOverview?.summary?.totalParticipants ?? 0,
    });
  }, [
    legacyOverview?.selectedMonth,
    legacyOverview?.summary?.totalEntries,
    legacyOverview?.summary?.totalParticipants,
  ]);

  // Subscribe to entries when inspecting a custom contest's submissions/participants
  useEffect(() => {
    if (!inspectContestId || inspectMode === 'details') {
      setInspectedEntries([]);
      setInspectedContacts([]);
      return;
    }
    const target = contests.find((c) => c.id === inspectContestId);
    if (!target || target.isLegacyMonthlyContest) {
      setInspectedEntries([]);
      setInspectedContacts([]);
      return;
    }
    const unsub = subscribeToManagedContestEntries(inspectContestId, true, (list) => {
      setInspectedEntries(list);
    });
    void fetchAdminContestContacts(inspectContestId).then(setInspectedContacts);
    return unsub;
  }, [inspectContestId, inspectMode, contests]);

  const activeContests = useMemo(
    () => contests.filter((c) => c.status === 'active'),
    [contests]
  );
  const upcomingContests = useMemo(
    () => contests.filter((c) => c.status === 'upcoming'),
    [contests]
  );
  const endedContests = useMemo(
    () => contests.filter((c) => c.status === 'ended'),
    [contests]
  );
  const draftContests = useMemo(
    () => contests.filter((c) => c.status === 'draft'),
    [contests]
  );
  const historyContests = useMemo(
    () => contests.filter((c) => c.status === 'ended' || c.status === 'archived'),
    [contests]
  );

  // Pick default contest for End Current Contest view
  const endTargetContest = useMemo(() => {
    if (selectedEndContestId) {
      const found = contests.find((c) => c.id === selectedEndContestId);
      if (found) return found;
    }
    return activeContests[0] || contests.find((c) => c.isLegacyMonthlyContest) || contests[0] || null;
  }, [selectedEndContestId, contests, activeContests]);

  // Sync Manage Winners form when winnerContestId changes
  const winnerTargetContest = useMemo(() => {
    if (winnerContestId) {
      const found = contests.find((c) => c.id === winnerContestId);
      if (found) return found;
    }
    return endedContests[0] || activeContests[0] || contests[0] || null;
  }, [winnerContestId, contests, endedContests, activeContests]);

  useEffect(() => {
    if (!winnerTargetContest) return;
    const w1 = winnerTargetContest.winners.find((w) => w.rank === 1);
    const w2 = winnerTargetContest.winners.find((w) => w.rank === 2);
    const w3 = winnerTargetContest.winners.find((w) => w.rank === 3);
    const extras = winnerTargetContest.winners.filter((w) => w.rank > 3 || w.awardType === 'special');

    setFirstWinner({
      name: w1?.winnerName || '',
      amountInr: w1?.amountInr ?? winnerTargetContest.firstPrizeAmount ?? 800,
      description: w1?.description || '',
    });
    setSecondWinner({
      name: w2?.winnerName || '',
      amountInr: w2?.amountInr ?? winnerTargetContest.secondPrizeAmount ?? 400,
      description: w2?.description || '',
    });
    setThirdWinner({
      name: w3?.winnerName || '',
      amountInr: w3?.amountInr ?? winnerTargetContest.thirdPrizeAmount ?? 200,
      description: w3?.description || '',
    });
    setSpecialWinners(
      extras.map((ex, idx) => ({
        id: ex.id || `sp-${idx + 4}`,
        prizeLabelKn: ex.prizeLabelKn || 'ವಿಶೇಷ ಬಹುಮಾನ',
        winnerName: ex.winnerName || '',
        amountInr: ex.amountInr ?? 100,
        description: ex.description || '',
      }))
    );
  }, [winnerTargetContest?.id, winnerTargetContest?.updatedAt]);

  const announcementTargetContest = useMemo(() => {
    if (annContestId) {
      const found = contests.find((c) => c.id === annContestId);
      if (found) return found;
    }
    return activeContests[0] || endedContests[0] || contests[0] || null;
  }, [annContestId, contests, activeContests, endedContests]);

  const cardBg = darkMode
    ? 'bg-slate-900/95 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const subCardBg = darkMode
    ? 'bg-slate-950/70 border-slate-800 text-slate-100'
    : 'bg-slate-50 border-slate-200 text-slate-900';
  const mutedText = darkMode ? 'text-slate-400' : 'text-slate-500';
  const inputClass = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400';

  const runManagedAction = async (fn: () => Promise<void>, okMessage: string) => {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await fn();
      setFeedback(okMessage);
      if (onLegacyStateChanged) {
        await onLegacyStateChanged();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete contest action.');
    } finally {
      setBusy(false);
    }
  };

  const openEndContestPanelFor = (contest?: ManagedContestRecord) => {
    if (contest) {
      setSelectedEndContestId(contest.id);
    }
    setEndAnnouncementText(DEFAULT_KANNADA_END_ANNOUNCEMENT);
    setShowEndFinalConfirm(false);
    setIncludeWinnersWithEnd(false);
    setEndFirstWinnerName('');
    setEndSecondWinnerName('');
    setEndThirdWinnerName('');
    setActivePanel('end-contest');
  };

  const openEditContestPanel = (contest: ManagedContestRecord) => {
    setEditingContestId(contest.id);
    setContestDraft({
      name: contest.name,
      nameKn: contest.nameKn || '',
      description: contest.description,
      category: contest.category,
      startDateIso: contest.startDateIso,
      endDateIso: contest.endDateIso,
      totalPrizeAmount: contest.totalPrizeAmount,
      firstPrizeAmount: contest.firstPrizeAmount,
      secondPrizeAmount: contest.secondPrizeAmount,
      thirdPrizeAmount: contest.thirdPrizeAmount,
      additionalPrizes: contest.additionalPrizes || [],
      winnerCount: contest.winnerCount,
      rulesAndConditions: contest.rulesAndConditions,
      eligibilityRequirements: contest.eligibilityRequirements,
      submissionGuidelines: contest.submissionGuidelines,
      maxSubmissionsPerUser: contest.maxSubmissionsPerUser,
      bannerImageUrl: contest.bannerImageUrl || '',
      contactInfo: contest.contactInfo,
      customAnnouncement: contest.customAnnouncement,
      status: contest.status === 'archived' ? 'ended' : contest.status,
    });
    setActivePanel('create-contest');
  };

  const handleSaveContestForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contestDraft.name.trim()) {
      setError('Contest Name is required.');
      return;
    }
    if (Date.parse(contestDraft.endDateIso) <= Date.parse(contestDraft.startDateIso)) {
      setError('End Date & Time must be after Start Date & Time.');
      return;
    }

    if (editingContestId) {
      const existing = contests.find((c) => c.id === editingContestId);
      if (!existing) return;
      await runManagedAction(async () => {
        await updateManagedContestFields(existing, {
          name: contestDraft.name.trim(),
          nameKn: contestDraft.nameKn?.trim() || undefined,
          description: contestDraft.description,
          category: contestDraft.category,
          startDateIso: contestDraft.startDateIso,
          endDateIso: contestDraft.endDateIso,
          totalPrizeAmount: Number(contestDraft.totalPrizeAmount) || 0,
          firstPrizeAmount: Number(contestDraft.firstPrizeAmount) || 0,
          secondPrizeAmount: Number(contestDraft.secondPrizeAmount) || 0,
          thirdPrizeAmount: Number(contestDraft.thirdPrizeAmount) || 0,
          additionalPrizes: contestDraft.additionalPrizes,
          winnerCount: Number(contestDraft.winnerCount) || 3,
          rulesAndConditions: contestDraft.rulesAndConditions,
          eligibilityRequirements: contestDraft.eligibilityRequirements,
          submissionGuidelines: contestDraft.submissionGuidelines,
          maxSubmissionsPerUser: Number(contestDraft.maxSubmissionsPerUser) || 5,
          bannerImageUrl: contestDraft.bannerImageUrl?.trim() || undefined,
          contactInfo: contestDraft.contactInfo,
          customAnnouncement: contestDraft.customAnnouncement,
          status: contestDraft.status,
        });
        setEditingContestId(null);
        setContestDraft(buildEmptyCreateDraft());
        setActivePanel('manage-contests');
      }, 'Contest details updated cleanly.');
    } else {
      await runManagedAction(async () => {
        const created = await createNewManagedContest(contestDraft);
        setContestDraft(buildEmptyCreateDraft());
        setManageGroupTab(
          created.status === 'upcoming'
            ? 'upcoming'
            : created.status === 'ended'
            ? 'ended'
            : created.status === 'draft'
            ? 'draft'
            : 'active'
        );
        setActivePanel('manage-contests');
      }, 'New contest created and saved to Cloud Firestore.');
    }
  };

  const buildCurrentWinnerDraftList = (): ManagedContestWinner[] => {
    const list: ManagedContestWinner[] = [];
    if (firstWinner.name.trim()) {
      list.push({
        id: 'win-1',
        rank: 1,
        awardType: 'main',
        prizeLabelKn: 'ಪ್ರಥಮ ಬಹುಮಾನ',
        prizeLabelEn: '1st Prize',
        winnerName: firstWinner.name.trim(),
        amountInr: Number(firstWinner.amountInr) || 0,
        description: firstWinner.description.trim() || undefined,
      });
    }
    if (secondWinner.name.trim()) {
      list.push({
        id: 'win-2',
        rank: 2,
        awardType: 'main',
        prizeLabelKn: 'ದ್ವಿತೀಯ ಬಹುಮಾನ',
        prizeLabelEn: '2nd Prize',
        winnerName: secondWinner.name.trim(),
        amountInr: Number(secondWinner.amountInr) || 0,
        description: secondWinner.description.trim() || undefined,
      });
    }
    if (thirdWinner.name.trim()) {
      list.push({
        id: 'win-3',
        rank: 3,
        awardType: 'main',
        prizeLabelKn: 'ತೃತೀಯ ಬಹುಮಾನ',
        prizeLabelEn: '3rd Prize',
        winnerName: thirdWinner.name.trim(),
        amountInr: Number(thirdWinner.amountInr) || 0,
        description: thirdWinner.description.trim() || undefined,
      });
    }
    specialWinners.forEach((sp, idx) => {
      if (!sp.winnerName.trim()) return;
      list.push({
        id: sp.id || `win-sp-${idx + 4}`,
        rank: 4 + idx,
        awardType: 'special',
        prizeLabelKn: sp.prizeLabelKn.trim() || 'ವಿಶೇಷ ಬಹುಮಾನ',
        prizeLabelEn: 'Special Award',
        winnerName: sp.winnerName.trim(),
        amountInr: Number(sp.amountInr) || 0,
        description: sp.description.trim() || undefined,
      });
    });
    return list;
  };

  const formattedWinnerPreview = useMemo(() => {
    return buildFormattedKannadaWinners({
      winners: buildCurrentWinnerDraftList(),
      winnersPublished: true,
    });
  }, [firstWinner, secondWinner, thirdWinner, specialWinners]);

  const handleConfirmEndContest = async () => {
    if (!endTargetContest) return;
    if (endTargetContest.status === 'ended' || endTargetContest.status === 'archived') {
      setError('This contest is already ENDED. Duplicate ending operations are prevented.');
      return;
    }

    const inlineWinners: ManagedContestWinner[] = [];
    if (includeWinnersWithEnd) {
      if (endFirstWinnerName.trim()) {
        inlineWinners.push({
          id: 'win-1',
          rank: 1,
          awardType: 'main',
          prizeLabelKn: 'ಪ್ರಥಮ ಬಹುಮಾನ',
          winnerName: endFirstWinnerName.trim(),
          amountInr: endTargetContest.firstPrizeAmount,
        });
      }
      if (endSecondWinnerName.trim()) {
        inlineWinners.push({
          id: 'win-2',
          rank: 2,
          awardType: 'main',
          prizeLabelKn: 'ದ್ವಿತೀಯ ಬಹುಮಾನ',
          winnerName: endSecondWinnerName.trim(),
          amountInr: endTargetContest.secondPrizeAmount,
        });
      }
      if (endThirdWinnerName.trim()) {
        inlineWinners.push({
          id: 'win-3',
          rank: 3,
          awardType: 'main',
          prizeLabelKn: 'ತೃತೀಯ ಬಹುಮಾನ',
          winnerName: endThirdWinnerName.trim(),
          amountInr: endTargetContest.thirdPrizeAmount,
        });
      }
    }

    await runManagedAction(async () => {
      const ended = await endManagedContestAtomic({
        contest: endTargetContest,
        announcement: endAnnouncementText,
        winners: inlineWinners.length > 0 ? inlineWinners : undefined,
        publishWinnersNow: inlineWinners.length > 0,
      });
      setShowEndFinalConfirm(false);
      setWinnerContestId(ended.id);
    }, `Contest "${endTargetContest.name}" is now marked ENDED. Public Kannada announcement is live in real time and all submitted news, views, and user records are preserved.`);
  };

  const renderStatusBadge = (status: ManagedContestStatus) => {
    const labelMap: Record<ManagedContestStatus, { text: string; cls: string }> = {
      active: {
        text: 'ACTIVE',
        cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
      },
      upcoming: {
        text: 'UPCOMING',
        cls: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
      },
      ended: {
        text: 'ENDED',
        cls: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
      },
      draft: {
        text: 'DRAFT',
        cls: 'border-slate-400/50 bg-slate-100 text-[#0F172A] dark:bg-slate-800 dark:text-slate-200',
      },
      archived: {
        text: 'ARCHIVED',
        cls: 'border-slate-400/40 bg-slate-500/15 text-slate-700 dark:text-slate-300',
      },
    };
    const item = labelMap[status];
    return (
      <span
        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-extrabold tracking-wider ${item.cls}`}
      >
        {item.text}
      </span>
    );
  };

  const inspectedContest = useMemo(
    () => contests.find((c) => c.id === inspectContestId) || null,
    [contests, inspectContestId]
  );

  const groupedManageContests = useMemo(() => {
    if (manageGroupTab === 'active') return activeContests;
    if (manageGroupTab === 'upcoming') return upcomingContests;
    if (manageGroupTab === 'ended') return endedContests;
    return draftContests;
  }, [manageGroupTab, activeContests, upcomingContests, endedContests, draftContests]);

  return (
    <section
      aria-label="Advanced Contest Management System"
      className={`rounded-xl border p-5 shadow-sm ${cardBg}`}
    >
      {/* Header & 6 Organized Responsive Action Buttons */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
            <Sparkles className="h-4 w-4 text-[#3B82F6]" />
            <span>Advanced Contest Management System · Real-Time Firestore</span>
          </div>
          <h2 className="mt-1 font-serif text-xl font-bold sm:text-2xl">
            Complete Contest Lifecycle, Custom Contests & Winner Publishing
          </h2>
          <p className={`mt-1 text-xs ${mutedText}`}>
            Independently manage the active ₹1,500 monthly contest, launch unlimited custom contests,
            publish Kannada announcements, and preserve all submissions permanently.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className={`rounded-lg border px-3 py-1.5 font-semibold tabular-nums ${subCardBg}`}>
            Active: <strong>{activeContests.length}</strong> · Upcoming:{' '}
            <strong>{upcomingContests.length}</strong> · Ended:{' '}
            <strong>{endedContests.length}</strong>
          </div>
        </div>
      </div>

      {/* 6 Primary Command Buttons */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <button
          type="button"
          data-testid="adv-contest-btn-end"
          onClick={() => openEndContestPanelFor()}
          className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer ${
            activePanel === 'end-contest'
              ? 'border-rose-700 bg-rose-700 text-white shadow-sm'
              : 'border-rose-500/40 bg-rose-50 text-rose-900 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-900/60'
          }`}
        >
          <span>🏁 End Current Contest</span>
        </button>

        <button
          type="button"
          data-testid="adv-contest-btn-create"
          onClick={() => {
            setEditingContestId(null);
            setContestDraft(buildEmptyCreateDraft());
            setActivePanel('create-contest');
          }}
          className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer ${
            activePanel === 'create-contest'
              ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-sm'
              : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/50 dark:text-blue-200 dark:hover:bg-blue-900/60'
          }`}
        >
          <span>➕ Create New Contest</span>
        </button>

        <button
          type="button"
          data-testid="adv-contest-btn-manage"
          onClick={() => setActivePanel('manage-contests')}
          className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer ${
            activePanel === 'manage-contests'
              ? 'border-[#0F172A] bg-[#0F172A] text-white shadow-sm'
              : darkMode
              ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
              : 'border-slate-300 bg-white text-[#0F172A] hover:bg-[#EFF6FF]'
          }`}
        >
          <span>📋 Manage All Contests</span>
        </button>

        <button
          type="button"
          data-testid="adv-contest-btn-winners"
          onClick={() => setActivePanel('manage-winners')}
          className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer ${
            activePanel === 'manage-winners'
              ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-sm'
              : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#0F172A] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-900/50'
          }`}
        >
          <span>🏆 Manage Winners</span>
        </button>

        <button
          type="button"
          data-testid="adv-contest-btn-announcements"
          onClick={() => setActivePanel('announcements')}
          className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer ${
            activePanel === 'announcements'
              ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-sm'
              : darkMode
              ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
              : 'border-slate-300 bg-white text-[#0F172A] hover:bg-[#EFF6FF]'
          }`}
        >
          <span>📢 Contest Announcements</span>
        </button>

        <button
          type="button"
          data-testid="adv-contest-btn-history"
          onClick={() => setActivePanel('history')}
          className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer ${
            activePanel === 'history'
              ? 'border-slate-700 bg-slate-700 text-white shadow-sm'
              : darkMode
              ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
          }`}
        >
          <span>📊 Contest History</span>
        </button>
      </div>

      {feedback && (
        <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-emerald-400/50 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-200">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="rounded p-1 hover:bg-emerald-200/50 cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-rose-400/50 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="rounded p-1 hover:bg-rose-200/50 cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Compact Overview Strip when collapsed */}
      {activePanel === 'overview' && (
        <div className={`mt-4 rounded-xl border p-4 ${subCardBg}`}>
          {loading && contests.length === 0 ? (
            <p className={`text-xs ${mutedText}`}>Loading managed contests from Cloud Firestore…</p>
          ) : contests.length === 0 ? (
            <p className={`text-xs ${mutedText}`}>
              Ready. Click &ldquo;🏁 End Current Contest&rdquo; to manage the ₹1,500 monthly contest
              or &ldquo;➕ Create New Contest&rdquo; to launch a new one.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {contests.slice(0, 6).map((c) => (
                <div
                  key={c.id}
                  className={`flex flex-col justify-between rounded-lg border p-3.5 ${cardBg}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {renderStatusBadge(c.status)}
                      <span className="font-mono text-xs font-extrabold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                        ₹{c.totalPrizeAmount.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <h3 className="mt-2 line-clamp-1 text-sm font-bold">{c.name}</h3>
                    <p className={`mt-0.5 text-[11px] ${mutedText}`}>
                      {c.category} · {c.submissionCount} submissions
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    {c.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => openEndContestPanelFor(c)}
                        className="rounded bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-800 cursor-pointer"
                      >
                        🏁 End
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setWinnerContestId(c.id);
                        setActivePanel('manage-winners');
                      }}
                      className="rounded bg-[#2563EB] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      🏆 Winners
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditContestPanel(c)}
                      className={`rounded border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${inputClass}`}
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PANEL 1: 🏁 END CURRENT CONTEST                                      */}
      {/* =================================================================== */}
      {activePanel === 'end-contest' && (
        <div className={`mt-5 rounded-xl border p-5 ${subCardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-serif text-lg font-bold">
                🏁 End Current Contest &amp; Publish Kannada Announcement
              </h3>
              <p className={`text-xs ${mutedText}`}>
                Stops new submissions immediately, switches public status to ENDED, displays your
                announcement to all visitors in real time, and preserves 100% of news &amp; view
                records.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('overview')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
            >
              Close
            </button>
          </div>

          {contests.length > 1 && (
            <div className="mt-4">
              <label className="block text-xs font-bold uppercase tracking-wider">
                Select Contest to End
              </label>
              <select
                value={endTargetContest?.id || ''}
                onChange={(e) => {
                  setSelectedEndContestId(e.target.value);
                  setShowEndFinalConfirm(false);
                }}
                className={`mt-1.5 w-full max-w-xl rounded-lg border px-3 py-2 text-sm font-semibold ${inputClass}`}
              >
                {contests
                  .filter((c) => c.status !== 'archived')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — ₹{c.totalPrizeAmount.toLocaleString('en-IN')} ({c.status.toUpperCase()})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {!endTargetContest ? (
            <p className={`mt-4 text-xs ${mutedText}`}>No contest found to manage.</p>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Current Contest Name & Prize Summary */}
              <div className={`rounded-lg border p-4 ${cardBg}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      {renderStatusBadge(endTargetContest.status)}
                      {endTargetContest.isLegacyMonthlyContest && (
                        <span className="text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA]">
                          Linked ₹1,500 Monthly Challenge
                        </span>
                      )}
                    </div>
                    <h4 className="mt-2 font-serif text-lg font-bold">
                      {endTargetContest.name}
                    </h4>
                    {endTargetContest.nameKn && (
                      <p className={`text-xs font-medium ${mutedText}`}>
                        {endTargetContest.nameKn}
                      </p>
                    )}
                    <p className={`mt-1 text-xs ${mutedText}`}>
                      Period: {formatReadableDate(endTargetContest.startDateIso)} →{' '}
                      {formatReadableDate(endTargetContest.endDateIso)}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className={`text-[11px] font-bold uppercase ${mutedText}`}>
                      Total Prize Amount
                    </p>
                    <p className="font-serif text-2xl font-extrabold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                      ₹{endTargetContest.totalPrizeAmount.toLocaleString('en-IN')}
                    </p>
                    <p className={`text-[11px] tabular-nums ${mutedText}`}>
                      1st ₹{endTargetContest.firstPrizeAmount} · 2nd ₹{endTargetContest.secondPrizeAmount} · 3rd ₹{endTargetContest.thirdPrizeAmount}
                    </p>
                  </div>
                </div>
              </div>

              {endTargetContest.status === 'ended' || endTargetContest.status === 'archived' ? (
                <div className="rounded-lg border border-rose-400/40 bg-rose-50 p-4 text-xs text-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                  <div className="flex items-center gap-2 font-bold">
                    <Lock className="h-4 w-4" />
                    <span>
                      This contest is already marked <strong>ENDED</strong> (
                      {formatReadableDate(endTargetContest.endedAt)}). Duplicate ending operations
                      are prevented.
                    </span>
                  </div>
                  {endTargetContest.endAnnouncement && (
                    <p className="mt-2 rounded bg-white/70 p-2.5 font-medium dark:bg-slate-900/60">
                      Published Announcement: &ldquo;{endTargetContest.endAnnouncement}&rdquo;
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setWinnerContestId(endTargetContest.id);
                        setActivePanel('manage-winners');
                      }}
                      className="rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      🏆 Select / Publish Winners for This Contest
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Editable Kannada Announcement */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="end-contest-announcement"
                        className="text-xs font-bold uppercase tracking-wider"
                      >
                        Kannada Contest End Announcement (Editable)
                      </label>
                      <button
                        type="button"
                        onClick={() => setEndAnnouncementText(DEFAULT_KANNADA_END_ANNOUNCEMENT)}
                        className="text-xs font-semibold text-[#2563EB] underline dark:text-[#60A5FA] cursor-pointer"
                      >
                        Reset Default Kannada Text
                      </button>
                    </div>
                    <textarea
                      id="end-contest-announcement"
                      rows={4}
                      value={endAnnouncementText}
                      onChange={(e) => setEndAnnouncementText(e.target.value)}
                      className={`mt-1.5 w-full rounded-lg border p-3 text-sm leading-relaxed ${inputClass}`}
                    />
                  </div>

                  {/* Optional Quick Winner Selection or Direct Link */}
                  <div className={`rounded-lg border p-4 ${cardBg}`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeWinnersWithEnd}
                          onChange={(e) => setIncludeWinnersWithEnd(e.target.checked)}
                          className="h-4 w-4 rounded accent-[#2563EB]"
                        />
                        <span>
                          Optionally enter &amp; publish 1st / 2nd / 3rd Place Winners right now
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setWinnerContestId(endTargetContest.id);
                          setActivePanel('manage-winners');
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] underline dark:text-[#60A5FA] cursor-pointer"
                      >
                        <Award className="h-3.5 w-3.5" />
                        <span>Open Full Winner Manager Instead</span>
                      </button>
                    </div>

                    {includeWinnersWithEnd && (
                      <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-[11px] font-bold">
                            🥇 1st Place Winner Name
                          </label>
                          <input
                            type="text"
                            value={endFirstWinnerName}
                            onChange={(e) => setEndFirstWinnerName(e.target.value)}
                            placeholder="Winner full name"
                            className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold">
                            🥈 2nd Place Winner Name
                          </label>
                          <input
                            type="text"
                            value={endSecondWinnerName}
                            onChange={(e) => setEndSecondWinnerName(e.target.value)}
                            placeholder="Winner full name"
                            className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold">
                            🥉 3rd Place Winner Name
                          </label>
                          <input
                            type="text"
                            value={endThirdWinnerName}
                            onChange={(e) => setEndThirdWinnerName(e.target.value)}
                            placeholder="Winner full name"
                            className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Separate Publish Contest End Announcement Button + Final Confirmation */}
                  {!showEndFinalConfirm ? (
                    <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        disabled={busy || !endAnnouncementText.trim()}
                        data-testid="publish-end-announcement-trigger"
                        onClick={() => setShowEndFinalConfirm(true)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-rose-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Flag className="h-4 w-4" />
                        <span>Publish Contest End Announcement</span>
                      </button>
                    </div>
                  ) : (
                    <div
                      data-testid="end-contest-final-confirm"
                      className="rounded-xl border-2 border-rose-500 bg-rose-50 p-4 text-rose-950 dark:bg-rose-950/60 dark:text-rose-100"
                    >
                      <h4 className="flex items-center gap-2 text-sm font-extrabold">
                        <ShieldAlert className="h-4 w-4 text-rose-600" />
                        <span>Final Confirmation Required Before Ending Contest</span>
                      </h4>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                        <li>
                          Contest <strong>{endTargetContest.name}</strong> (₹
                          {endTargetContest.totalPrizeAmount.toLocaleString('en-IN')}) will change
                          immediately from <strong>ACTIVE</strong> to <strong>ENDED</strong>.
                        </li>
                        <li>
                          The public announcement will go live in real time to ALL visitors and
                          submissions for this contest will stop.
                        </li>
                        <li>
                          All existing submitted news, user information, views, and points remain
                          100% preserved.
                        </li>
                      </ul>
                      <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setShowEndFinalConfirm(false)}
                          className={`min-h-[42px] rounded-lg border px-4 py-2 text-xs font-bold cursor-pointer ${inputClass}`}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          data-testid="confirm-publish-end-btn"
                          onClick={() => void handleConfirmEndContest()}
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-rose-700 px-5 py-2 text-xs font-extrabold text-white hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
                        >
                          {busy ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>Confirm &amp; Publish End Announcement</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PANEL 2: ➕ CREATE NEW / EDIT CONTEST                               */}
      {/* =================================================================== */}
      {activePanel === 'create-contest' && (
        <form
          onSubmit={(e) => void handleSaveContestForm(e)}
          className={`mt-5 rounded-xl border p-5 space-y-5 ${subCardBg}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-serif text-lg font-bold">
                {editingContestId
                  ? '✏️ Edit Contest Configuration'
                  : '➕ Create New Contest (Any Duration, Category or Prize Amount)'}
              </h3>
              <p className={`text-xs ${mutedText}`}>
                Supports weekly, special, rural journalism, festival, ₹5,000 or annual contests
                without disturbing any historical records.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingContestId(null);
                setActivePanel('manage-contests');
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
            >
              Cancel
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Contest Name *</label>
              <input
                type="text"
                required
                value={contestDraft.name}
                onChange={(e) => setContestDraft({ ...contestDraft, name: e.target.value })}
                placeholder="e.g., Malnad Rural Reporting Special ₹5,000 Contest"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Kannada Title / Heading (Optional)</label>
              <input
                type="text"
                value={contestDraft.nameKn || ''}
                onChange={(e) => setContestDraft({ ...contestDraft, nameKn: e.target.value })}
                placeholder="e.g., ಮಲೆನಾಡು ವಿಶೇಷ ವರದಿ ಸ್ಪರ್ಧೆ – ₹5,000 ಬಹುಮಾನ"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Category *</label>
              <input
                type="text"
                required
                value={contestDraft.category}
                onChange={(e) => setContestDraft({ ...contestDraft, category: e.target.value })}
                placeholder="Weekly / Special / Rural Reporting / Annual"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Contest Status *</label>
              <select
                value={contestDraft.status}
                onChange={(e) =>
                  setContestDraft({
                    ...contestDraft,
                    status: e.target.value as ManagedContestCreateInput['status'],
                  })
                }
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm font-semibold ${inputClass}`}
              >
                <option value="active">Active (Open for submissions now)</option>
                <option value="upcoming">Upcoming (Announce coming soon)</option>
                <option value="draft">Draft (Admin-only preview)</option>
                <option value="ended">Ended (Historical / Results display)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold">Start Date &amp; Time *</label>
              <input
                type="datetime-local"
                required
                value={toDatetimeLocalValue(contestDraft.startDateIso)}
                onChange={(e) =>
                  setContestDraft({
                    ...contestDraft,
                    startDateIso: fromDatetimeLocalValue(e.target.value, contestDraft.startDateIso),
                  })
                }
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">End Date &amp; Time *</label>
              <input
                type="datetime-local"
                required
                value={toDatetimeLocalValue(contestDraft.endDateIso)}
                onChange={(e) =>
                  setContestDraft({
                    ...contestDraft,
                    endDateIso: fromDatetimeLocalValue(e.target.value, contestDraft.endDateIso),
                  })
                }
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold">Description</label>
            <textarea
              rows={3}
              value={contestDraft.description}
              onChange={(e) => setContestDraft({ ...contestDraft, description: e.target.value })}
              placeholder="Describe the contest theme, goals, and highlights..."
              className={`mt-1 w-full rounded-lg border p-3 text-sm ${inputClass}`}
            />
          </div>

          {/* Prize Pool Structure */}
          <div className={`rounded-lg border p-4 space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider">
                Prize Structure &amp; Winner Count
              </h4>
              <button
                type="button"
                onClick={() => {
                  const extraSum = contestDraft.additionalPrizes.reduce(
                    (s, p) => s + (Number(p.amountInr) || 0),
                    0
                  );
                  const total =
                    (Number(contestDraft.firstPrizeAmount) || 0) +
                    (Number(contestDraft.secondPrizeAmount) || 0) +
                    (Number(contestDraft.thirdPrizeAmount) || 0) +
                    extraSum;
                  setContestDraft({ ...contestDraft, totalPrizeAmount: total });
                }}
                className="text-xs font-bold text-[#2563EB] underline dark:text-[#60A5FA] cursor-pointer"
              >
                Auto-Sum Total Prize
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="block text-[11px] font-bold">Total Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={contestDraft.totalPrizeAmount}
                  onChange={(e) =>
                    setContestDraft({ ...contestDraft, totalPrizeAmount: Number(e.target.value) })
                  }
                  className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm font-bold tabular-nums ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold">🥇 1st Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={contestDraft.firstPrizeAmount}
                  onChange={(e) =>
                    setContestDraft({ ...contestDraft, firstPrizeAmount: Number(e.target.value) })
                  }
                  className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm tabular-nums ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold">🥈 2nd Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={contestDraft.secondPrizeAmount}
                  onChange={(e) =>
                    setContestDraft({ ...contestDraft, secondPrizeAmount: Number(e.target.value) })
                  }
                  className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm tabular-nums ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold">🥉 3rd Prize (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={contestDraft.thirdPrizeAmount}
                  onChange={(e) =>
                    setContestDraft({ ...contestDraft, thirdPrizeAmount: Number(e.target.value) })
                  }
                  className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm tabular-nums ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold">Number of Winners</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={contestDraft.winnerCount}
                  onChange={(e) =>
                    setContestDraft({ ...contestDraft, winnerCount: Number(e.target.value) })
                  }
                  className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm tabular-nums ${inputClass}`}
                />
              </div>
            </div>

            {/* Additional Prizes */}
            <div className="pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Additional Prizes</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextTier: ManagedContestAdditionalPrize = {
                      id: `tier-${Date.now().toString(36)}`,
                      label: `Special Prize #${contestDraft.additionalPrizes.length + 1}`,
                      amountInr: 500,
                      description: '',
                    };
                    setContestDraft({
                      ...contestDraft,
                      additionalPrizes: [...contestDraft.additionalPrizes, nextTier],
                    });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline dark:text-[#60A5FA] cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>Add Additional Prize</span>
                </button>
              </div>
              {contestDraft.additionalPrizes.length > 0 && (
                <div className="mt-2 space-y-2">
                  {contestDraft.additionalPrizes.map((tier, idx) => (
                    <div key={tier.id} className="grid gap-2 sm:grid-cols-[1.5fr_0.7fr_1.5fr_auto]">
                      <input
                        type="text"
                        value={tier.label}
                        onChange={(e) => {
                          const copy = [...contestDraft.additionalPrizes];
                          copy[idx] = { ...copy[idx], label: e.target.value };
                          setContestDraft({ ...contestDraft, additionalPrizes: copy });
                        }}
                        placeholder="Prize label"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputClass}`}
                      />
                      <input
                        type="number"
                        min={0}
                        value={tier.amountInr}
                        onChange={(e) => {
                          const copy = [...contestDraft.additionalPrizes];
                          copy[idx] = { ...copy[idx], amountInr: Number(e.target.value) };
                          setContestDraft({ ...contestDraft, additionalPrizes: copy });
                        }}
                        placeholder="₹ Amount"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs tabular-nums ${inputClass}`}
                      />
                      <input
                        type="text"
                        value={tier.description || ''}
                        onChange={(e) => {
                          const copy = [...contestDraft.additionalPrizes];
                          copy[idx] = { ...copy[idx], description: e.target.value };
                          setContestDraft({ ...contestDraft, additionalPrizes: copy });
                        }}
                        placeholder="Criteria / description"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputClass}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setContestDraft({
                            ...contestDraft,
                            additionalPrizes: contestDraft.additionalPrizes.filter((_, i) => i !== idx),
                          })
                        }
                        className="rounded-lg border border-rose-300 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-50 cursor-pointer"
                        aria-label="Remove additional prize"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Rules &amp; Conditions</label>
              <textarea
                rows={4}
                value={contestDraft.rulesAndConditions}
                onChange={(e) =>
                  setContestDraft({ ...contestDraft, rulesAndConditions: e.target.value })
                }
                className={`mt-1 w-full rounded-lg border p-3 text-xs ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Eligibility Requirements</label>
              <textarea
                rows={4}
                value={contestDraft.eligibilityRequirements}
                onChange={(e) =>
                  setContestDraft({ ...contestDraft, eligibilityRequirements: e.target.value })
                }
                className={`mt-1 w-full rounded-lg border p-3 text-xs ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Submission Guidelines</label>
              <textarea
                rows={3}
                value={contestDraft.submissionGuidelines}
                onChange={(e) =>
                  setContestDraft({ ...contestDraft, submissionGuidelines: e.target.value })
                }
                className={`mt-1 w-full rounded-lg border p-3 text-xs ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Custom Announcement (Optional)</label>
              <textarea
                rows={3}
                value={contestDraft.customAnnouncement}
                onChange={(e) =>
                  setContestDraft({ ...contestDraft, customAnnouncement: e.target.value })
                }
                placeholder="Optional Kannada/English announcement shown on the contest banner..."
                className={`mt-1 w-full rounded-lg border p-3 text-xs ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Maximum Submissions Per User</label>
              <input
                type="number"
                min={1}
                max={100}
                value={contestDraft.maxSubmissionsPerUser}
                onChange={(e) =>
                  setContestDraft({
                    ...contestDraft,
                    maxSubmissionsPerUser: Number(e.target.value),
                  })
                }
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm tabular-nums ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold">Contact Information</label>
              <input
                type="text"
                value={contestDraft.contactInfo}
                onChange={(e) => setContestDraft({ ...contestDraft, contactInfo: e.target.value })}
                placeholder="Email / WhatsApp helpline"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold">Optional Banner / Image URL</label>
              <input
                type="url"
                value={contestDraft.bannerImageUrl || ''}
                onChange={(e) =>
                  setContestDraft({ ...contestDraft, bannerImageUrl: e.target.value })
                }
                placeholder="https://..."
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${inputClass}`}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                setEditingContestId(null);
                setActivePanel('manage-contests');
              }}
              className={`min-h-[44px] rounded-lg border px-4 py-2 text-xs font-bold cursor-pointer ${inputClass}`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              data-testid="save-contest-form-btn"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{editingContestId ? 'Save Contest Changes' : 'Create & Save Contest'}</span>
            </button>
          </div>
        </form>
      )}

      {/* =================================================================== */}
      {/* PANEL 3: 📋 MANAGE ALL CONTESTS                                      */}
      {/* =================================================================== */}
      {activePanel === 'manage-contests' && (
        <div className={`mt-5 rounded-xl border p-5 space-y-4 ${subCardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-serif text-lg font-bold">
                📋 Manage All Contests (Active · Upcoming · Ended · Draft)
              </h3>
              <p className={`text-xs ${mutedText}`}>
                Edit details, prizes, rules, dates, activate/deactivate, view submissions &amp;
                participants, publish winners, or archive safely without deleting any historical
                data.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingContestId(null);
                setContestDraft(buildEmptyCreateDraft());
                setActivePanel('create-contest');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create New Contest</span>
            </button>
          </div>

          {/* Status Group Tabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'active', label: `Active Contests (${activeContests.length})` },
                { id: 'upcoming', label: `Upcoming Contests (${upcomingContests.length})` },
                { id: 'ended', label: `Ended Contests (${endedContests.length})` },
                { id: 'draft', label: `Draft Contests (${draftContests.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setManageGroupTab(t.id)}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  manageGroupTab === t.id
                    ? 'bg-[#2563EB] text-white'
                    : darkMode
                    ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    : 'border border-slate-300 bg-white text-slate-800 hover:bg-[#EFF6FF]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {groupedManageContests.length === 0 ? (
            <div className={`rounded-lg border p-6 text-center text-xs ${cardBg} ${mutedText}`}>
              No contests in this category yet.
            </div>
          ) : (
            <div className="space-y-3">
              {groupedManageContests.map((c) => (
                <div key={c.id} className={`rounded-xl border p-4 ${cardBg}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {renderStatusBadge(c.status)}
                        <span className={`text-xs font-semibold ${mutedText}`}>{c.category}</span>
                        {c.isLegacyMonthlyContest && (
                          <span className="text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA]">
                            · Preserved ₹1,500 Monthly Series
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1.5 font-serif text-lg font-bold">{c.name}</h4>
                      {c.nameKn && <p className={`text-xs ${mutedText}`}>{c.nameKn}</p>}
                      <div className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs ${mutedText}`}>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatReadableDate(c.startDateIso)} → {formatReadableDate(c.endDateIso)}
                        </span>
                        <span className="font-semibold tabular-nums">
                          Submissions: {c.submissionCount}
                        </span>
                        <span className="font-semibold tabular-nums">
                          Participants: {c.participantCount}
                        </span>
                        <span className="font-semibold">
                          Winners: {c.winnersPublished ? `${c.winners.length} Published` : 'Not Published'}
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="font-serif text-2xl font-extrabold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                        ₹{c.totalPrizeAmount.toLocaleString('en-IN')}
                      </span>
                      <p className={`text-[11px] tabular-nums ${mutedText}`}>
                        1st ₹{c.firstPrizeAmount} / 2nd ₹{c.secondPrizeAmount} / 3rd ₹{c.thirdPrizeAmount}
                      </p>
                    </div>
                  </div>

                  {/* Per-Contest Actions */}
                  <div className="mt-3.5 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectContestId(c.id);
                        setInspectMode('details');
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View Details</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditContestPanel(c)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit Info / Prizes / Rules / Dates</span>
                    </button>

                    {c.status !== 'active' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runManagedAction(
                            () => activateManagedContest(c).then(() => undefined),
                            `Activated contest "${c.name}".`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        <span>Activate</span>
                      </button>
                    )}

                    {c.status === 'active' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runManagedAction(
                            () => deactivateManagedContest(c).then(() => undefined),
                            `Moved "${c.name}" to Draft (paused without deleting submissions).`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        <span>Deactivate</span>
                      </button>
                    )}

                    {c.status !== 'ended' && (
                      <button
                        type="button"
                        onClick={() => openEndContestPanelFor(c)}
                        className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-800 cursor-pointer"
                      >
                        <Flag className="h-3.5 w-3.5" />
                        <span>End Contest</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setAnnContestId(c.id);
                        setActivePanel('announcements');
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                    >
                      <Megaphone className="h-3.5 w-3.5" />
                      <span>Publish Announcement</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (c.isLegacyMonthlyContest && onOpenLegacyTab) {
                          onOpenLegacyTab('entries');
                        } else {
                          setInspectContestId(c.id);
                          setInspectMode('submissions');
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      <span>View Submissions</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (c.isLegacyMonthlyContest && onOpenLegacyTab) {
                          onOpenLegacyTab('participants');
                        } else {
                          setInspectContestId(c.id);
                          setInspectMode('participants');
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>View Participants</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setWinnerContestId(c.id);
                        setActivePanel('manage-winners');
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      <Trophy className="h-3.5 w-3.5" />
                      <span>Publish Winners</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runManagedAction(
                          () => archiveManagedContest(c).then(() => undefined),
                          `Archived "${c.name}" to Contest History. All submissions & results remain permanently preserved.`
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>Archive</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Inspector Drawer/Panel */}
          {inspectedContest && (
            <div className={`rounded-xl border p-4 ${cardBg}`}>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
                <h4 className="font-serif text-base font-bold">
                  {inspectedContest.name} —{' '}
                  {inspectMode === 'details'
                    ? 'Full Contest Details'
                    : inspectMode === 'submissions'
                    ? `Preserved Submissions (${inspectedEntries.length})`
                    : `Registered Participants (${inspectedEntries.length})`}
                </h4>
                <button
                  type="button"
                  onClick={() => setInspectContestId(null)}
                  className="rounded p-1 hover:bg-slate-200/50 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {inspectMode === 'details' && (
                <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <p className="font-bold">Description</p>
                    <p className={`mt-0.5 whitespace-pre-line ${mutedText}`}>
                      {inspectedContest.description || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold">Rules &amp; Conditions</p>
                    <p className={`mt-0.5 whitespace-pre-line ${mutedText}`}>
                      {inspectedContest.rulesAndConditions || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold">Eligibility Requirements</p>
                    <p className={`mt-0.5 whitespace-pre-line ${mutedText}`}>
                      {inspectedContest.eligibilityRequirements || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold">Submission Guidelines &amp; Contact</p>
                    <p className={`mt-0.5 whitespace-pre-line ${mutedText}`}>
                      {inspectedContest.submissionGuidelines || '—'}
                      {'\n'}Max submissions/user: {inspectedContest.maxSubmissionsPerUser} · Contact:{' '}
                      {inspectedContest.contactInfo || '—'}
                    </p>
                  </div>
                </div>
              )}

              {inspectMode !== 'details' && (
                <div className="mt-3 space-y-2">
                  {inspectedEntries.length === 0 ? (
                    <p className={`text-xs ${mutedText}`}>No custom contest submissions yet.</p>
                  ) : (
                    inspectedEntries.map((entry) => {
                      const contact = inspectedContacts.find((ct) => ct.entryId === entry.id);
                      return (
                        <div
                          key={entry.id}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs ${subCardBg}`}
                        >
                          <div>
                            <p className="font-bold">{entry.title}</p>
                            <p className={mutedText}>
                              {entry.contributorName} · {entry.location} · Status: {entry.status}
                              {contact?.contactPhone ? ` · Phone: ${contact.contactPhone}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold tabular-nums">
                              {entry.viewsCount} views / {entry.points} pts
                            </span>
                            {entry.status !== 'disqualified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void runManagedAction(
                                    () =>
                                      updateManagedContestEntryStatus({
                                        contestId: inspectedContest.id,
                                        entry,
                                        patch: { status: 'disqualified' },
                                      }),
                                    'Entry marked disqualified (record preserved).'
                                  )
                                }
                                className="rounded border border-rose-300 px-2 py-1 text-[11px] font-bold text-rose-700 cursor-pointer"
                              >
                                Disqualify
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PANEL 4: 🏆 MANAGE WINNERS                                           */}
      {/* =================================================================== */}
      {activePanel === 'manage-winners' && (
        <div className={`mt-5 rounded-xl border p-5 space-y-5 ${subCardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-serif text-lg font-bold">
                🏆 Manual Winner Selection &amp; Kannada Public Announcement
              </h3>
              <p className={`text-xs ${mutedText}`}>
                Manually assign 1st, 2nd, 3rd place and special award winners, preview the exact
                Kannada public block, and publish cleanly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('overview')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
            >
              Close
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold">Select Contest</label>
            <select
              value={winnerTargetContest?.id || ''}
              onChange={(e) => setWinnerContestId(e.target.value)}
              className={`mt-1 w-full max-w-xl rounded-lg border px-3 py-2 text-sm font-semibold ${inputClass}`}
            >
              {contests.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          {winnerTargetContest && (
            <div className="grid gap-5 lg:grid-cols-[1.2fr_0.9fr]">
              <div className={`rounded-xl border p-4 space-y-4 ${cardBg}`}>
                <h4 className="text-xs font-bold uppercase tracking-wider">
                  Manual Winner Selection (Admin Controlled)
                </h4>

                {/* 1st Place */}
                <div className="grid gap-2 sm:grid-cols-[1.2fr_0.6fr_1.2fr]">
                  <div>
                    <label className="block text-[11px] font-bold">🥇 1st Place Winner Name</label>
                    <input
                      type="text"
                      value={firstWinner.name}
                      onChange={(e) => setFirstWinner({ ...firstWinner, name: e.target.value })}
                      placeholder="Enter 1st place winner name"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold">Prize (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={firstWinner.amountInr}
                      onChange={(e) =>
                        setFirstWinner({ ...firstWinner, amountInr: Number(e.target.value) })
                      }
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs tabular-nums ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold">Optional Description / Article</label>
                    <input
                      type="text"
                      value={firstWinner.description}
                      onChange={(e) =>
                        setFirstWinner({ ...firstWinner, description: e.target.value })
                      }
                      placeholder="Winning report title or note"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                </div>

                {/* 2nd Place */}
                <div className="grid gap-2 sm:grid-cols-[1.2fr_0.6fr_1.2fr]">
                  <div>
                    <label className="block text-[11px] font-bold">🥈 2nd Place Winner Name</label>
                    <input
                      type="text"
                      value={secondWinner.name}
                      onChange={(e) => setSecondWinner({ ...secondWinner, name: e.target.value })}
                      placeholder="Enter 2nd place winner name"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold">Prize (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={secondWinner.amountInr}
                      onChange={(e) =>
                        setSecondWinner({ ...secondWinner, amountInr: Number(e.target.value) })
                      }
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs tabular-nums ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold">Optional Description / Article</label>
                    <input
                      type="text"
                      value={secondWinner.description}
                      onChange={(e) =>
                        setSecondWinner({ ...secondWinner, description: e.target.value })
                      }
                      placeholder="Winning report title or note"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                </div>

                {/* 3rd Place */}
                <div className="grid gap-2 sm:grid-cols-[1.2fr_0.6fr_1.2fr]">
                  <div>
                    <label className="block text-[11px] font-bold">🥉 3rd Place Winner Name</label>
                    <input
                      type="text"
                      value={thirdWinner.name}
                      onChange={(e) => setThirdWinner({ ...thirdWinner, name: e.target.value })}
                      placeholder="Enter 3rd place winner name"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold">Prize (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={thirdWinner.amountInr}
                      onChange={(e) =>
                        setThirdWinner({ ...thirdWinner, amountInr: Number(e.target.value) })
                      }
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs tabular-nums ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold">Optional Description / Article</label>
                    <input
                      type="text"
                      value={thirdWinner.description}
                      onChange={(e) =>
                        setThirdWinner({ ...thirdWinner, description: e.target.value })
                      }
                      placeholder="Winning report title or note"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                </div>

                {/* Additional Special Award Winners */}
                <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">Special Award Winners (Optional)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSpecialWinners([
                          ...specialWinners,
                          {
                            id: `sp-${Date.now().toString(36)}`,
                            prizeLabelKn: 'ವಿಶೇಷ ಬಹುಮಾನ',
                            winnerName: '',
                            amountInr: 100,
                            description: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline dark:text-[#60A5FA] cursor-pointer"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      <span>Add Special Award Winner</span>
                    </button>
                  </div>

                  {specialWinners.map((sp, idx) => (
                    <div
                      key={sp.id}
                      className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_0.55fr_1fr_auto]"
                    >
                      <input
                        type="text"
                        value={sp.prizeLabelKn}
                        onChange={(e) => {
                          const copy = [...specialWinners];
                          copy[idx] = { ...copy[idx], prizeLabelKn: e.target.value };
                          setSpecialWinners(copy);
                        }}
                        placeholder="Award title"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputClass}`}
                      />
                      <input
                        type="text"
                        value={sp.winnerName}
                        onChange={(e) => {
                          const copy = [...specialWinners];
                          copy[idx] = { ...copy[idx], winnerName: e.target.value };
                          setSpecialWinners(copy);
                        }}
                        placeholder="Winner name"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputClass}`}
                      />
                      <input
                        type="number"
                        min={0}
                        value={sp.amountInr}
                        onChange={(e) => {
                          const copy = [...specialWinners];
                          copy[idx] = { ...copy[idx], amountInr: Number(e.target.value) };
                          setSpecialWinners(copy);
                        }}
                        placeholder="₹"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs tabular-nums ${inputClass}`}
                      />
                      <input
                        type="text"
                        value={sp.description}
                        onChange={(e) => {
                          const copy = [...specialWinners];
                          copy[idx] = { ...copy[idx], description: e.target.value };
                          setSpecialWinners(copy);
                        }}
                        placeholder="Description"
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${inputClass}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setSpecialWinners(specialWinners.filter((_, i) => i !== idx))
                        }
                        className="rounded-lg border border-rose-300 px-2 py-1.5 text-xs text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runManagedAction(
                        () =>
                          saveAndPublishManagedWinners({
                            contest: winnerTargetContest,
                            winners: buildCurrentWinnerDraftList(),
                            publishNow: false,
                          }).then(() => undefined),
                        'Winners saved as private draft (not yet published publicly).'
                      )
                    }
                    className={`min-h-[42px] rounded-lg border px-4 py-2 text-xs font-bold cursor-pointer ${inputClass}`}
                  >
                    Save Draft (Private)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    data-testid="publish-managed-winners-btn"
                    onClick={() =>
                      void runManagedAction(
                        () =>
                          saveAndPublishManagedWinners({
                            contest: winnerTargetContest,
                            winners: buildCurrentWinnerDraftList(),
                            publishNow: true,
                          }).then(() => undefined),
                        'Winners published publicly in Kannada! Visitors see the updated winners immediately.'
                      )
                    }
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                  >
                    <Award className="h-4 w-4" />
                    <span>Publish Winners Publicly</span>
                  </button>
                </div>
              </div>

              {/* Live Public Kannada Preview Box */}
              <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-5 text-[#0F172A] dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-50">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                  Live Public Website Preview
                </p>
                <h4 className="mt-2 font-serif text-xl font-bold">
                  {formattedWinnerPreview.heading}
                </h4>
                <div className="mt-3 space-y-2">
                  {formattedWinnerPreview.lines.length === 0 ? (
                    <p className="text-xs italic opacity-75">
                      Enter winner names on the left to preview the Kannada announcement...
                    </p>
                  ) : (
                    formattedWinnerPreview.lines.map((line) => (
                      <div
                        key={line.id}
                        className="rounded-lg border border-[#BFDBFE] bg-white/95 px-3.5 py-2.5 text-sm font-bold text-[#0F172A] dark:border-blue-800/60 dark:bg-slate-900/70 dark:text-slate-100"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span>{line.formattedLine}</span>
                          {line.amountInr > 0 && (
                            <span className="font-mono text-xs font-extrabold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                              ₹{line.amountInr}
                            </span>
                          )}
                        </div>
                        {line.description && (
                          <p className="mt-0.5 text-xs font-normal text-slate-600 dark:text-slate-300">
                            {line.description}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
                <p className="mt-4 border-t border-[#BFDBFE] pt-3 text-xs font-semibold leading-relaxed dark:border-blue-800/60">
                  {DEFAULT_KANNADA_WINNERS_CLOSING}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PANEL 5: 📢 CONTEST ANNOUNCEMENTS                                    */}
      {/* =================================================================== */}
      {activePanel === 'announcements' && (
        <div className={`mt-5 rounded-xl border p-5 space-y-4 ${subCardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-serif text-lg font-bold">📢 Contest Announcements</h3>
              <p className={`text-xs ${mutedText}`}>
                Publish real-time Kannada or English updates, deadline reminders, or winner notices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('overview')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
            >
              Close
            </button>
          </div>

          {announcementTargetContest && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className={`rounded-xl border p-4 space-y-3 ${cardBg}`}>
                <label className="block text-xs font-bold">Select Contest</label>
                <select
                  value={announcementTargetContest.id}
                  onChange={(e) => setAnnContestId(e.target.value)}
                  className={`w-full rounded-lg border px-3 py-2 text-xs font-semibold ${inputClass}`}
                >
                  {contests.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.status.toUpperCase()})
                    </option>
                  ))}
                </select>

                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold">Announcement Type</label>
                    <select
                      value={annKind}
                      onChange={(e) =>
                        setAnnKind(e.target.value as 'general' | 'upcoming' | 'end' | 'winner')
                      }
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    >
                      <option value="general">General Update</option>
                      <option value="upcoming">Upcoming Contest Notice</option>
                      <option value="end">Contest End Announcement</option>
                      <option value="winner">Winner Announcement</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold">Title (Optional)</label>
                    <input
                      type="text"
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      placeholder="e.g., ಪ್ರಮುಖ ಪ್ರಕಟಣೆ"
                      className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs ${inputClass}`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold">Message *</label>
                  <textarea
                    rows={4}
                    value={annMessage}
                    onChange={(e) => setAnnMessage(e.target.value)}
                    placeholder="Write Kannada or English announcement..."
                    className={`mt-1 w-full rounded-lg border p-3 text-xs ${inputClass}`}
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy || !annMessage.trim()}
                    onClick={() =>
                      void runManagedAction(async () => {
                        await publishManagedAnnouncement({
                          contest: announcementTargetContest,
                          title: annTitle,
                          message: annMessage,
                          kind: annKind,
                        });
                        setAnnTitle('');
                        setAnnMessage('');
                      }, 'Contest announcement published live.')
                    }
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                  >
                    <Megaphone className="h-3.5 w-3.5" />
                    <span>Publish Announcement</span>
                  </button>
                </div>
              </div>

              <div className={`rounded-xl border p-4 space-y-2.5 ${cardBg}`}>
                <h4 className="text-xs font-bold uppercase tracking-wider">
                  Published Announcements ({announcementTargetContest.announcements.length})
                </h4>
                {announcementTargetContest.announcements.length === 0 ? (
                  <p className={`text-xs ${mutedText}`}>No announcements published yet.</p>
                ) : (
                  <div className="space-y-2">
                    {announcementTargetContest.announcements.map((a) => (
                      <div key={a.id} className={`rounded-lg border p-3 text-xs ${subCardBg}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">
                            {a.title || a.kind.toUpperCase()} · {formatReadableDate(a.publishedAt)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runManagedAction(
                                () =>
                                  toggleManagedAnnouncementActive(
                                    announcementTargetContest,
                                    a.id
                                  ).then(() => undefined),
                                a.active ? 'Announcement hidden.' : 'Announcement shown.'
                              )
                            }
                            className={`rounded border px-2 py-0.5 text-[11px] font-bold cursor-pointer ${inputClass}`}
                          >
                            {a.active ? 'Visible (Hide)' : 'Hidden (Show)'}
                          </button>
                        </div>
                        <p className="mt-1.5 leading-relaxed">{a.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PANEL 6: 📊 CONTEST HISTORY                                          */}
      {/* =================================================================== */}
      {activePanel === 'history' && (
        <div className={`mt-5 rounded-xl border p-5 space-y-4 ${subCardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-serif text-lg font-bold">
                📊 Contest History (Ended &amp; Archived Contests)
              </h3>
              <p className={`text-xs ${mutedText}`}>
                All historical submissions, participants, view points, end announcements, and
                winners are permanently preserved and never deleted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('overview')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
            >
              Close
            </button>
          </div>

          {historyContests.length === 0 ? (
            <div className={`rounded-lg border p-6 text-center text-xs ${cardBg} ${mutedText}`}>
              <History className="mx-auto mb-2 h-6 w-6 opacity-60" />
              No ended or archived contests yet.
            </div>
          ) : (
            <div className="space-y-3">
              {historyContests.map((c) => (
                <div key={c.id} className={`rounded-xl border p-4 ${cardBg}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        {renderStatusBadge(c.status)}
                        <span className={`text-xs ${mutedText}`}>
                          Ended: {formatReadableDate(c.endedAt || c.endDateIso)}
                        </span>
                      </div>
                      <h4 className="mt-1 font-serif text-base font-bold">{c.name}</h4>
                      <p className={`text-xs ${mutedText}`}>
                        Preserved Submissions: <strong>{c.submissionCount}</strong> · Participants:{' '}
                        <strong>{c.participantCount}</strong>
                      </p>
                    </div>
                    <span className="font-serif text-xl font-extrabold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                      ₹{c.totalPrizeAmount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {c.endAnnouncement && (
                    <div className={`mt-3 rounded-lg border p-2.5 text-xs ${subCardBg}`}>
                      <strong>End Announcement:</strong> {c.endAnnouncement}
                    </div>
                  )}

                  {c.winnersPublished && c.winners.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {c.winners.map((w) => (
                        <span
                          key={w.id}
                          className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 text-xs font-bold text-[#0F172A] dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200"
                        >
                          #{w.rank} {w.winnerName} (₹{w.amountInr})
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setWinnerContestId(c.id);
                        setActivePanel('manage-winners');
                      }}
                      className="rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      🏆 Manage / Publish Winners
                    </button>
                    {c.status === 'archived' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runManagedAction(
                            () =>
                              updateManagedContestFields(c, { status: 'ended' }).then(
                                () => undefined
                              ),
                            `Restored "${c.name}" to public Ended contests.`
                          )
                        }
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold cursor-pointer ${inputClass}`}
                      >
                        Restore to Ended Display
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
