import { useLanguage } from '@/lib/i18n';
const keys = ["Avisos","Marcar todo como leído","Todo en calma","Cuando alguien comente, responda o te escriba, aparecerá aquí.","Nuevas","Anteriores","le ha gustado tu foto","ha comentado","te ha respondido","le ha gustado tu comentario","te ha mencionado","te ha escrito","ha respondido a tu historia","le ha gustado tu historia","ahora te sigue"," y "," más","Sin leer"];
const values: Record<string,string[]> = {"es":["Avisos","Marcar todo como leído","Todo en calma","Cuando alguien comente, responda o te escriba, aparecerá aquí.","Nuevas","Anteriores","le ha gustado tu foto","ha comentado","te ha respondido","le ha gustado tu comentario","te ha mencionado","te ha escrito","ha respondido a tu historia","le ha gustado tu historia","ahora te sigue"," y "," más","Sin leer"],"en":["Notifications","Mark all as read","All quiet","When someone comments, replies or messages you, it will appear here.","New","Earlier","liked your photo","commented","replied to you","liked your comment","mentioned you","messaged you","replied to your story","liked your story","now follows you"," and "," more","Unread"],"pt":["Notificações","Marcar tudo como lido","Tudo tranquilo","Comentários, respostas e mensagens aparecerão aqui.","Novas","Anteriores","curtiu sua foto","comentou","respondeu a você","curtiu seu comentário","mencionou você","enviou uma mensagem","respondeu ao seu story","curtiu seu story","agora segue você"," e "," outros","Não lida"],"fr":["Notifications","Tout marquer comme lu","Tout est calme","Les commentaires, réponses et messages apparaîtront ici.","Nouvelles","Précédentes","a aimé votre photo","a commenté","vous a répondu","a aimé votre commentaire","vous a mentionné","vous a écrit","a répondu à votre story","a aimé votre story","vous suit désormais"," et "," autres","Non lue"],"de":["Benachrichtigungen","Alle als gelesen markieren","Alles ruhig","Kommentare, Antworten und Nachrichten erscheinen hier.","Neu","Früher","gefällt dein Foto","hat kommentiert","hat dir geantwortet","gefällt dein Kommentar","hat dich erwähnt","hat dir geschrieben","hat auf deine Story geantwortet","gefällt deine Story","folgt dir jetzt"," und "," weitere","Ungelesen"],"it":["Notifiche","Segna tutte come lette","Tutto tranquillo","Commenti, risposte e messaggi appariranno qui.","Nuove","Precedenti","ha messo mi piace alla tua foto","ha commentato","ti ha risposto","ha apprezzato il tuo commento","ti ha menzionato","ti ha scritto","ha risposto alla tua storia","ha messo mi piace alla tua storia","ora ti segue"," e "," altri","Non letta"],"ko":["알림","모두 읽음으로 표시","아직 알림이 없습니다","댓글, 답장 또는 메시지가 오면 여기에 표시됩니다.","새 알림","이전 알림","사진에 좋아요를 눌렀습니다","댓글을 남겼습니다","답장했습니다","댓글에 좋아요를 눌렀습니다","회원님을 언급했습니다","메시지를 보냈습니다","스토리에 답장했습니다","스토리에 좋아요를 눌렀습니다","팔로우하기 시작했습니다"," 외 ","명","읽지 않음"],"ja":["通知","すべて既読にする","通知はありません","コメント、返信、メッセージが届くとここに表示されます。","新着","以前","写真にいいねしました","コメントしました","返信しました","コメントにいいねしました","あなたをメンションしました","メッセージを送りました","ストーリーに返信しました","ストーリーにいいねしました","フォローしました"," とほか","人","未読"],"zh":["通知","全部标为已读","暂无通知","收到评论、回复或消息后会显示在这里。","新通知","较早通知","赞了你的照片","发表了评论","回复了你","赞了你的评论","提到了你","给你发了消息","回复了你的动态","赞了你的动态","关注了你"," 和另外 ","人","未读"]};
export function useNotificationsText() { const language = useLanguage(); return (key: string) => { const i = keys.indexOf(key); if(key === 'comentó tu historia') return ({es:'comentó tu historia',en:'commented on your story',pt:'comentou seu story',fr:'a commenté votre story',de:'hat deine Story kommentiert',it:'ha commentato la tua storia',ko:'스토리에 댓글을 남겼습니다',ja:'ストーリーにコメントしました',zh:'评论了你的动态'} as Record<string,string>)[language] ?? key; return i < 0 ? key : values[language]?.[i] ?? key; }; }

const voiceTranscriptLabels: Record<string, string> = {
  es: 'Transcripción de nota de voz',
  en: 'Voice message transcription',
  pt: 'Transcrição de mensagem de voz',
  fr: 'Transcription du message vocal',
  de: 'Sprachnachricht-Transkription',
  it: 'Trascrizione del messaggio vocale',
  ko: '음성 메시지 받아쓰기',
  ja: 'ボイスメッセージの文字起こし',
  zh: '语音消息转录',
};
/** Only translate system-generated labels, never the user's message content. */
export function useLocalizedNotificationExcerpt() {
  const language = useLanguage();
  return (excerpt: string) => excerpt.replace(
    /\[Transcripción de nota de voz\]/gi,
    '[' + (voiceTranscriptLabels[language] ?? voiceTranscriptLabels.es) + ']',
  );
}
