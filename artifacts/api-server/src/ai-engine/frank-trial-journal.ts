import { relevantWorldJournals } from '../lib/worldJournalRecall';
import type { E5Embed } from '../lib/journalSemanticRank';
import { runFrankTrial, type FrankTrialInput } from './frank-trial-context';

type Dependencies = Omit<Parameters<typeof runFrankTrial>[1], 'recallApproved'> & {
  // The existing local E5 service must be supplied by a trusted server adapter.
  // Never use a user-provided URL or silently send private journals externally.
  embed?: E5Embed;
  minSimilarity?: number;
};

/** Only approved, audience-scoped journal records are eligible for ranking.
 * No production route is mounted, and generation remains explicitly injected.
 */
export async function runFrankTrialWithJournal(input: FrankTrialInput, dependencies: Dependencies) {
  let recallMethod: 'semantic'|'keyword'|'none' = 'none';
  const result=await runFrankTrial(input, {
    ...dependencies,
    recallApproved: (scope, query) => {
      if (!query.trim()) return Promise.resolve([]);
      if (!dependencies.embed) {
        recallMethod='keyword';
        return relevantWorldJournals(scope.ownerId,scope.universeId,scope.characterId,query);
      }
      return relevantWorldJournals(scope.ownerId,scope.universeId,scope.characterId,query,{
        embed:dependencies.embed,minSimilarity:dependencies.minSimilarity,
        onMethod:method=>{recallMethod=method;},
      });
    },
  });
  return {...result,recallMethod};
}
