import assert from "node:assert/strict";
import { test } from "node:test";
import { VisionAnalysisSchema, VisionError, type VisionProvider } from "../src/vision/contracts";

test("Cloudflare receives image bytes inline and returns a validated analysis", async (t) => {
  const env = process.env;
  process.env = { ...env, CLOUDFLARE_WORKERS_AI_ACCOUNT_ID: "test-account", CLOUDFLARE_WORKERS_AI_TOKEN: "test-token" };
  t.after(() => { process.env = env; });
  const { CloudflareFallbackVisionProvider } = await import("../src/vision/cloudflare");
  const primary: VisionProvider = {
    name: "openrouter",
    async analyze() { throw new VisionError("OPENROUTER_RATE_LIMITED", 429); },
  };
  const provider = new CloudflareFallbackVisionProvider(primary, async (endpoint, request) => {
    assert.match(String(endpoint), /api\.cloudflare\.com\/.*\/ai\/v1\/chat\/completions$/);
    const input = JSON.parse(String(request?.body));
    assert.equal(input.store, false);
    assert.deepEqual(input.chat_template_kwargs, { enable_thinking: false });
    assert.equal(input.model, "@cf/google/gemma-4-26b-a4b-it");
    assert.equal(input.messages[0].content[0].image_url.url, "data:image/jpeg;base64,aW1hZ2U=");
    return Response.json({
      choices: [{ message: { content: "A mint green car." } }],
      usage: { prompt_tokens: 120, completion_tokens: 20 },
    });
  });
  const result = await provider.analyze({
    image: { mimeType: "image/jpeg", base64: "aW1hZ2U=" },
    prompt: "Describe this image.",
    validate: text => VisionAnalysisSchema.parse(JSON.parse(text)),
  });
  assert.equal(result.analysis.sceneDescription, "A mint green car.");
  assert.equal(result.usage.promptTokens, 120);
  assert.equal(result.provider, "cloudflare-workers-ai");
});


test("rich fallback preserves multiple actual visual observations without requiring model JSON", async () => {
  const { CloudflareVisionProvider } = await import("../src/vision/cloudflare");
  const provider = new CloudflareVisionProvider("test-account", "test-token", async (_endpoint, request) => {
    const body = JSON.parse(String(request?.body));
    assert.match(body.messages[0].content[1].text, /plain-text observations/);
    return Response.json({ choices: [{ message: { content: "Two people pose in a mirror.\\n- Left: layered black lace skirt.\\n- Right: pink satin top with silver hardware.\\n- Amber light and a tiled wall." .replaceAll("\\n", "\n") } }] });
  });
  const result = await provider.analyze({ image: { mimeType: "image/jpeg", base64: "aW1hZ2U=" }, prompt: "DETAILED SOCIAL PHOTO V3", validate: text => VisionAnalysisSchema.parse(JSON.parse(text)) });
  assert.equal(result.analysis.sceneDescription, "Two people pose in a mirror.");
  assert.equal(result.analysis.notableDetails.length, 3);
  assert.match(result.analysis.notableDetails[1], /silver hardware/);
});


test("unexpected primary transport failure still reaches Cloudflare; primary success does not call backup",async t=>{
  const before=process.env;process.env={...before,CLOUDFLARE_WORKERS_AI_ACCOUNT_ID:"test",CLOUDFLARE_WORKERS_AI_TOKEN:"test"};t.after(()=>{process.env=before});
  const {CloudflareFallbackVisionProvider}=await import("../src/vision/cloudflare");
  let calls=0;const fallbackFetch:typeof fetch=async()=>{calls++;return Response.json({choices:[{message:{content:"A blue chair beside a window."}}]});};
  const input={image:{mimeType:"image/png",base64:"aW1hZ2U="},prompt:"Describe photo",validate:(text:string)=>VisionAnalysisSchema.parse(JSON.parse(text))};
  const fallback=new CloudflareFallbackVisionProvider({name:"primary",async analyze(){throw new TypeError("network");}},fallbackFetch);
  const result=await fallback.analyze(input);assert.equal(calls,1);assert.equal(result.provider,"cloudflare-workers-ai");
  const success=new CloudflareFallbackVisionProvider({name:"primary",async analyze(){return {...result,provider:"openrouter"};}},fallbackFetch);assert.equal((await success.analyze(input)).provider,"openrouter");assert.equal(calls,1);
});
