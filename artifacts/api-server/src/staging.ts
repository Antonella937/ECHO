import express from "express";
import path from "node:path";
import {existsSync} from "node:fs";

// Separate staging entry: deliberately does not import index.ts or start autonomy,
// scheduled posts, group reconciliation, or DM recovery workers.
if(process.env.ECHO_ISOLATED_PREVIEW!=="true")throw new Error("Isolated preview must be explicitly enabled");
if(process.env.ECHO_ACCESS_MODE==="public"||process.env.ECHO_AUTONOMY_LIVE_ENABLED==="true"||process.env.ECHO_AUTONOMY_PRIVATE_BETA_ENABLED==="true")throw new Error("Live execution is not allowed in this UI preview");
const server=express();
const root=path.resolve(process.cwd(),"artifacts/echo/dist/public");
if(!existsSync(path.join(root,"index.html")))throw new Error("Preview frontend not built");
const configured=Boolean(process.env.CLERK_PUBLISHABLE_KEY&&process.env.CLERK_SECRET_KEY&&process.env.DATABASE_URL&&process.env.ECHO_BETA_ALLOWED_USER_IDS);
server.get("/preview-health",(_req,res)=>{res.setHeader("Cache-Control","no-store");res.json({status:"ok",mode:"isolated-ui-preview",authConfigured:configured});});
if(configured){
 const {default:api}=await import("./app");
 server.use((req,res,next)=>{
   if(req.path==="/api"||req.path.startsWith("/api/")||req.path.startsWith("/objects/"))return api(req,res,next);
   next();
 });
 server.use(express.static(root,{index:false}));
 server.get(/.*/, (req,res)=>{
   if(req.path.startsWith("/api/")||req.path.startsWith("/objects/")||path.extname(req.path)){res.sendStatus(404);return;}
   res.setHeader("Cache-Control","no-store");res.sendFile(path.join(root,"index.html"));
 });
}else{
 server.get(/.*/,(_req,res)=>{res.setHeader("Cache-Control","no-store");res.status(503).type("html").send('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ECHO Preview</title><style>body{background:#161319;color:#eee;font:16px system-ui;display:grid;place-items:center;min-height:90vh;margin:0}main{text-align:center;padding:24px}h1{font-size:48px;font-weight:500;letter-spacing:-3px}p{color:#c8bbc9}</style><main><h1>Echo</h1><p>Vista de prueba privada · falta configurar el inicio de sesión.</p><small>by Nela</small></main></html>');});
 server.use((_req,res)=>res.sendStatus(503));
}
const port=Number(process.env.PORT);
if(!Number.isSafeInteger(port)||port<1)throw new Error("Invalid PORT");
server.listen(port,"0.0.0.0");
