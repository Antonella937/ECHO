import { relevantWorldJournals } from '../lib/worldJournalRecall';
import { runFrankTrial, type FrankTrialInput } from './frank-trial-context';

type Dependencies = Omit<Parameters<typeof runFrankTrial>[1], 'recallApproved'>;

/**
 * Production-side seam for the isolated trial. Reuse the existing published
 * journal and character audience checks; do not create a second memory store.
 * The current recall implementation is keyword-ranked. E5 semantic ranking
 * should be introduced inside that same permission-filtered repository.
 *
 * No route is mounted here, and inference remains explicitly injected.
 */
export async function runFrankTrialWithJournal(input: FrankTrialInput, dependencies: Dependencies) {
  return runFrankTrial(input, {
    ...dependencies,
    recallApproved: (scope, query) => relevantWorldJournals(
      scope.ownerId, scope.universeId, scope.characterId, query),
  });
}
