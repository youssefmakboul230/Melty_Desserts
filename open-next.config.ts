import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache binding yet (would need R2/KV). Pages that need caching
// will use Supabase-backed data + HTTP cache headers; revisit in Milestone 3.
export default defineCloudflareConfig();
