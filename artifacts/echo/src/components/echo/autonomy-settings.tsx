import { ChevronDown } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import { useAdvancedSettingsText } from '@/lib/advanced-settings-translations';
import { useState } from "react";
import { useEffect } from "react";
import { useUser } from "@clerk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getGetAutonomySettingsQueryKey,
  useGetAutonomySettings,
  useUpdateAutonomySettings,
} from "@workspace/api-client-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { getActiveUniverseId } from "@/store/persistence";

function IndependentReplyPermissions({ universeId, characters, lane }: {
  universeId: string;
  characters: Array<{ characterId: string; displayName: string; enabled: boolean }>;
  lane: 'direct' | 'story';
}) {
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    customFetch<{ characters: Array<{ characterId: string; enabled: boolean }> }>(
      `/api/autonomy/${lane}-permissions?${new URLSearchParams({ universeId })}`,
      { method: "GET", responseType: "json", cache: "no-store" },
    ).then(data => {
      if (active) setPermissions(Object.fromEntries(data.characters.map(c => [c.characterId, c.enabled])));
    }).catch(() => { if (active) setError("No se pudieron cargar los permisos."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [universeId,lane]);
  const change = async (characterId: string, enabled: boolean) => {
    setSaving(characterId);
    setError("");
    try {
      await customFetch(`/api/autonomy/${lane}-permissions`, {
        method: "PUT", responseType: "json",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ universeId, characterId, enabled }),
      });
      setPermissions(old => ({ ...old, [characterId]: enabled }));
    } catch {
      setError("No se pudo guardar el permiso.");
    } finally { setSaving(null); }
  };
  if (loading) return <p className="p-4 text-xs text-muted-foreground">Cargando permisos…</p>;
  return <div className="divide-y divide-border border-t border-border">
    <p className="p-4 text-xs text-muted-foreground">{lane==='direct'?'Permitir respuestas únicamente cuando le escribís en un chat privado. No habilita mensajes espontáneos.':'Permitir que responda tus historias por mensaje privado. Los likes y las reacciones sociales se controlan por separado.'}</p>
    {error && <p role="alert" className="p-4 text-xs text-destructive">{error}</p>}
    {characters.map(character => <div key={character.characterId} className="flex items-center gap-3 p-4">
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{character.displayName}</span>
      <Switch checked={permissions[character.characterId] ?? false} disabled={!!saving || !!error} onCheckedChange={enabled => void change(character.characterId, enabled)} aria-label={`${lane==='direct'?'Respuestas directas':'Respuestas a historias'} para ${character.displayName}`} />
    </div>)}
  </div>;
}

function PeerDmPermissions({ universeId, characterId, characters }: { universeId: string; characterId: string; characters: Array<{ characterId: string; displayName: string }> }) {
  const [enabled, setEnabled] = useState(false);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    customFetch<{ enabled: boolean; allowedPeerIds: string[] }>(`/api/dm/character-permissions?${new URLSearchParams({ universeId, characterId })}`, { method: 'GET', responseType: 'json', cache: 'no-store' })
      .then(data => { if (active) { setEnabled(data.enabled); setAllowed(data.allowedPeerIds); } })
      .catch(() => { if (active) setError('No se pudieron cargar los permisos.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [universeId, characterId]);
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await customFetch('/api/dm/character-permissions', { method: 'PUT', responseType: 'json', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ universeId, characterId, enabled, allowedPeerIds: allowed }) });
      toast({ title: 'Permisos entre personajes guardados' });
    } catch {
      setError('No se pudieron guardar los permisos.');
    } finally { setSaving(false); }
  };
  if (loading) return <p className="p-3 text-xs text-muted-foreground">Cargando permisos…</p>;
  return <div className="space-y-3 p-3">
    <label className="flex items-center justify-between gap-3 text-sm"><span>Permitir DMs con otros personajes</span><Switch checked={enabled} onCheckedChange={setEnabled} /></label>
    {enabled && <div className="space-y-2">{characters.filter(peer => peer.characterId !== characterId).map(peer => <label key={peer.characterId} className="flex items-center gap-3 text-sm"><input type="checkbox" checked={allowed.includes(peer.characterId)} onChange={e => setAllowed(old => e.target.checked ? [...old, peer.characterId] : old.filter(id => id !== peer.characterId))} /><span>{peer.displayName}</span></label>)}</div>}
    <p className="text-xs text-muted-foreground">Para conversar, ambos personajes deben autorizarse mutuamente.</p>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <button type="button" disabled={saving || !!error && loading} onClick={() => void save()} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar permisos'}</button>
  </div>;
}

const SOCIAL_ACTIONS = [
  ["feedLikes", "Likes en publicaciones y comentarios", "Likes on posts and comments"],
  ["feedComments", "Comentarios en el feed", "Feed comments"],
  ["feedPublishing", "Publicaciones autónomas", "Autonomous posts"],
  ["storyPublishing", "Historias autónomas", "Autonomous stories"],
  ["storyInteractions", "Vistas y reacciones a historias", "Story views and reactions"],
  ["dmReactions", "Reacciones a mensajes", "Message reactions"],
  ["secondaryActions", "Otras autonomías (teléfono, mundo, grupos e imágenes)", "Other autonomy (phone, world, groups and images)"],
] as const;
type SocialAction = typeof SOCIAL_ACTIONS[number][0];
type SocialPermissions = Record<SocialAction, boolean>;
function SocialActionPermissions({ universeId, characterId, masterEnabled, spanish }: {
  universeId: string; characterId: string; masterEnabled: boolean; spanish: boolean;
}) {
  type Response = { characters: Array<{ characterId: string; permissions: SocialPermissions }> };
  const client = useQueryClient();
  const queryKey = ["autonomy-social-permissions", universeId] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => customFetch<Response>(
      `/api/autonomy/social-permissions?${new URLSearchParams({ universeId })}`,
      { method: "GET", responseType: "json", cache: "no-store" },
    ),
    staleTime: 30_000,
    retry: false,
  });
  const permissions = query.data?.characters.find(c => c.characterId === characterId)?.permissions;
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const error = query.isError || saveError;
  const change = async (next: SocialPermissions) => {
    setSaving(true); setSaveError(false);
    try {
      const result = await customFetch<{ permissions: SocialPermissions }>("/api/autonomy/social-permissions", {
        method: "PUT", responseType: "json", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ universeId, characterId, permissions: next }),
      });
      client.setQueryData<Response>(queryKey, previous => previous && ({
        ...previous,
        characters: previous.characters.map(c => c.characterId === characterId ? {...c, permissions: result.permissions} : c),
      }));
    } catch { setSaveError(true); }
    finally { setSaving(false); }
  };
  // The human-operated identity deliberately has no social permission record.
  if (query.isSuccess && !permissions) return null;
  return <details className="px-4 pb-3"><summary className="cursor-pointer text-xs text-muted-foreground">{spanish ? "Permisos por acción" : "Action permissions"}</summary>
    {error && <p role="alert" className="py-2 text-xs text-destructive">{spanish ? "No se pudieron cargar o guardar los permisos." : "Could not load or save permissions."} <button onClick={() => {setSaveError(false); void query.refetch();}} className="underline">{spanish ? "Reintentar" : "Retry"}</button></p>}
    {!permissions && !error && <p className="py-2 text-xs text-muted-foreground">{spanish ? "Cargando permisos…" : "Loading permissions…"}</p>}
    {permissions && <div className="space-y-3 pt-3">
      {!masterEnabled && <p className="text-xs text-muted-foreground">{spanish ? "La autonomía social está apagada. Podés configurar permisos sin activarla." : "Social autonomy is off. You can configure permissions without enabling it."}</p>}
      <button type="button" disabled={saving} className="text-xs font-medium text-primary" onClick={() => void change({feedLikes:true,feedComments:true,feedPublishing:false,storyPublishing:false,storyInteractions:false,dmReactions:false,secondaryActions:false})}>{spanish ? "Solo likes y comentarios" : "Likes and comments only"}</button>
      {SOCIAL_ACTIONS.map(([key, es, en]) => <label key={key} className="flex items-center justify-between gap-3 text-xs"><span>{spanish ? es : en}</span><Switch checked={permissions[key]} disabled={saving} onCheckedChange={value => void change({...permissions,[key]:value})} aria-label={spanish ? es : en}/></label>)}
    </div>}
  </details>;
}

export function AutonomySettingsSection() {
  const t = useAdvancedSettingsText();
  const { user } = useUser();
  const universeId = user?.id ? getActiveUniverseId(user.id) : "primary";
  const client = useQueryClient();
  const query = useGetAutonomySettings({ universeId });
  const update = useUpdateAutonomySettings();
  const [updatingControl, setUpdatingControl] = useState<string | null>(null);
  const settings = query.data;
  const [dmDrafts, setDmDrafts] = useState<Record<string, { dmFrequency: "rarely" | "sometimes" | "frequently"; dmMediaPreference: "text" | "mixed" | "voice"; dmInstructions: string }>>({});
  useEffect(() => {
    if (!query.data) return;
    setDmDrafts(Object.fromEntries(query.data.characters.map((character) => [character.characterId, { dmFrequency: character.dmFrequency, dmMediaPreference: character.dmMediaPreference, dmInstructions: character.dmInstructions }])));
  }, [query.data]);
  const updateCache = (next: NonNullable<typeof settings>) => {
    client.setQueryData(getGetAutonomySettingsQueryKey({ universeId: next.universeId }), next);
  };

  const setKillSwitch = (engaged: boolean) => update.mutate(
    { data: { globalKillSwitchEngaged: engaged, universeId } },
    { onSuccess: updateCache, onError: () => toast({ title: t("No se pudo guardar el bloqueo global"), variant: "destructive" }) },
  );

  const setUniversePause = (paused: boolean) => update.mutate(
    { data: { universeAutonomyPaused: paused, universeId } },
    { onSuccess: updateCache, onError: () => toast({ title: t("No se pudo guardar la pausa del mundo"), variant: "destructive" }) },
  );

  const setCharacter = (characterId: string, enabled: boolean, lane: "social" | "dm") => {
    setUpdatingControl(`${lane}:${characterId}`);
    update.mutate(
      { data: { characterId, enabled, lane, universeId } },
      {
        onSuccess: updateCache,
        onError: () => toast({ title: t("No se pudo guardar el control del personaje"), variant: "destructive" }),
        onSettled: () => setUpdatingControl(null),
      },
    );
  };

  const saveDmPreferences = (characterId: string) => {
    const dmPreferences = dmDrafts[characterId];
    if (!dmPreferences) return;
    setUpdatingControl(`prefs:${characterId}`);
    update.mutate({ data: { characterId, dmPreferences, universeId } }, {
      onSuccess: updateCache,
      onError: () => toast({ title: t("No se pudieron guardar las preferencias de mensajes"), variant: "destructive" }),
      onSettled: () => setUpdatingControl(null),
    });
  };

  return (
    <section className="mt-9" aria-labelledby="autonomy-h">
      <h2 id="autonomy-h" className="px-1 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
        {t("Autonomía de texto")}
      </h2>
      <p className="mt-1.5 px-1 text-[13px] leading-relaxed text-muted-foreground">
        {!settings ? t("Consultando disponibilidad de autonomía…") : settings.liveExecutionEnabled ? t("Beta privada: los personajes habilitados pueden actuar con IA de texto. La generación manual de imágenes está disponible; las acciones autónomas con imágenes se controlan por separado.") : t("La autonomía en vivo todavía no está habilitada para esta cuenta; las simulaciones son manuales.")}
      </p>
      <div className="mt-3 divide-y divide-border rounded-2xl border border-border bg-card/60">
        <div className="flex items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{t("Pausar autonomía de este mundo")}</div>
            <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("Solo pausa este universo. Conserva las preferencias de cada personaje y no afecta a otros mundos.")}
            </div>
          </div>
          <Switch
            checked={settings?.universeAutonomyPaused ?? false}
            disabled={!settings || update.isPending}
            onCheckedChange={setUniversePause}
            aria-label={t("Pausar autonomía de este mundo")}
            data-testid="switch-universe-autonomy-pause"
          />
        </div>
        <div className="flex items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{t("Bloqueo global")}</div>
            <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {!settings ? t("Consultando estado del bloqueo global…") : settings.globalKillSwitchEngaged ? t("Pausa general activa para todas las cuentas.") : settings.liveExecutionEnabled ? t("Pausa general desactivada; los personajes habilitados pueden actuar.") : t("Pausa general desactivada; el motor en vivo sigue apagado.")}
            </div>
          </div>
          <Switch
            checked={settings?.globalKillSwitchEngaged ?? false}
            disabled={!settings || update.isPending}
            onCheckedChange={setKillSwitch}
            aria-label={t("Bloqueo global de autonomía")}
            data-testid="switch-autonomy-kill-switch"
          />
        </div>

        {query.isLoading && <div className="p-4 text-xs text-muted-foreground">{t("Cargando controles privados…")}</div>}
        {query.isError && (
          <div role="alert" className="space-y-2 p-4 text-xs text-destructive">
            <p>{t("No se pudieron cargar los controles de autonomía. No se modificaron los permisos guardados.")}</p>
            <p className="break-all text-muted-foreground">Universo consultado: {universeId}</p>
            <button type="button" onClick={() => void query.refetch()} className="rounded-lg border border-border px-3 py-2 font-semibold text-foreground">{t("Reintentar carga")}</button>
          </div>
        )}
        <details className="group" data-testid="details-social-autonomy"><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden"><span>{t("Autonomía social")} · {settings ? `${settings.characters.filter(c=>c.enabled).length}/${settings.characters.length}` : "—"}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"/></summary><div className="divide-y divide-border border-t border-border"><div className="p-4">
          <h3 className="text-sm font-semibold">{t("Autonomía social")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("Elegí quién puede publicar en el feed, subir historias, comentar, dar likes y reaccionar o responder historias por su cuenta.")}</p>
        </div>
        {settings?.characters.map((character) => (
          <div key={`social-${character.characterId}`}><div className="flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{character.displayName}</div>
              <div className="mt-1 text-xs text-muted-foreground">@{character.username}</div>
            </div>
            <Switch
              checked={character.enabled}
              disabled={update.isPending && updatingControl === `social:${character.characterId}`}
              onCheckedChange={(enabled) => setCharacter(character.characterId, enabled, "social")}
              aria-label={`${t("Autonomía social para")} ${character.displayName}`}
              data-testid={`switch-autonomy-character-${character.characterId}`}
            />
          </div>
          <SocialActionPermissions key={`${universeId}:${character.characterId}`} universeId={universeId} characterId={character.characterId} masterEnabled={character.enabled} spanish={t("Autonomía social") === "Autonomía social"} />
          </div>
        ))}
        </div></details>
        <details className="group" data-testid="details-direct-reply-permissions">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden"><span>Respuestas a mensajes directos</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"/></summary>
          {settings && <IndependentReplyPermissions lane="direct" universeId={universeId} characters={settings.characters}/>}
        </details>
        <details className="group" data-testid="details-story-interaction-autonomy">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <span>Respuestas a historias</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          {settings && <IndependentReplyPermissions lane="story" universeId={universeId} characters={settings.characters} />}
        </details>
        <details className="group" data-testid="details-peer-dm-autonomy"><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden"><span>DMs entre personajes</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" /></summary><div className="border-t border-border p-4"><p className="mb-3 text-xs text-muted-foreground">Elegí con quién puede hablar cada personaje. Estos permisos son independientes de los mensajes espontáneos hacia tu cuenta.</p>{settings?.characters.map(character => <details key={character.characterId} className="mb-2 rounded-xl border border-border"><summary className="cursor-pointer p-3 text-sm font-medium">{character.displayName}</summary><PeerDmPermissions universeId={universeId} characterId={character.characterId} characters={settings.characters} /></details>)}</div></details>
        <details className="group" data-testid="details-dm-autonomy"><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden"><span>{t("Mensajes autónomos")} · {settings ? `${settings.characters.filter(c=>c.dmEnabled).length}/${settings.characters.length}` : "—"}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"/></summary><div className="divide-y divide-border border-t border-border"><div className="p-4">
          <h3 className="text-sm font-semibold">{t("Mensajes autónomos")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("Elegí qué personajes pueden iniciar mensajes privados espontáneos, incluso cuando no estás usando ECHO. Las respuestas a mensajes que vos iniciás se controlan por separado.")}</p>
        </div>
        {settings?.characters.map((character) => (
          <div key={`dm-${character.characterId}`} className="p-4">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{character.displayName}</div>
                <div className="mt-1 text-xs text-muted-foreground">@{character.username}</div>
              </div>
              <Switch
                checked={character.dmEnabled}
                disabled={update.isPending && updatingControl === `dm:${character.characterId}`}
                onCheckedChange={(enabled) => setCharacter(character.characterId, enabled, "dm")}
                aria-label={`${t("Mensajes autónomos para")} ${character.displayName}`}
                data-testid={`switch-autonomy-dm-${character.characterId}`}
              />
            </div>
            {character.dmEnabled && dmDrafts[character.characterId] && (
              <div className="mt-3 space-y-3">
                <label className="block text-xs font-medium">
                  {t("Frecuencia de mensajes")}
                  <select
                    className="mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm"
                    value={dmDrafts[character.characterId].dmFrequency}
                    onChange={(event) => setDmDrafts((old) => ({ ...old, [character.characterId]: { ...old[character.characterId], dmFrequency: event.target.value as "rarely" | "sometimes" | "frequently" } }))}
                  >
                    <option value="rarely">{t("Rara vez")}</option>
                    <option value="sometimes">{t("A veces")}</option>
                    <option value="frequently">{t("Frecuentemente")}</option>
                  </select>
                </label>
                <label className="block text-xs font-medium">
                  {t("Tipo de mensajes preferido")}
                  <select
                    className="mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm"
                    value={dmDrafts[character.characterId].dmMediaPreference}
                    onChange={(event) => setDmDrafts((old) => ({ ...old, [character.characterId]: { ...old[character.characterId], dmMediaPreference: event.target.value as "text" | "mixed" | "voice" } }))}
                  >
                    <option value="text">{t("Solo texto")}</option>
                    <option value="voice">{t("Texto y notas de voz (solo con presupuesto de audio habilitado)")}</option>
                    <option value="mixed">{t("Texto y ocasionalmente fotos (cuando estén habilitadas y dentro de tu plan)")}</option>
                  </select>
                </label>
                <label className="block text-xs font-medium">
                  {t("Indicaciones para la IA")}
                  <textarea
                    className="mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm"
                    rows={3}
                    maxLength={600}
                    placeholder={t("Ej.: escribime espontáneamente, sin horarios fijos y con mensajes cortos.")}
                    value={dmDrafts[character.characterId].dmInstructions}
                    onChange={(event) => setDmDrafts((old) => ({ ...old, [character.characterId]: { ...old[character.characterId], dmInstructions: event.target.value } }))}
                  />
                </label>
                <p className="text-xs text-muted-foreground">{t("Las fotos y notas de voz autónomas respetan los permisos, preferencias y límites de tu plan. Los audios necesitan autorización y presupuesto habilitados.")}</p>
                <button type="button" className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50" disabled={update.isPending} onClick={() => saveDmPreferences(character.characterId)}>{t("Guardar preferencias")}</button>
              </div>
            )}
          </div>
        ))}
        </div></details>
      </div>

    </section>
  );
}
