/** The build that is live now, so an open app can tell when it is out of date. */
export default defineEventHandler(() => {
  const b = useRuntimeConfig().build as { sha: string; time: string };
  return { sha: b.sha, time: b.time };
});
