import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const pin = Deno.env.get("ACCESS_PIN") ?? "";
const sessionSecret = Deno.env.get("SESSION_SECRET") ?? "";
const bucket = "backing-tracks";
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function b64url(bytes: Uint8Array) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); }
function unb64url(s: string) { const raw = atob(s.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4-s.length%4)%4)); return Uint8Array.from(raw, c => c.charCodeAt(0)); }
async function hmac(data: string) {
 const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(sessionSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
 return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}
async function issueSession() {
 const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now()+30*24*60*60*1000, v: 1 })));
 return payload+"."+b64url(await hmac(payload));
}
async function validSession(token: string) {
 try { const [p,s] = token.split("."); if (!p||!s) return false; const expected=await hmac(p), got=unb64url(s); if(expected.length!==got.length) return false; let diff=0; for(let i=0;i<expected.length;i++) diff|=expected[i]^got[i]; if(diff) return false; const data=JSON.parse(new TextDecoder().decode(unb64url(p))); return data.v===1 && data.exp>Date.now(); } catch { return false; }
}
async function sha256(s: string) { return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))); }
function safeTitle(s: unknown) { return String(s ?? "Untitled track").slice(0,180).trim() || "Untitled track"; }

Deno.serve(async (req) => {
 if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
 if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
 if (!pin || !/^\d{6}$/.test(pin) || sessionSecret.length < 32 || !serviceKey) return json({ error: "PIN gate is not configured. Set ACCESS_PIN and SESSION_SECRET in Supabase secrets." }, 503);
 let body: any; try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
 const action = String(body.action ?? "");
 if (action === "login") {
   const forwarded = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("true-client-ip") ?? "unknown";
   const ipKey = await sha256(forwarded);
   const { data: rate } = await admin.rpc("band_pin_rate_status", { p_ip_key: ipKey });
   if (rate?.[0]?.is_blocked) return json({ error: "Too many incorrect PIN attempts. Try again in 15 minutes." }, 429);
   const supplied = String(body.pin ?? "");
   let mismatch = supplied.length ^ 6; for (let i=0;i<6;i++) mismatch |= (supplied.charCodeAt(i)||0) ^ pin.charCodeAt(i);
   if (mismatch !== 0) {
     await admin.rpc("band_pin_record_failure", { p_ip_key: ipKey });
     return json({ error: "Incorrect PIN" }, 401);
   }
   await admin.rpc("band_pin_reset", { p_ip_key: ipKey });
   return json({ token: await issueSession(), expiresIn: 30*24*60*60 });
 }
 const auth = req.headers.get("authorization") ?? "";
 const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
 if (!(await validSession(token))) return json({ error: "Session expired. Enter the band PIN again." }, 401);

 try {
  if (action === "tracks.list") {
   const { data, error } = await admin.from("tracks").select("id,title,storage_path,bpm,duration_seconds,sort_order,created_at").order("sort_order").order("created_at");
   if (error) throw error; return json({ tracks: data ?? [] });
  }
  if (action === "audio.url") {
   const { data: row, error: findError } = await admin.from("tracks").select("storage_path").eq("id", body.id).single();
   if (findError) throw findError;
   const { data, error } = await admin.storage.from(bucket).createSignedUrl(row.storage_path, 3600);
   if (error) throw error; return json({ url: data.signedUrl });
  }
  if (action === "upload.prepare") {
   const original = String(body.filename ?? "track.mp3");
   const clean = original.normalize("NFKD").replace(/[^\w.-]+/g,"-").slice(-90) || "track.mp3";
   const path = crypto.randomUUID()+"-"+clean;
   const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path);
   if (error) throw error; return json({ path, token: data.token });
  }
  if (action === "track.create") {
   const { data, error } = await admin.from("tracks").insert({ title:safeTitle(body.title), storage_path:String(body.path), bpm:Math.max(30,Math.min(300,Math.round(Number(body.bpm)||120))), duration_seconds:Math.max(0,Number(body.duration)||0), sort_order:Math.max(0,Math.round(Number(body.sort_order)||0)) }).select().single();
   if (error) throw error; return json({ track:data });
  }
  if (action === "track.update") {
   const patch: Record<string,unknown> = {};
   if (body.bpm !== undefined) patch.bpm=Math.max(30,Math.min(300,Math.round(Number(body.bpm)||120)));
   if (body.sort_order !== undefined) patch.sort_order=Math.max(0,Math.round(Number(body.sort_order)||0));
   if (body.title !== undefined) patch.title=safeTitle(body.title);
   const { error } = await admin.from("tracks").update(patch).eq("id",body.id); if(error) throw error; return json({ ok:true });
  }
  if (action === "track.delete") {
   const { data: row, error: findError } = await admin.from("tracks").select("storage_path").eq("id",body.id).single(); if(findError) throw findError;
   const { error: storageError } = await admin.storage.from(bucket).remove([row.storage_path]); if(storageError) throw storageError;
   const { error } = await admin.from("tracks").delete().eq("id",body.id); if(error) throw error; return json({ ok:true });
  }
  if (action === "tracks.clear") {
   const { data, error } = await admin.from("tracks").select("id,storage_path"); if(error) throw error;
   if(data?.length) { const { error: storageError }=await admin.storage.from(bucket).remove(data.map(x=>x.storage_path)); if(storageError) throw storageError; }
   const { error: deleteError }=await admin.from("tracks").delete().gte("created_at","1970-01-01T00:00:00Z"); if(deleteError) throw deleteError; return json({ ok:true });
  }
  return json({ error: "Unknown action" }, 400);
 } catch (e) { console.error(e); return json({ error: e instanceof Error ? e.message : "Request failed" }, 400); }
});
