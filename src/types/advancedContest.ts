export type AdvancedContestStatus = 'draft' | 'upcoming' | 'active' | 'ended';

export type AdvancedWinnerPlace = 'first' | 'second' | 'third' | 'special';

export interface AdvancedContestWinnerItem {
  id: string;
  place: AdvancedWinnerPlace;
  rankOrder: number;
  labelKn: string;
  labelEn: string;
  winnerName: string;
  prizeAmountInr: number;
  views?: number;
  description?: string;
  entryId?: string;
  articleTitle?: string;
  articleSlug?: string;
}

export interface AdvancedContestAdditionalPrize {
  id: string;
  title: string;
  amountInr: number;
  description?: string;
}

export interface AdvancedContestRecord {
  id: string;
  /** Links to ContestMonthRecord.monthKey so submissions, views, and participants stay preserved. */
  linkedMonthKey: string;
  contestName: string;
  contestNameEn?: string;
  description: string;
  category: string;
  startsAtIso: string;
  endsAtIso: string;
  totalPrizeAmountInr: number;
  firstPrizeAmountInr: number;
  secondPrizeAmountInr: number;
  thirdPrizeAmountInr: number;
  additionalPrizes: AdvancedContestAdditionalPrize[];
  numberOfWinners: number;
  rulesAndConditions: string;
  eligibilityRequirements: string;
  submissionGuidelines: string;
  /** 0 means unlimited submissions per user during the contest period. */
  maxSubmissionsPerUser: number;
  bannerImageUrl?: string;
  contactInfo: string;
  customAnnouncement: string;
  endAnnouncementKn: string;
  endAnnouncementPublished: boolean;
  endAnnouncementPublishedAt?: string;
  status: AdvancedContestStatus;
  archived: boolean;
  winners: AdvancedContestWinnerItem[];
  winnersPublished: boolean;
  winnersPublishedAt?: string;
  endedAt?: string;
  endedBy?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface AdvancedContestSystemState {
  version: number;
  currentContestId: string;
  globalAnnouncementKn: string;
  globalAnnouncementActive: boolean;
  contests: AdvancedContestRecord[];
  updatedAt: string;
  updatedBy: string;
}

export interface EndCurrentContestInput {
  contestId?: string;
  announcementKn: string;
  winners?: AdvancedContestWinnerItem[];
  publishWinners?: boolean;
  allowUpdateIfAlreadyEnded?: boolean;
}

export interface SaveAdvancedWinnersInput {
  contestId?: string;
  winners: AdvancedContestWinnerItem[];
  publish?: boolean;
  publishWinners?: boolean;
}

export interface CreateOrUpdateAdvancedContestInput {
  id?: string;
  linkedMonthKey?: string;
  contestName: string;
  contestNameEn?: string;
  description?: string;
  category?: string;
  startsAtIso: string;
  endsAtIso: string;
  totalPrizeAmountInr: number;
  firstPrizeAmountInr: number;
  secondPrizeAmountInr: number;
  thirdPrizeAmountInr: number;
  additionalPrizes?: AdvancedContestAdditionalPrize[];
  numberOfWinners?: number;
  rulesAndConditions?: string;
  eligibilityRequirements?: string;
  submissionGuidelines?: string;
  maxSubmissionsPerUser?: number;
  bannerImageUrl?: string;
  contactInfo?: string;
  customAnnouncement?: string;
  endAnnouncementKn?: string;
  status: AdvancedContestStatus;
  archived?: boolean;
}
