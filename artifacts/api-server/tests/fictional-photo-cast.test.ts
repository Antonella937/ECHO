import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmedFictionalPhotoCast, fictionalSelfPerspective } from "../src/ai-engine/fictional-photo-canon";
test("confirmed group photo includes Jules as herself",()=>{const c=confirmedFictionalPhotoCast("s_mx4bbss5574k1","jules-vega");assert.equal(c.speakerDepicted,true);assert.match(fictionalSelfPerspective(c,"Jules",["Nix","Jules","Tess"]),/YOU \(Jules\)/);assert.equal(confirmedFictionalPhotoCast("s_mx4bbss5574k1","logan-pierce").speakerDepicted,false);});
test("new creator cast is not inferred from tags or a face; partial cast remains uncertain",()=>{assert.equal(confirmedFictionalPhotoCast("new","jules-vega").speakerDepicted,null);assert.equal(confirmedFictionalPhotoCast("new","jules-vega",["jules-vega","nela"]).speakerDepicted,true);assert.equal(confirmedFictionalPhotoCast("s_mx4b9wymeiz2d","tess-okafor").speakerDepicted,null);});
