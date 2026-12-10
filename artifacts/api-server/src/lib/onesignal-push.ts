import { createHash } from "node:crypto";
import { ownerMessageBadge } from "./push-badge";
import { privateMessageCopy, groupMessageCopy, pushText, pushDestination, batchLikes } from "./push-copy";
/** Server-only OneSignal delivery. Never expose the REST API key to the browser. */
const APP_ID = "96bd4106-2422-40f1-a5dd-238b511758d8";
type PushCategory = "messages" | "likes" | "comments" | "mentions";
type SocialNotification = { id: string; recipientId: string; actorId: string; kind: string; excerpt?: string; postId?: string | null };
type SocialSnapshot = { currentCharacterId: string; primaryCharacterId?: string; notifications: SocialNotification[]; characters: Array<{ id: string; name: string }> };
const categoryFor = (kind: string): PushCategory =>
  kind === "message" || kind === "story_reply" ? "messages" : kind === "like" ? "likes" :
  kind === "comment" || kind === "reply" || kind === "story_comment" ? "comments" : "mentions";

export function pushEventKey(ownerId:string,eventId:string,category:string){
  const h=createHash("sha256").update(`${ownerId}:${category}:${eventId}`).digest("hex");
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
async function badgeData(ownerId:string,universeId?:string){if(!universeId)return {};return ownerMessageBadge(ownerId,universeId).then(b=>({badge_count:b.count,badge_as_of:b.asOf,badge_universe:universeId})).catch(()=>({}));}
/** Only new notifications addressed to the account's active human character are eligible. */
export async function sendNewOwnerPush(ownerId: string, previous: SocialSnapshot, next: SocialSnapshot, universeId?:string): Promise<void> {
  const key = process.env.ECHO_ONESIGNAL_REST_API_KEY;
  if (!key || !ownerId) return;
  const seen = new Set(previous.notifications.map(n => n.id));
  const human=next.primaryCharacterId??'nela';
  const added = next.notifications.filter(n => !seen.has(n.id) && n.recipientId === human && n.actorId !== human);
  if(!added.length)return;
  const preferences=await (async()=>{try{const {clerkClient}=await import("@clerk/express");const owner=await clerkClient.users.getUser(ownerId);return owner.privateMetadata?.echoSocialPush as {enabled?:boolean;preview?:boolean;categories?:Partial<Record<PushCategory,boolean>>}|undefined;}catch{return undefined;}})();
  if(preferences?.enabled===false)return;
  const badge=await badgeData(ownerId,universeId);
  for (const batch of batchLikes(added).slice(0, 10)) {
    const notice=batch[0];
    const category = categoryFor(notice.kind);
    if(preferences?.categories?.[category]===false)continue;
    const actor = next.characters.find(c => c.id === notice.actorId);
    const name=pushText(actor?.name,64)||"Alguien";
    const copy=category==="messages"?privateMessageCopy(actor?.name,notice.excerpt,preferences?.preview===true):{
      title:"ECHO",body:category==="likes"?(batch.length>1?name+" y "+(batch.length-1)+(batch.length===2?" persona más indicaron":" personas más indicaron")+" que les gusta tu publicación.":name+" indicó que le gusta tu publicación."):category==="comments"?(notice.kind==="story_comment"?name+" comentó tu historia.":name+" comentó o respondió a tu publicación."):name+" te mencionó o etiquetó."
    };
    const {title,body}=copy;
    const eventKey=batch.length===1?notice.id:"likes:"+batch.map(n=>n.id).sort().join(":");
    try {
      const response = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          app_id: APP_ID,
          target_channel: "push",
          include_aliases: { external_id: [ownerId] },
          headings: { es: title, en: title },
          contents: { es: body, en: body },
          url: pushDestination(category === "messages" ? "/messages/"+encodeURIComponent(notice.actorId) : "/notifications",universeId),
          idempotency_key: pushEventKey(ownerId,eventKey,category),
          data: { event_id: notice.id, category, ...badge },
        }),
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) console.warn("OneSignal push rejected", { status: response.status, category });
    } catch (error) {
      console.warn("OneSignal push transport failed", { category, reason: error instanceof Error ? error.name : "UNKNOWN" });
    }
  }
}

/** Deliver a Creator Hub human-to-human DM after its transaction commits.
 * This is a separate push category from fictional character messages.
 * Only accounts that opted in to Creator Hub notices are eligible.
 */
export async function sendCreatorHubDmPush(input: {
  recipientOwnerId: string; senderName: string; messageId: string; kind: "text" | "voice";
}): Promise<void> {
  const key = process.env.ECHO_ONESIGNAL_REST_API_KEY;
  if (!key || !input.recipientOwnerId) return;
  try {
    const { clerkClient } = await import("@clerk/express");
    const recipient = await clerkClient.users.getUser(input.recipientOwnerId);
    if (recipient.privateMetadata?.echoCreatorHubNotifications === false || recipient.privateMetadata?.echoCreatorHubPushEnabled !== true) return;
    const language = typeof recipient.privateMetadata?.echoInterfaceLanguage === "string"
      ? recipient.privateMetadata.echoInterfaceLanguage : "es";
    const translations: Record<string, { text: string; voice: string }> = {
      es: { text: "Te envió un mensaje en Creator Hub", voice: "Te envió una nota de voz en Creator Hub" },
      en: { text: "Sent you a message in Creator Hub", voice: "Sent you a voice message in Creator Hub" },
      pt: { text: "Enviou uma mensagem no Creator Hub", voice: "Enviou uma mensagem de voz no Creator Hub" },
      fr: { text: "Vous a envoyé un message sur Creator Hub", voice: "Vous a envoyé un message vocal sur Creator Hub" },
      de: { text: "Hat dir eine Nachricht im Creator Hub gesendet", voice: "Hat dir eine Sprachnachricht im Creator Hub gesendet" },
      it: { text: "Ti ha inviato un messaggio su Creator Hub", voice: "Ti ha inviato un messaggio vocale su Creator Hub" },
      ko: { text: "Creator Hub에서 메시지를 보냈습니다", voice: "Creator Hub에서 음성 메시지를 보냈습니다" },
      ja: { text: "Creator Hubでメッセージが届きました", voice: "Creator Hubで音声メッセージが届きました" },
      zh: { text: "在 Creator Hub 中向你发送了消息", voice: "在 Creator Hub 中向你发送了语音消息" },
    };
    const body = (translations[language] ?? translations.es)[input.kind];
    const response = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        app_id: APP_ID,
        target_channel: "push",
        include_aliases: { external_id: [input.recipientOwnerId] },
        headings: { en: input.senderName },
        contents: { en: body },
        url: "https://echo-3o2.pages.dev/creator-hub",
        idempotency_key: pushEventKey(input.recipientOwnerId,input.messageId,"creatorHub"),
        data: { event_id: input.messageId, category: "creatorHub" },
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) console.warn("Creator Hub push rejected", { status: response.status });
  } catch (error) {
    console.warn("Creator Hub push failed", { reason: error instanceof Error ? error.name : "UNKNOWN" });
  }
}

/** Send one push for a newly committed group message. Historical backfills must not alert. */
export async function sendGroupMessagePush(input: {
  ownerId: string; universeId?:string; groupId: string; groupName: string; senderName: string; messageId: string; excerpt?:string;
}): Promise<void> {
  const key = process.env.ECHO_ONESIGNAL_REST_API_KEY;
  if (!key) return;
  try {
    const { clerkClient } = await import("@clerk/express");
    const owner = await clerkClient.users.getUser(input.ownerId);
    const prefs=owner.privateMetadata?.echoSocialPush as {enabled?:boolean;preview?:boolean}|undefined;
    if (owner.privateMetadata?.echoGroupPushEnabled === false || prefs?.enabled===false) return;
    const copy=groupMessageCopy(input.groupName,input.senderName,input.excerpt,prefs?.preview===true);
    const response = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        app_id: APP_ID, target_channel: "push",
        include_aliases: { external_id: [input.ownerId] },
        headings: { en: copy.title, es:copy.title },
        contents: { en: copy.body, es:copy.body },
        url: pushDestination(`/messages/group/${encodeURIComponent(input.groupId)}?from=messages`,input.universeId),
        data: { event_id: input.messageId, category: "groups", group_id: input.groupId, ...await badgeData(input.ownerId,input.universeId) },
        idempotency_key: pushEventKey(input.ownerId,input.messageId,"groups"),
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) console.warn("Group push rejected", { status: response.status });
  } catch (error) {
    console.warn("Group push transport failed", { reason: error instanceof Error ? error.name : "UNKNOWN" });
  }
}
