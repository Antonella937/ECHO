import { configuredModelFetch } from './model-unix-transport';
import { readFrankExpression } from './frank-expression-settings';
import { localE5Embedder } from './frank-local-e5';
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
  if (process.env.ECHO_FRANK_TRIAL_ENABLED !== 'true' || input.mode !== 'preview' ||
      !input.scope.ownerId || !input.scope.universeId || !input.scope.characterId || !await dependencies.allowed(input.scope)) {
    throw Error('FRANK_TRIAL_NOT_ALLOWED');
  }
  const settings = await readFrankExpression(input.scope);
  const configuredInput = {...input,...settings};
  let embed = dependencies.embed;
  if (!embed && process.env.ECHO_FRANK_TRIAL_ENABLED === 'true') {
    try { embed = localE5Embedder(process.env.ECHO_E5_EMBEDDINGS_URL, process.env.ECHO_E5_MODEL,configuredModelFetch('e5')); }
    catch { /* invalid server configuration: use local keyword fallback */ }
  }
  let recallMethod: 'semantic'|'keyword'|'none' = 'none';
  const result=await runFrankTrial(configuredInput, {
    ...dependencies,
    recallApproved: (scope, query) => {
      if (!query.trim()) return Promise.resolve([]);
      if (!embed) {
        recallMethod='keyword';
        return relevantWorldJournals(scope.ownerId,scope.universeId,scope.characterId,query);
      }
      return relevantWorldJournals(scope.ownerId,scope.universeId,scope.characterId,query,{
        embed,minSimilarity:dependencies.minSimilarity ?? 0.74, // provisional: six bilingual synthetic queries
        onMethod:method=>{recallMethod=method;},
      });
    },
  });
  return {...result,recallMethod};
}
