"use strict";
const {jobs,auth}=require("./jobs.cjs");
// Deliberately not mounted on the existing ECHO application.
// Mount only in an isolated pilot deployment, with an isolated DB and dedicated token.
function makeRouter(express,pool,config){
 const router=express.Router(),store=jobs(pool,config.kinId,config.wakeKey);
 if(typeof config.token!=="string"||config.token.length<32)throw Error("missing dedicated pilot token");
 router.use(express.json({limit:"24kb"}));
 router.use((req,res,next)=>{res.set("Cache-Control","no-store");if(!auth(req.headers.authorization,config.token))return res.sendStatus(401);next();});
 for(const op of ["claim","result","uncertain"])router.post("/"+op,async(req,res)=>{try{const result=await store.handle(op,req.body);if(result.status==="busy")return res.status(409).json(result);res.json(result);}catch{res.status(409).json({error:"pilot operation unconfirmed"});}});
 return {router,store};
}
module.exports={makeRouter};
