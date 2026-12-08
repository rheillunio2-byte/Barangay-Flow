// Public Supabase settings for the browser.
//
// The "anon" key is designed to be public: it only works together with the
// Row Level Security rules in supabase/migrations. NEVER put the
// "service_role" key here or anywhere in the front end.
//
// Find both values in Supabase: Project Settings > API.
window.BARANGAYFLOW_CONFIG = {
  supabaseUrl: "",      // e.g. "https://abcdxyz.supabase.co"
  supabaseAnonKey: "",  // the long "anon public" key
  barangayName: "Barangay (set your barangay name)"
};
