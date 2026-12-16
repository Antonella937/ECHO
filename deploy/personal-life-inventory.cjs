// Read-only operational inventory. Run inside the existing private API container.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
async function main(){
 const owner=process.env.ECHO_BETA_ALLOWED_USER_IDS;
 if(!owner||owner!==process.env.ECHO_AUTONOMY_PRIVATE_BETA_OWNER_IDS||!process.env.DATABASE_URL)throw Error('SCOPE_NOT_VERIFIED');
 let pg;
 for(const root of [process.cwd(),'/app','/app/lib/db','/app/artifacts/api-server']){
  const base=path.join(root,'node_modules','.pnpm');
  const files=[path.join(root,'package.json'),...(fs.existsSync(base)?fs.readdirSync(base).filter(x=>x.startsWith('pg@')).map(x=>path.join(base,x,'node_modules','pg','package.json')):[])];
  for(const file of files){try{pg=createRequire(file)('pg');if(pg?.Client)break;}catch{}}
  if(pg?.Client)break;
 }
 if(!pg?.Client)throw Error('PG_UNAVAILABLE');
 const db=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:10000,statement_timeout:15000});
 await db.connect();
 try{
  await db.query('BEGIN READ ONLY');
  const role=(await db.query('SELECT current_database() AS db,current_user AS role')).rows[0];
  if(role.db!=='echo_operational_20261211'||role.role!=='echo_operational_writer')throw Error('UNEXPECTED_DB_OR_ROLE');
  const result=await db.query("SELECT state FROM echo_universes WHERE owner_id=$1 AND universe_id='primary' AND archived_at IS NULL AND deleted_at IS NULL AND state->>'primaryCharacterId'='nela'",[owner]);
  if(result.rowCount!==1)throw Error('UNIVERSE_NOT_VERIFIED');
  const w=result.rows[0].state;
  const profiles=(w.characters||[]).filter(c=>!c.archived&&c.id!==w.primaryCharacterId&&/(hyunjin|hyunnn)/i.test(c.name+' '+c.handle));
  const output=[];
  for(const c of profiles){
   const apps={};
   for(const table of ['echo_phone_hub','echo_phone_secret','echo_phone_wellness','echo_character_gallery']){
    const exists=await db.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=ANY($2::text[])",[table,['owner_id','universe_id','character_id']]);
    if(exists.rows[0].n!==3){apps[table]='unavailable';continue;}
    if(table==='echo_phone_hub'){
     const rows=await db.query("SELECT state FROM echo_phone_hub WHERE owner_id=$1 AND universe_id='primary' AND character_id=$2",[owner,c.id]);
     const s=rows.rows[0]?.state;
     apps[table]={rows:rows.rowCount,keepsakes:s?.keepsakes?.length??0,albums:s?.albums?.length??0,playlists:s?.musicCollection?.playlists?.length??0};
    }else{
     apps[table]=(await db.query("SELECT count(*)::int AS n FROM "+table+" WHERE owner_id=$1 AND universe_id='primary' AND character_id=$2",[owner,c.id])).rows[0].n;
    }
   }
   const messages=(w.messages||[]).filter(m=>!m.historyOnly&&(m.senderId===c.id||m.recipientId===c.id)&&!m.hiddenForIds?.includes(c.id)).length;
   output.push({id:c.id,name:c.name,handle:c.handle,messages,apps});
  }
  console.log(JSON.stringify({profiles:output,matchCount:output.length,paused:w.settings?.autonomyPaused===true},null,2));
 }finally{await db.query('ROLLBACK').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error('Inventory failed:',/^[A-Z0-9_]+$/.test(e.message||'')?e.message:(e.code||'DATABASE_ERROR'));process.exitCode=1;});
