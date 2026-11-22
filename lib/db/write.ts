// Supabase returns write errors instead of throwing them. Without a check, a failed write looks like
// success (that is how the stocks table stayed empty). Call this after every write in a job.
export function throwIfWriteFailed(error: { message: string } | null, action: string): void {
  if (error) throw new Error(`${action} failed: ${error.message}`);
}
