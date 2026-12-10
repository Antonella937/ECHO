"use strict";
const core=require("../echo-edition/core.js");
const arr=v=>Array.isArray(v)?v:[],own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const normalize=v=>String(v||"").normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().toLowerCase();
function prepareMusic(bundle,s,{local,date,ids,media,musicParts={},issue}){
 const tracks=new Map(),seen=new Set(),artists=new Map(arr(bundle.musicArtists).map(a=>[normalize(a.artist_key),a]));
 const get=(o,k)=>own(o,k)?o[k]:undefined;
 function photo(url,id,label){if(!url)return undefined;const ref=get(media,url);if(core.visualOk(ref)&&core.visualFormat(ref)==="jpg")return ref;issue("music",id,label+" pending media");}
 let drafts=0,videoPrepared=0,portraitsPrepared=0,linksPrepared=0,savesPrepared=0;
 for(const e of arr(bundle.musicTracks)){
  if(!e.id||seen.has(e.id))throw Error("Missing or duplicate track ID");seen.add(e.id);
  if(!ids.has(e.character_id)){issue("music",e.id,"Track owner unmapped");continue;}
  if(!e.published_at){drafts++;issue("music",e.id,"Unpublished track retained privately in source archive; not published");continue;}
  const parts=get(musicParts,e.audio_path);
  if(!Array.isArray(parts)||parts.length<1||parts.length>5||!parts.every(core.audioMedia)){issue("music",e.id,"Original complete audio pending; track not projected as playable");continue;}
  const d=e.track_details||{},artist=artists.get(normalize(e.artist_name)),m={id:local("track",e.id),kind:"song",title:e.title,artist:e.artist_name||"",description:d.about||"",lyrics:d.lyrics||"",parts:[...parts],at:date(e.published_at)};
  for(const k of ["credits","trivia"])if(typeof d[k]==="string")m[k]=d[k];
  if(typeof (artist?.bio||d.artistBio)==="string")m.artistBio=artist?.bio||d.artistBio;
  const cover=photo(e.cover_path,e.id,"Cover"),logo=photo(artist?.logo_path,e.id,"Artist logo");if(cover)m.cover=cover;if(logo)m.artistLogo=logo;
  // Keep actual supplied credit names and roles; do not invent contributors or identify faces.
  const roster=core.musicContributors(m),portraits=Object.entries(e.dna_portraits||{}),dna=[];
  for(const [name,url] of portraits){
   const person=roster.find(x=>normalize(x.name)===normalize(name));if(!person){issue("music",e.id,"Unmatched DNA portrait name; retained in archive");continue;}
   const image=photo(url,e.id,"DNA portrait");if(image){dna.push({name:person.name,roles:person.roles,image});portraitsPrepared++;}
  }
  if(dna.length)m.dna=dna;
  const videos=[];for(const url of arr(d.officialVideoPaths)){const v=get(media,url);if(core.visualOk(v)&&core.visualFormat(v)==="mp4"){if(!videos.includes(v)){videos.push(v);videoPrepared++;}}else issue("music",e.id,"Official video pending full asset");}
  if(videos.length)m.officialVideos=videos;
  if(e.audio_analysis&&Object.keys(e.audio_analysis).length)issue("music",e.id,"Source analysis retained; evidence/schema not assumed");
  if(d.lyricSync!==undefined)issue("music",e.id,"Source timing retained; confirmation pending");
  if(!core.musicEntryOk(m)){issue("music",e.id,"Track metadata exceeds supported format; retained in archive");continue;}
  s.musicLibrary.push(m);tracks.set(e.id,m);
 }
 function link(sourceId,target,clip){
  const m=tracks.get(sourceId);if(!m){issue("music-link",sourceId,"Track audio unavailable; source reference retained");return;}
  target.music={song:m.title,artist:m.artist,trackId:m.id};linksPrepared++;
  if(clip)issue("music-link",sourceId,"Original excerpt timing retained; actual 15/30s WAV must be staged before claiming playback");
 }
 for(const [key,kind] of [["posts","post"],["stories","story"]])for(const e of arr(bundle.state[key])){
  const target=s[key].find(p=>p.id===local(kind,e.id));if(target&&e.musicClip?.trackId)link(e.musicClip.trackId,target,e.musicClip);
 }
 for(const e of arr(bundle.state.messages)){const m=s.chats.flatMap(c=>c.messages).find(m=>m.id===local("message",e.id));if(m&&e.musicTrackId)link(e.musicTrackId,m);}
 for(const e of arr(bundle.musicSaves)){const m=tracks.get(e.track_id),p=s.profiles.find(p=>p.id===ids.get(e.character_id));if(!m||!p){issue("music-save",e.track_id,"Track or owner unavailable");continue;}const x=core.editMusicPersonal(s,p.id);if(!x.favorites.includes(m.id)){x.favorites.push(m.id);savesPrepared++;}}
 if(arr(bundle.musicShares).length)issue("music-shares","all","Share provenance and original excerpt timing retained; no replay");
 return {musicTracksSource:arr(bundle.musicTracks).length,musicTracksPrepared:tracks.size,musicDraftsDeferred:drafts,musicVideosPrepared:videoPrepared,musicPortraitsPrepared:portraitsPrepared,musicLinksPrepared:linksPrepared,musicSavesPrepared:savesPrepared};
}
module.exports={prepareMusic};
