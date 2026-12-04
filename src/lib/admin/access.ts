/**
 * Administration (credits, providers, catalogue scans) is an operator tool.
 * Until real server-side authorisation exists it is available only in a
 * development build — enforced on the server (page and APIs answer 404), not
 * by hiding links.
 */
export function isAdminAvailable(env: { NODE_ENV?: string } = process.env): boolean {
  return env.NODE_ENV === "development";
}
