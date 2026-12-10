import { SCHEMA_VERSION, type SocialState } from '../domain/types';
import { upgradeAccounts } from '../domain/accounts';
import { repairOrphanedCharacterLinks } from '../domain/character-core';
import { mergeUniverse, same, type MergeConflict, type Resolutions } from './merge';
import {
  loadUniverse, loadUniverseRevision, saveUniverse, RevisionConflict, loadRecovery, saveRecovery,
  loadLegacyState, fingerprint, importedBy, markImported, cacheMigration,
  cachedMigration, moveLocalImagesToPrivateStorage, verifySavedUniverse,
  claimLegacy, legacyOwner,
} from './persistence';

const defaultIO = {
  loadUniverse, saveUniverse, loadRecovery, saveRecovery, loadLegacyState,
  fingerprint, importedBy, markImported, cacheMigration, cachedMigration,
  moveLocalImagesToPrivateStorage, verifySavedUniverse,
  claimLegacy, legacyOwner,
};

export interface SyncView {
  state: SocialState | null;
  error: string | null;
  busy: boolean;
  lastSavedAt: number | null;
  conflicts: MergeConflict[];
  legacyAvailable: boolean;
  importVerified: boolean;
  importing: boolean;
}

/** One coordinator per authenticated owner/session. All writes are serialized. */
export class UniverseSync {
  view: SyncView = {
    state: null, error: null, busy: false, lastSavedAt: null,
    conflicts: [], legacyAvailable: false, importVerified: false, importing: false,
  };
  private base: SocialState | null = null;
  private remoteRevision: number | null = null;
  private generation = 0;
  private running: Promise<void> | null = null;
  private disk: Promise<void> = Promise.resolve();
  private stopped = false;
  private importHash: string | null = null;
  private decisions: Resolutions = {};
  private conflictRemote: SocialState | null = null;
  private preparingImport = false;

  constructor(
    private owner: string, private seed: () => SocialState,
    private publish: (view: SyncView) => void,
    private io = defaultIO,
    private universeId = 'primary',
  ) {}

  private recoveryOwner() { return this.universeId === 'primary' ? this.owner : `${this.owner}:universe:${this.universeId}`; }
  private emit() { if (!this.stopped) this.publish({ ...this.view }); }
  stop() { this.stopped = true; }
  /** Read-only diagnostic snapshot; never mutates local or server history. */
  exportConflictBackup() {
    return structuredClone({
      format: 'echo-conflict-backup-v2',
      savedAt: new Date().toISOString(),
      universeId: this.universeId,
      base: this.base,
      state: this.view.state,
      remote: this.conflictRemote,
      conflicts: this.view.conflicts,
    });
  }
  private backup() {
    if (!this.view.state) return this.disk;
    const recovery = structuredClone({ base: this.base, state: this.view.state });
    this.disk = this.disk.catch(() => undefined).then(() => this.io.saveRecovery(this.recoveryOwner(), recovery));
    return this.disk;
  }
  async initialize() {
    this.view.busy = true; this.view.error = null; this.emit();
    try {
      const [remote, recovery, legacy] = await Promise.all([
        this.io.loadUniverse(this.universeId), this.io.loadRecovery(this.recoveryOwner()), this.universeId === 'primary' ? this.io.loadLegacyState() : Promise.resolve(null),
      ]);
      if (this.stopped) return;
      this.remoteRevision = remote.revision;
      if (legacy) {
        const hash = await this.io.fingerprint(legacy);
        const claimedBy = await this.io.legacyOwner(hash);
        this.view.legacyAvailable = (!claimedBy || claimedBy === this.owner) && !await this.io.importedBy(this.owner, hash);
      }
      this.base = recovery && !same(recovery.base, recovery.state) ? recovery.base : remote.state;
      this.view.state = recovery && !same(recovery.base, recovery.state)
        ? recovery.state : remote.state ?? this.seed();
      // A mobile device can have an old pending recovery snapshot while
      // server-side Kindroid autonomy has added new DMs. Show remote-only
      // messages immediately without replacing local drafts or edited messages.
      // The subsequent three-way sync still resolves edits and deletions.
      if (remote.state && this.view.state) {
        const localHighlights = this.view.state.highlights ?? [];
        const remoteHighlights = remote.state.highlights ?? [];
        const knownHighlights = new Set(localHighlights.map(h => h.id));
        const localMessages = this.view.state.messages ?? [];
        const knownMessages = new Set(localMessages.map(m => m.id));
        this.view.state = {
          ...this.view.state,
          highlights: [...localHighlights, ...remoteHighlights.filter(h => !knownHighlights.has(h.id))],
          messages: [...localMessages, ...remote.state.messages.filter(m => !knownMessages.has(m.id))],
        };
      }
      this.view.state = repairOrphanedCharacterLinks(upgradeAccounts(this.view.state));
      // The human-selected primary identity is the safe entry point on a new
      // session. A previously active AI persona must not replace it on reload.
      const primaryId = this.view.state.primaryCharacterId;
      if (primaryId && this.view.state.characters.some(character => character.id === primaryId && !character.archived)) {
        this.view.state = { ...this.view.state, currentCharacterId: primaryId };
      }
      // The remote universe is already loaded. A local recovery failure should
      // not prevent the coordinator from attempting its remote sync.
      try { await this.backup(); }
      catch (error) {
        this.view.error = `No se pudo conservar la copia de recuperación: ${(error as Error).message}`;
      }
    } catch (e) { this.view.error = (e as Error).message; }
    finally { this.view.busy = false; this.emit(); }
    if (this.view.state) await this.sync();
  }
  /** Refresh after a server-side approved event without discarding local edits. */
  async refreshAfterApproval() {
    if (this.stopped) return;
    if (this.running) await this.running;
    if (this.view.conflicts.length) throw new Error('Resolve pending conflicts before refreshing.');
    await this.sync();
    if (this.view.error || this.view.conflicts.length)
      throw new Error(this.view.error ?? 'Pending synchronization conflicts');
    // A clean sync merges the latest remote revision into the local view.
  }
  edit(update: (state: SocialState) => SocialState) {
    if (!this.view.state || this.view.conflicts.length || this.importHash || this.preparingImport) return;
    this.view.state = update(this.view.state);
    this.generation++;
    // Persist the pending change even when network requests fail.
    void this.backup().catch(e => {
      this.view.error = `No se pudo conservar la copia de recuperación: ${e.message}`; this.emit();
    });
    this.emit();
  }
  async importLegacy() {
    if (this.universeId !== 'primary') return;
    if (this.preparingImport || this.importHash) return;
    await this.sync();
    if (this.view.conflicts.length || this.view.error) return;
    if (this.running) await this.running;
    const legacy = await this.io.loadLegacyState();
    if (!legacy) return;
    if (legacy.version !== SCHEMA_VERSION) {
      this.view.error = 'La versión de los datos locales no es compatible. El original sigue intacto.'; this.emit(); return;
    }
    const hash = await this.io.fingerprint(legacy);
    if (await this.io.importedBy(this.owner, hash)) {
      this.view.legacyAvailable = false; this.view.importVerified = true; this.emit(); return;
    }
    this.view.busy = true; this.view.error = null; this.emit();
    this.preparingImport = true; this.view.importing = true; this.emit();
    try {
      await this.io.claimLegacy(this.owner, hash);
      // Cache converted refs so retries reuse uploads, including after reload.
      const converted = await this.io.cachedMigration(this.owner, hash) ??
        await this.io.moveLocalImagesToPrivateStorage(legacy);
      await this.io.cacheMigration(this.owner, hash, converted);
      this.importHash = hash;
      this.base = null; // explicit union of old and remote content by stable id
      this.view.state = converted;
      this.generation++;
      await this.backup();
    } catch (e) { this.view.error = (e as Error).message; }
    finally { this.preparingImport = false; this.view.busy = false; this.view.importing = false; this.emit(); }
    if (this.importHash) await this.sync();
  }
  resolve(decisions: Resolutions) {
    this.decisions = decisions;
    this.view.conflicts = [];
    void this.sync();
  }
  async sync() {
    if (this.stopped || !this.view.state || this.preparingImport) return;
    if (this.running) return this.running;
    this.running = this.drain().finally(() => { this.running = null; });
    return this.running;
  }
  private async drain() {
    // Edits made during a save must not depend on the next polling interval.
    while (!this.stopped && await this.perform()) { /* drain newer edits */ }
  }
  private async perform(): Promise<boolean | void> {
    this.view.busy = true; this.view.error = null; this.emit();
    let localRecoveryFailure: string | null = null;
    try {
      // A full local recovery snapshot can exceed Safari's IndexedDB quota.
      // Do not let a failed local write prevent an authenticated server save.
      // If the server also fails, surface BOTH failures so the user knows the
      // pending edit has not been durably preserved anywhere.
      try { await this.disk; }
      catch (error) { localRecoveryFailure = (error as Error).message; }
      for (let attempt = 0; attempt < 5; attempt++) {
        // On an unchanged idle device, a tiny revision probe replaces the
        // full universe download. Never skip when local edits or conflicts exist.
        const clean = this.base !== null && this.view.state !== null &&
          this.view.conflicts.length === 0 && !this.importHash &&
          Object.keys(this.decisions).length === 0 &&
          same({ ...this.base, currentCharacterId: '' }, { ...this.view.state, currentCharacterId: '' });
        if (attempt === 0 && clean && !localRecoveryFailure && this.remoteRevision !== null && this.io === defaultIO) {
          const probeGeneration = this.generation;
          const revision = await loadUniverseRevision(this.universeId);
          if (revision === this.remoteRevision && probeGeneration === this.generation) {
            this.view.lastSavedAt = Date.now();
            return;
          }
        }
        const remote = await this.io.loadUniverse(this.universeId);
        if (this.stopped) return;
        // Resolutions apply only to the exact remote version the user reviewed.
        if (Object.keys(this.decisions).length && !same(remote.state, this.conflictRemote)) {
          this.decisions = {};
        }
        const draft = this.view.state!;
        const generation = this.generation;
        const merged = mergeUniverse(this.base, draft, remote.state, this.decisions);
        if (merged.conflicts.length) {
          this.view.conflicts = merged.conflicts;
          this.conflictRemote = remote.state;
          await this.backup();
          return;
        }
        const privateState = await this.io.moveLocalImagesToPrivateStorage(repairOrphanedCharacterLinks(merged.state));
        if (this.stopped) return;
        let saved = remote;
        try {
          // An idle device must not fight another device's active-character UI
          // choice. A real local switch is still saved as part of a local edit.
          const contentOnly = (s: SocialState | null) => s && { ...s, currentCharacterId: 'nela' };
          const identityChangedLocally = this.base?.currentCharacterId !== draft.currentCharacterId;
          if (!same(contentOnly(privateState), contentOnly(remote.state)) || identityChangedLocally)
            saved = await this.io.saveUniverse(privateState, remote.revision, this.universeId);
        } catch (e) {
          if (e instanceof RevisionConflict) { this.decisions = {}; continue; }
          throw e;
        }
        if (this.stopped || !saved.state) return;
        // Do not drop edits made while the network request was in flight.
        const next = this.generation === generation
          ? { state: saved.state, conflicts: [] }
          : mergeUniverse(draft, this.view.state!, saved.state);
        const activeId = this.view.state!.currentCharacterId;
        const active = next.state.characters.some(c => c.id === activeId && !c.archived) ? activeId : 'nela';
        this.remoteRevision = saved.revision;
        this.base = structuredClone(saved.state);
        this.base.currentCharacterId = active;
        next.state = structuredClone(next.state);
        next.state.currentCharacterId = active;
        this.view.state = same(this.view.state, next.state) ? this.view.state : next.state;
        this.view.conflicts = next.conflicts;
        this.conflictRemote = saved.state;
        this.decisions = {};
        // The server now holds the merged state. A failed local snapshot is
        // non-fatal here; future edits will retry local recovery as before.
        try { await this.backup(); }
        catch (error) { localRecoveryFailure = (error as Error).message; }
        if (this.importHash) {
          await this.io.verifySavedUniverse(saved.state, this.universeId);
          await this.io.markImported(this.owner, this.importHash);
          this.importHash = null;
          this.view.legacyAvailable = false;
          this.view.importVerified = true;
        }
        this.view.lastSavedAt = Date.now();
        return this.generation !== generation && !this.view.conflicts.length && !this.view.error;
      }
      throw new Error('Hay cambios simultáneos continuos. Tus cambios están conservados en este dispositivo; reintenta.');
    } catch (e) {
      this.view.error = (e as Error).message + (localRecoveryFailure
        ? ` Además, no se pudo guardar la copia local (${localRecoveryFailure}). Descargá una copia antes de cerrar ECHO.`
        : '');
      // Verification can be retried from the retained legacy copy; don't leave
      // the UI accepting clicks that would be silently blocked.
      this.importHash = null;
    }
    finally { this.view.busy = false; this.emit(); }
  }
}
