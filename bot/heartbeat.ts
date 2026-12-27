import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error("SUPABASE_URL ve SUPABASE_SECRET_KEY gerekli.");
const { error } = await createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
  .from("heartbeat").upsert({ id: 1, at: new Date().toISOString() });
if (error) throw new Error(`Günlük kayıt yazılamadı: ${error.message}`);
