import { Router } from 'express';
import { atelierLink, authorizedBridgeHeader, echoMemory } from '../ai-engine/atelier-bridge';
import { readUniverse } from '../lib/universeRepository';

export const atelierBridgeRouter = Router();
atelierBridgeRouter.post('/internal/atelier-memory', async (req,res) => {
  res.set('Cache-Control','private, no-store');
  const link = atelierLink();
  if (!link || !authorizedBridgeHeader(req.get('authorization'), link.token)) {
    res.status(404).json({error:'Not found'}); return;
  }
  try {
    const snapshot = await readUniverse(link.ownerId, link.universeId);
    if (!snapshot.state) { res.status(404).json({error:'Not found'}); return; }
    res.json({version:1,messages:echoMemory(snapshot.state,link)});
  } catch {
    res.status(503).json({error:'ATELIER_MEMORY_UNAVAILABLE'});
  }
});
