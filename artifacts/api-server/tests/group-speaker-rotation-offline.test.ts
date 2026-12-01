import test from "node:test";
import assert from "node:assert/strict";
import { chooseGroupSpeaker } from "../src/autonomy/group-policy";
import { buildGroupConversationContext, groupImageAttachments, groupMessageWithPhotos } from "../src/autonomy/group-context";

test("automatic spectator scene rotates across all four characters", () => {
  const now = new Date("2026-11-10T12:00:00Z");
  const participants = ["a", "b", "c", "d"];
  const candidates = participants.map(id => ({ id, enabled: true, dmEnabled: true }));
  let lastSenderId: string | null = null;
  const speakers: string[] = [];
  for (let turn = 0; turn < 8; turn++) {
    const selected = chooseGroupSpeaker({
      enabled: true, globalKillSwitchEngaged: false, liveExecutionEnabled: true,
      intervalMinutes: 0, sceneMode: true, turnMode: "automatic",
      participantIds: participants, candidates, now, lastSenderId,
    });
    assert.ok(selected);
    speakers.push(selected);
    lastSenderId = selected;
  }
  assert.deepEqual(speakers, ["a", "b", "c", "d", "a", "b", "c", "d"]);
});

test("disabled characters are skipped without blocking other speakers", () => {
  const participants = ["a", "b", "c", "d"];
  const selected = chooseGroupSpeaker({
    enabled: true, globalKillSwitchEngaged: false, liveExecutionEnabled: true,
    intervalMinutes: 0, sceneMode: true, turnMode: "automatic",
    participantIds: participants,
    candidates: participants.map(id => ({ id, enabled: id !== "c", dmEnabled: true })),
    now: new Date("2026-11-10T12:00:00Z"), lastSenderId: "b",
  });
  assert.equal(selected, "d");
});

test("group photo-only turn survives transcript and stays attached to the correct sender", () => {
  const items = groupImageAttachments([{ id: "a", type: "image", url: "/objects/r2/a" }, { id: "b", type: "video", url: "/objects/r2/b" }]);
  assert.deepEqual(items, [{ id: "a", url: "/objects/r2/a" }]);
  const context = buildGroupConversationContext({ groupName: "friends", participantIds: ["nix", "jules"], speakerId: "jules",
    displayName: id => id, narrative: true, messages: [
      { senderId: "nix", text: groupMessageWithPhotos("", [{ position: 1, observations: "Three friends at a party" }]), createdAt: new Date() },
      { senderId: "outsider", text: "unrelated private photo", createdAt: new Date() },
    ] });
  assert.match(context, /nix: \[Attached photo 1: Three friends at a party\]/);
  assert.doesNotMatch(context, /unrelated private photo/);
  assert.match(groupMessageWithPhotos("", [{ position: 1, observations: null }]), /unavailable/);
});
