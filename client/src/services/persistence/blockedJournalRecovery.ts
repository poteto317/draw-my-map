export type BlockedJournalRecovery = {
  kind: "blocked";
  initialJson: string | null;
  mapId: string;
  mapName: string;
  error: string;
};
