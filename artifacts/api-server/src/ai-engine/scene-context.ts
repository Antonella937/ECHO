/** Construct a valid, bounded scene prompt without slicing serialized JSON.
 * The current event and the latest visible human event are never truncated.
 * Only actor-visible scene events may be passed into this helper.
 */
type Row = Record<string, unknown>;
const record = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const clip = (value: unknown, limit: number): string => typeof value === 'string' ? value.slice(0,limit) : '';
const words = (value: unknown, count: number, limit: number): string[] => Array.isArray(value)
  ? value.filter((x): x is string => typeof x === 'string').slice(0,count).map(x => x.slice(0,limit)) : [];
export const sceneIdentityRule = 'SPEAKER IDENTITY: ONLY the selected speaker speaks. The speaker.id and speaker.name in the scene context are your own identity, not another participant. When your name appears in another character’s event, that refers to YOU. Never treat yourself as a separate character, address yourself, look at yourself as another participant, or repeat their first-person perspective. First-person pronouns in prior events refer to the actorId of that event, never to you unless the actorId equals speaker.id. The human controls Nix. Respond to the latest visible event, retaining the latest human contribution as context. Do not repeat greetings or actions that already happened.';
export function buildApartmentSceneContext(input: {
  scene: { sceneId: string; title: unknown; premise: unknown; canon: unknown };
  character: { id: string; name: string; configuration?: unknown };
  participants: { id: string; name: string }[];
  sceneCast: unknown[];
  previousSummary: string;
  visible: Row[];
  humanId: string;
  budget?: number;
}): string {
  const configuration = record(input.character.configuration);
  const personality = record(configuration.personality);
  const voice = record(configuration.voice);
  const basic = record(configuration.basic);
  const id = input.character.id;
  const names = new Map(input.participants.map(p => [p.id, p.name]));
  const event = (row: Row | undefined) => row ? {
    id: row.event_id, actorId: row.actor_id,
    actorName: names.get(String(row.actor_id)) ?? String(row.actor_id),
    perspective: row.actor_id === id ? 'self' : row.actor_id === input.humanId ? 'human' : 'other',
    text: typeof row.text === 'string' ? row.text : '',
    photoDescription: typeof row.photo_description === 'string' ? row.photo_description : null,
  } : null;
  const trigger = input.visible.at(-1);
  const latestHuman = [...input.visible].reverse().find(e => e.actor_id === input.humanId);
  const excluded = new Set([trigger?.event_id,latestHuman?.event_id]);
  const participantIds = new Set(input.participants.map(p=>p.id));
  const relationships = Array.isArray(configuration.relationships) ? configuration.relationships.map(record)
    .filter(r=>typeof r.targetId === 'string' && participantIds.has(r.targetId))
    .map(r=>({targetId:r.targetId,targetName:names.get(String(r.targetId)),preset:r.preset,trust:r.trust,closeness:r.closeness,tension:r.tension,attraction:r.attraction,description:clip(r.description,600)})) : [];
  const data = {
    speaker: { id, name: input.character.name, alias: id === input.humanId ? 'Nix' : undefined },
    scene: { ...input.scene, premise: clip(input.scene.premise,4000) },
    participants: input.participants,
    profile: {
      basic: { age: basic.age, pronouns: basic.pronouns, notes:clip(basic.notes,500), interests:words(basic.interests,6,80) },
      personality: { description:clip(personality.description,2200), traits:words(personality.traits,12,100), boundaries:words(personality.boundaries,8,200), humor:clip(personality.humor,160), emotionalStyle:clip(personality.emotionalStyle,200), temperament:clip(personality.temperament,160) },
      voice: { speakingStyle:clip(voice.speakingStyle,750), vocabulary:clip(voice.vocabulary,200), messageLength:voice.messageLength },
      relationships,
    },
    fictionalCast: [] as unknown[],
    sceneMemory: '',
    recentEvents: [] as ReturnType<typeof event>[],
    latestHumanEvent: latestHuman?.event_id === trigger?.event_id ? null : event(latestHuman),
    currentEvent: event(trigger),
  };
  const budget = input.budget ?? 14000;
  const size = () => JSON.stringify(data).length;
  // Preserve the complete current and human turns even if they exceed the soft budget.
  // Add newest complete history entries first, never cut an event in the middle.
  for (const row of [...input.visible].reverse()) {
    if (excluded.has(row.event_id)) continue;
    if (data.recentEvents.length >= 8) break;
    data.recentEvents.unshift(event(row));
    if (size() > budget) { data.recentEvents.shift(); break; }
  }
  for (const c of input.sceneCast) {
    data.fictionalCast.push(c);
    if (size() > budget) {data.fictionalCast.pop(); break;}
  }
  data.sceneMemory = input.previousSummary.slice(0,Math.min(1800,Math.max(0,budget-size()-32)));
  if (size() > budget) data.sceneMemory = '';
  // No global character memory, no reference images, no unrelated DMs.
  return JSON.stringify(data);
}
