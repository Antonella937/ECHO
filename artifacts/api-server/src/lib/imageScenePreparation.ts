import { buildCharacterImagePrompt, buildMultiCharacterImagePrompt, imageStyleInstructions, resolveSceneCharacters } from './imagePromptBuilder';

import { isPrivateVisualPath as isPrivatePath, visualContextText, type SceneVisualContext } from './imageVisualContext';

export interface SceneCharacter {
  id: string;
  name: string;
  archived?: boolean;
  avatar?: string | null;
  identity?: {
    facialDescription?: unknown;
    bodyDescription?: unknown;
    appearance?: unknown;
    styleNotes?: unknown;
    referenceImages?: unknown;
  } | null;
}

export function prepareImageScene(
  scene: string,
  active: SceneCharacter,
  available: SceneCharacter[],
  style: keyof typeof imageStyleInstructions,
  selectedCharacterIds?: string[],
  selectedReferencePaths?: Record<string, string>,
  context?: SceneVisualContext,
) {
  // Explicit selection is authoritative; never silently substitute another character.
  const people = selectedCharacterIds?.length
    ? [active, ...selectedCharacterIds.filter(id => id !== active.id).map(id => {
      const character = available.find(person => person.id === id && !person.archived);
      if (!character) throw Error('IMAGE_SCENE_CHARACTER_NOT_FOUND');
      return character;
    })]
    : resolveSceneCharacters(scene, active, available);
  if (people.length > 4 || new Set(people.map(person => person.id)).size !== people.length) {
    throw Error('INVALID_IMAGE_SCENE_CHARACTER_COUNT');
  }
  const perPerson = people.map(person => {
    const refs = [...new Set([person.avatar, ...(Array.isArray(person.identity?.referenceImages) ? person.identity.referenceImages : [])].filter(isPrivatePath))];
    const preferred = selectedReferencePaths?.[person.id];
    if (preferred && !refs.includes(preferred)) throw Error('IMAGE_REFERENCE_NOT_OWNED_BY_CHARACTER');
    return preferred ? [preferred, ...refs.filter(ref => ref !== preferred)] : refs;
  });
  if (selectedReferencePaths && Object.keys(selectedReferencePaths).some(id => !people.some(person => person.id === id))) {
    throw Error('IMAGE_REFERENCE_CHARACTER_NOT_IN_SCENE');
  }
  const referencePaths: string[] = [];
  const referenceAssignments: string[] = [];
  const add = (path: string, name: string) => {
    if (referencePaths.length < 4 && !referencePaths.includes(path)) {
      referencePaths.push(path);
      referenceAssignments.push(name);
    }
  };
  perPerson.forEach((refs, i) => { if (refs[0]) add(refs[0], people[i].name); });
  // Preserve the first identity for every person. Reserve a second identity for solo scenes.
  if(context){
    if(people.length===1&&perPerson[0][1])add(perPerson[0][1],people[0].name);
    const location=context.location?.reference;
    if(location)add(location.mediaRef,'location only: '+context.location!.name);
    for(const outfit of context.outfits??[]){if(outfit.referencePaths[0])add(outfit.referencePaths[0],'clothing only: '+outfit.name);}
  }
  perPerson.forEach((refs, i) => refs.slice(1).forEach(path => add(path, people[i].name)));
  if(context)for(const outfit of context.outfits??[])outfit.referencePaths.slice(1).forEach(path=>add(path,'clothing only: '+outfit.name));
  const preparedPrompt = (people.length === 1
    ? buildCharacterImagePrompt({ name: people[0].name, scene, style, identity: people[0].identity ?? {} })
    : buildMultiCharacterImagePrompt({
      characters: people.map(person => ({ name: person.name, identity: person.identity ?? {} })),
      scene, style,
    })) + (referenceAssignments.length ? '\nReference image order: ' +
      referenceAssignments.map((name, i) => `image ${i + 1} = ${name}`).join('; ') +
      (context?'. Match identity references only to their named person; location references only to the setting and clothing references only to the requested wardrobe.':'. Match each reference ONLY to its named person.') : '') + (context?visualContextText(context):'');
  return {
    people: people.map(person => ({ id: person.id, name: person.name })),
    referencePaths,
    referenceAssignments,
    preparedPrompt,
    ...(context?{visualContext:{location:context.location?.name??null,outfits:(context.outfits??[]).map(o=>({characterId:o.characterId,title:o.look.title,day:o.look.day}))}}:{}),
  };
}
