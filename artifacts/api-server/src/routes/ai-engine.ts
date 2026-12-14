import { Router, type IRouter } from 'express';
import aiTweakRouter from './ai-tweak';
import imageGenerationRouter from './image-generation';
import { frankPreviewRouter } from './frank-preview';
import { aiGatewayRouter } from './ai-gateway';
import { brainPreviewRouter } from './brain-preview';
import { visionAnalysisRouter } from './vision-analysis';
import { kindroidConnectionCheckRouter } from './kindroid-connection-check';

import { hybridSharedChannelRouter } from './hybrid-shared-channel';
import { characterEngineRouter } from './character-engine';

const router: IRouter = Router();
router.use(imageGenerationRouter);
router.use(aiTweakRouter);
router.use(visionAnalysisRouter);
router.use(brainPreviewRouter);
router.use(frankPreviewRouter);
router.use(aiGatewayRouter);
router.use(kindroidConnectionCheckRouter);
router.use(characterEngineRouter);
router.use(hybridSharedChannelRouter);

export default router;
