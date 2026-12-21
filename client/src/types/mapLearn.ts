export const MAP_LEARN_VERSION = 1 as const;
export const MAP_LEARN_CARD_MAX = 100;
export const MAP_REVIEW_CARD_TEXT_MAX_CODEPOINTS = 500;
export const MAP_REVIEW_CARD_SOURCE_MAX = 3;

export type MapReviewCard = {
  id: string;
  prompt: string;
  answer: string;
  sourceNodeIds: readonly number[];
};

export type MapLearnState = {
  version: typeof MAP_LEARN_VERSION;
  revealedNodeIds: readonly number[];
  cards?: readonly MapReviewCard[];
};
