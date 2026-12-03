export type ManagedContestStatus = 'draft' | 'upcoming' | 'active' | 'ended' | 'archived';

export interface ManagedContestAdditionalPrize {
  id: string;
  label: string;
  amountInr: number;
  description?: string;
}

export interface ManagedContestWinner {
  id: string;
  rank: number; // 1, 2, 3, or 4+ for special awards
  awardType: 'main' | 'special';
  prizeLabelKn: string;
  prizeLabelEn?: string;
  winnerName: string;
  amountInr: number;
  description?: string;
  entryId?: string;
  articleTitle?: string;
  articleSlug?: string;
  publishedAt?: string;
}

export interface ManagedContestAnnouncement {
  id: string;
  title?: string;
  message: string;
  kind: 'end' | 'general' | 'winner' | 'upcoming';
  publishedAt: string;
  publishedBy: string;
  active: boolean;
}

export interface ManagedContestRecord {
  id: string;
  name: string;
  nameKn?: string;
  description: string;
  category: string;
  startDateIso: string;
  endDateIso: string;
  totalPrizeAmount: number;
  firstPrizeAmount: number;
  secondPrizeAmount: number;
  thirdPrizeAmount: number;
  additionalPrizes: ManagedContestAdditionalPrize[];
  winnerCount: number;
  rulesAndConditions: string;
  eligibilityRequirements: string;
  submissionGuidelines: string;
  maxSubmissionsPerUser: number;
  bannerImageUrl?: string;
  contactInfo: string;
  customAnnouncement: string;
  endAnnouncement?: string;
  showEndAnnouncement?: boolean;
  announcements: ManagedContestAnnouncement[];
  status: ManagedContestStatus;
  /** True for the bridged initial ₹1,500 monthly news contest so existing records stay preserved. */
  isLegacyMonthlyContest: boolean;
  linkedMonthKey?: string;
  winners: ManagedContestWinner[];
  winnersPublished: boolean;
  winnersPublishedAt?: string;
  endedAt?: string;
  endedBy?: string;
  archivedAt?: string;
  archivedBy?: string;
  submissionCount: number;
  participantCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

/**
 * Public non-PII submission record stored under `/contests/{contestId}/entries/{entryId}`
 * for newly created custom contests. Contributor mobile numbers/emails are NEVER stored here.
 */
export interface ManagedContestEntry {
  id: string;
  contestId: string;
  contributorUserId?: string;
  contributorName: string;
  title: string;
  summary: string;
  location: string;
  articleUrl?: string;
  imageUrl?: string;
  viewsCount: number;
  points: number;
  status: 'approved' | 'pending' | 'disqualified';
  disqualificationReason?: string;
  submittedAt: string;
  updatedAt: string;
}

/**
 * Strictly Admin-only participant contact mapping stored under `/contestContacts/{contactId}` (Pillar 6).
 */
export interface ManagedContestParticipantContact {
  id: string;
  contestId: string;
  entryId: string;
  contributorName: string;
  contactPhone?: string;
  contactEmail?: string;
  submittedAt: string;
}

export interface ManagedContestCreateInput {
  name: string;
  nameKn?: string;
  description: string;
  category: string;
  startDateIso: string;
  endDateIso: string;
  totalPrizeAmount: number;
  firstPrizeAmount: number;
  secondPrizeAmount: number;
  thirdPrizeAmount: number;
  additionalPrizes: ManagedContestAdditionalPrize[];
  winnerCount: number;
  rulesAndConditions: string;
  eligibilityRequirements: string;
  submissionGuidelines: string;
  maxSubmissionsPerUser: number;
  bannerImageUrl?: string;
  contactInfo: string;
  customAnnouncement: string;
  status: Exclude<ManagedContestStatus, 'archived'>;
}

export const DEFAULT_LEGACY_MONTHLY_CONTEST_ID = 'legacy-monthly-1500';

export const DEFAULT_KANNADA_END_ANNOUNCEMENT =
  'ಪ್ರಸ್ತುತ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ. ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿದ ಎಲ್ಲಾ ಸ್ಪರ್ಧಿಗಳಿಗೆ ಧನ್ಯವಾದಗಳು. ವಿಜೇತರ ಪಟ್ಟಿಯನ್ನು ಕೆಳಗೆ ಪ್ರಕಟಿಸಲಾಗಿದೆ. ಮುಂದಿನ ಸ್ಪರ್ಧೆಯ ವಿವರಗಳಿಗಾಗಿ ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಜೊತೆ ಸಂಪರ್ಕದಲ್ಲಿರಿ!';

export const DEFAULT_KANNADA_WINNERS_CLOSING =
  'ಪ್ರತಿಭಾಗವಹಿಸಿದ ಎಲ್ಲಾ ಸ್ಪರ್ಧಿಗಳಿಗೆ ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ತಂಡದಿಂದ ಹೃತ್ಪೂರ್ವಕ ಧನ್ಯವಾದಗಳು ಮತ್ತು ಅಭಿನಂದನೆಗಳು!';
