// Read-only audit: exact cache identity/signature used by the approved classifier.
import fs from "node:fs";
import crypto from "node:crypto";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {isRepost}=require("../repost-detection-v131.js");
const raw=fs.readFileSync("vk-posts.json","utf8");
const source=JSON.parse(raw);
const cache=JSON.parse(fs.readFileSync("ai-analysis.json","utf8"));
const taxonomy=JSON.parse(fs.readFileSync("activity-taxonomy-approved-v1.json","utf8"));
if(!Array.isArray(source.posts)||!cache.posts||taxonomy.categories.length!==15)throw Error("Invalid source or taxonomy");
const identity=r=>[r.profile??"",r.url??"",r.date??""].map(String).join("\u001f");
function signature(r){let h=2166136261;for(const ch of identity(r)+"\u001f"+String(r.text??""))h=Math.imul(h^ch.codePointAt(0),16777619)>>>0;return h.toString(16).padStart(8,"0")}
const rows=new Map(source.posts.map(r=>[identity(r),r]));
const write=process.argv.includes("--sync-metadata");
if(write){
 if(cache.provider!=="gigachat"||cache.methodology_id!==taxonomy.methodology_id||cache.taxonomy_version!==2||cache.methodology_version!==taxonomy.version)throw Error("Unexpected cache methodology; refusing to write");
 for(const [id,r] of rows){
  if(String(r.text||"").trim())continue;
  const prior=cache.posts[id],sig=signature(r),repost=isRepost(r);
  const next={signature:sig,categories:repost?["repost"]:[],confidence:repost?1:0,explanation:repost?"Подтверждено метаданными источника.":"Текст не получен.",evidence:"",method:"metadata"};
  if(JSON.stringify(prior)===JSON.stringify(next))continue;
  // Retain every superseded cache entry; never silently discard previous AI results.
  if(prior){cache.archived_results??={};const history=cache.archived_results[id]??=[];if(!history.some(item=>JSON.stringify(item)===JSON.stringify(prior)))history.push(prior)}
  cache.posts[id]=next;
 }
}
const stats={archive_rows:source.posts.length,unique_identities:rows.size,text_rows:0,no_text_rows:0,current_ai:0,legacy_ai:0,blocked:0,stale:0,missing:0,other:0,metadata_no_text:0,missing_no_text_metadata:0,orphan_cache:0};
const validCache=cache.provider==="gigachat"&&cache.methodology_id===taxonomy.methodology_id&&cache.taxonomy_version===2;
for(const [id,r] of rows){
 const text=String(r.text||"").trim(),c=cache.posts[id],matching=c?.signature===signature(r);
 if(!text){stats.no_text_rows++;if(matching&&c.method==="metadata")stats.metadata_no_text++;else stats.missing_no_text_metadata++;continue}
 stats.text_rows++;
 if(!c)stats.missing++;
 else if(!matching)stats.stale++;
 else if(c.method==="blocked")stats.blocked++;
 else if(c.method==="ai"&&validCache&&c.methodology_version===taxonomy.version)stats.current_ai++;
 else if(c.method==="ai")stats.legacy_ai++;
 else stats.other++;
}
stats.orphan_cache=Object.keys(cache.posts).filter(k=>!rows.has(k)).length;
stats.pending_text=stats.text_rows-stats.current_ai;
stats.complete=stats.pending_text===0&&stats.missing_no_text_metadata===0;
console.log("AI_COVERAGE "+JSON.stringify(stats));

if(write){
 const priorJSON=fs.readFileSync("ai-analysis.json","utf8");
 const before=JSON.parse(priorJSON);
 const stable={total_posts:stats.unique_identities,classified_posts:stats.current_ai,legacy_classified_posts:stats.legacy_ai,pending_posts:stats.pending_text,blocked_posts:stats.blocked,status:stats.complete?"ready":"partial",coverage_source_sha256:crypto.createHash("sha256").update(raw).digest("hex"),coverage:stats};
 Object.assign(cache,stable);
 if(JSON.stringify(cache)!==JSON.stringify(before)){
  cache.last_gigachat_generated_at??=before.generated_at;
  cache.generated_at=new Date().toISOString();
  fs.writeFileSync("ai-analysis.json.tmp",JSON.stringify(cache,null,2)+"\n");
  fs.renameSync("ai-analysis.json.tmp","ai-analysis.json");
  console.log("Published current coverage counters and source-only metadata; no AI requests.");
 }
}
